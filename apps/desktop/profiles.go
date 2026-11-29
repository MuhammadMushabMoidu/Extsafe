package main

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
)

const (
	maxPackageBytes  = 20 << 20
	maxExpandedBytes = 80 << 20
	maxManifestBytes = 1 << 20
	maxPackageFiles  = 4000
	maxScans         = 160
)

var chromiumID = regexp.MustCompile("^[a-p]{32}$")
var diskVersion = regexp.MustCompile("^[0-9]+(?:\\.[0-9]+)*(?:_[0-9]+)?$")

type location struct {
	browser string
	path    string
	firefox bool
	profile string
}

type extensionCopy struct {
	Index    int    `json:"index"`
	Browser  string `json:"browser"`
	Profile  string `json:"profile"`
	ID       string `json:"id"`
	FileName string `json:"fileName"`
	location location
	relative string
	xpi      bool
}

type browserCoverage struct {
	Browser    string `json:"browser"`
	Profiles   int    `json:"profiles"`
	Packages   int    `json:"packages"`
	Unreadable bool   `json:"unreadable,omitempty"`
}

type inventory struct {
	Entries  []extensionCopy   `json:"entries"`
	Browsers []browserCoverage `json:"browsers"`
	Limited  bool              `json:"limited"`
}

func browserLocations(platform, home string, environment func(string) string) []location {
	var defaults []location
	add := func(browser, base, suffix string, firefox bool) {
		if filepath.IsAbs(base) {
			defaults = append(defaults, location{browser: browser, path: filepath.Join(base, filepath.FromSlash(suffix)), firefox: firefox})
		}
	}
	switch platform {
	case "windows":
		local, roaming := environment("LOCALAPPDATA"), environment("APPDATA")
		add("Chrome", local, "Google/Chrome/User Data", false)
		add("Chrome Beta", local, "Google/Chrome Beta/User Data", false)
		add("Chrome Dev", local, "Google/Chrome Dev/User Data", false)
		add("Chrome Canary", local, "Google/Chrome SxS/User Data", false)
		add("Chrome for Testing", local, "Google/Chrome for Testing/User Data", false)
		add("Edge", local, "Microsoft/Edge/User Data", false)
		add("Edge Beta", local, "Microsoft/Edge Beta/User Data", false)
		add("Edge Dev", local, "Microsoft/Edge Dev/User Data", false)
		add("Edge Canary", local, "Microsoft/Edge SxS/User Data", false)
		add("Chromium", local, "Chromium/User Data", false)
		add("Brave", local, "BraveSoftware/Brave-Browser/User Data", false)
		add("Vivaldi", local, "Vivaldi/User Data", false)
		add("Opera", roaming, "Opera Software/Opera Stable", false)
		add("Opera GX", roaming, "Opera Software/Opera GX Stable", false)
		add("Firefox", roaming, "Mozilla/Firefox/Profiles", true)
		if filepath.IsAbs(local) {
			packages := filepath.Join(local, "Packages")
			entries, _ := os.ReadDir(packages)
			for _, folder := range nativeDirectories(entries) {
				if strings.HasPrefix(strings.ToLower(folder), "mozilla.firefox_") {
					add("Firefox (Microsoft Store)", packages, folder+"/LocalCache/Roaming/Mozilla/Firefox/Profiles", true)
				}
			}
		}
	case "darwin":
		if home == "" {
			return defaults
		}
		lib := filepath.Join(home, "Library", "Application Support")
		add("Chrome", lib, "Google/Chrome", false)
		add("Chrome Beta", lib, "Google/Chrome Beta", false)
		add("Chrome Dev", lib, "Google/Chrome Dev", false)
		add("Chrome Canary", lib, "Google/Chrome Canary", false)
		add("Chrome for Testing", lib, "Google/Chrome for Testing", false)
		add("Edge", lib, "Microsoft Edge", false)
		add("Chromium", lib, "Chromium", false)
		add("Brave", lib, "BraveSoftware/Brave-Browser", false)
		add("Vivaldi", lib, "Vivaldi", false)
		add("Opera", lib, "com.operasoftware.Opera", false)
		add("Opera GX", lib, "com.operasoftware.OperaGX", false)
		add("Firefox", lib, "Firefox/Profiles", true)
	case "linux":
		config := environment("XDG_CONFIG_HOME")
		if !filepath.IsAbs(config) && home != "" {
			config = filepath.Join(home, ".config")
		}
		chromeConfig := config
		if custom := environment("CHROME_CONFIG_HOME"); filepath.IsAbs(custom) {
			chromeConfig = custom
		}
		add("Chrome", chromeConfig, "google-chrome", false)
		add("Chrome Beta", chromeConfig, "google-chrome-beta", false)
		add("Chrome Dev", chromeConfig, "google-chrome-unstable", false)
		add("Chrome Canary", chromeConfig, "google-chrome-canary", false)
		add("Chrome for Testing", chromeConfig, "google-chrome-for-testing", false)
		add("Chrome (custom data directory)", environment("CHROME_USER_DATA_DIR"), "", false)
		add("Edge", config, "microsoft-edge", false)
		add("Chromium", chromeConfig, "chromium", false)
		add("Brave", config, "BraveSoftware/Brave-Browser", false)
		add("Vivaldi", config, "vivaldi", false)
		add("Opera", config, "opera", false)
		add("Chromium", home, "snap/chromium/common/chromium", false)
		add("Chromium (Flatpak)", home, ".var/app/org.chromium.Chromium/config/chromium", false)
		add("Chrome (Flatpak)", home, ".var/app/com.google.Chrome/config/google-chrome", false)
		add("Edge (Flatpak)", home, ".var/app/com.microsoft.Edge/config/microsoft-edge", false)
		add("Brave (Flatpak)", home, ".var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser", false)
		add("Brave (Snap)", home, "snap/brave/current/.config/BraveSoftware/Brave-Browser", false)
		add("Firefox", home, ".config/mozilla/firefox", true)
		add("Firefox", home, ".mozilla/firefox", true)
		add("Firefox (Snap)", home, "snap/firefox/common/.mozilla/firefox", true)
		add("Firefox (Flatpak)", home, ".var/app/org.mozilla.firefox/.mozilla/firefox", true)
	}
	return defaults
}

func nativeDirectories(entries []fs.DirEntry) []string {
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() && entry.Type()&fs.ModeSymlink == 0 {
			names = append(names, entry.Name())
		}
	}
	return names
}

func compareVersion(a, b string) int {
	first := strings.FieldsFunc(a, func(c rune) bool { return c == '.' || c == '_' })
	second := strings.FieldsFunc(b, func(c rune) bool { return c == '.' || c == '_' })
	for i := 0; i < max(len(first), len(second)); i++ {
		x, y := 0, 0
		if i < len(first) {
			x, _ = strconv.Atoi(first[i])
		}
		if i < len(second) {
			y, _ = strconv.Atoi(second[i])
		}
		if x < y {
			return -1
		}
		if x > y {
			return 1
		}
	}
	return strings.Compare(a, b)
}

func registeredFirefoxProfiles(source location) []location {
	base := source.path
	if strings.EqualFold(filepath.Base(base), "Profiles") {
		base = filepath.Dir(base)
	}
	root, err := os.OpenRoot(base)
	if err != nil {
		return nil
	}
	defer root.Close()
	data, err := readRegular(root, "profiles.ini", maxManifestBytes)
	if err != nil {
		return nil
	}
	var sources []location
	var path, relative string
	profile := false
	save := func() {
		if !profile || path == "" || len(sources) >= 128 {
			return
		}
		path = filepath.FromSlash(path)
		if relative == "1" && filepath.IsLocal(path) && filepath.Clean(path) != "." {
			sources = append(sources, location{browser: source.browser, path: base, firefox: true, profile: filepath.ToSlash(filepath.Clean(path))})
		} else if relative == "0" && filepath.IsAbs(path) && !strings.HasPrefix(filepath.ToSlash(path), "//") {
			sources = append(sources, location{browser: source.browser, path: filepath.Clean(path), firefox: true, profile: "."})
		}
	}
	for line := range strings.SplitSeq(strings.TrimPrefix(string(data), "\ufeff"), "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "[") {
			save()
			profile = strings.HasPrefix(line, "[Profile") && strings.HasSuffix(line, "]")
			path, relative = "", ""
		} else if key, value, ok := strings.Cut(line, "="); profile && ok {
			switch key {
			case "Path":
				path = value
			case "IsRelative":
				relative = value
			}
		}
	}
	save()
	return sources
}

func pathKey(parts ...string) string {
	path := filepath.Clean(filepath.Join(parts...))
	if runtime.GOOS == "windows" {
		return strings.ToLower(path)
	}
	return path
}

func discover(locations []location) inventory {
	found := inventory{Entries: []extensionCopy{}, Browsers: []browserCoverage{}}
	seenProfiles := make(map[string]bool)
	coverage := make(map[string]*browserCoverage)
	for _, source := range locations {
		sources := []location{source}
		if source.firefox && source.profile == "" {
			sources = append(sources, registeredFirefoxProfiles(source)...)
		}
		for _, item := range sources {
			info := coverage[item.browser]
			if info == nil {
				info = &browserCoverage{Browser: item.browser}
				coverage[item.browser] = info
			}
			discoverBrowser(item, &found, info, seenProfiles)
		}
	}
	for _, info := range coverage {
		if info.Profiles > 0 || info.Unreadable {
			found.Browsers = append(found.Browsers, *info)
		}
	}
	slices.SortFunc(found.Browsers, func(first, second browserCoverage) int {
		return strings.Compare(first.Browser, second.Browser)
	})
	return found
}

func discoverBrowser(location location, found *inventory, coverage *browserCoverage, seenProfiles map[string]bool) {
	root, err := os.OpenRoot(location.path)
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			coverage.Unreadable = true
		}
		return
	}
	defer root.Close()
	browserFS := root.FS()
	profiles := []string{location.profile}
	if location.profile == "" {
		directories, err := fs.ReadDir(browserFS, ".")
		if err != nil {
			coverage.Unreadable = true
			return
		}
		profiles = append([]string{"."}, nativeDirectories(directories)...)
	}
	for _, profile := range profiles {
		profileKey := pathKey(location.path, profile)
		if seenProfiles[profileKey] {
			continue
		}
		dir := pathJoin(profile, "Extensions")
		marker := "Preferences"
		if location.firefox {
			dir = pathJoin(profile, "extensions")
			marker = "prefs.js"
		}
		extensions, err := fs.ReadDir(browserFS, dir)
		if err != nil {
			if !errors.Is(err, fs.ErrNotExist) {
				coverage.Unreadable = true
			}
			if _, err := fs.Stat(browserFS, pathJoin(profile, marker)); err != nil {
				continue
			}
		}
		seenProfiles[profileKey] = true
		coverage.Profiles++
		for _, entry := range extensions {
			if entry.Type()&fs.ModeSymlink != 0 {
				continue
			}
			id, name := entry.Name(), entry.Name()
			path := pathJoin(dir, name)
			xpi := false
			if location.firefox {
				switch {
				case entry.Type() == 0 && strings.HasSuffix(strings.ToLower(name), ".xpi"):
					id, xpi = name[:len(name)-4], true
				case entry.IsDir():
					info, err := fs.Stat(browserFS, pathJoin(path, "manifest.json"))
					if err != nil || !info.Mode().IsRegular() {
						continue
					}
					name += ".zip"
				default:
					continue
				}
			} else {
				if !entry.IsDir() || !chromiumID.MatchString(id) {
					continue
				}
				versions, err := fs.ReadDir(browserFS, path)
				if err != nil {
					continue
				}
				valid := make([]string, 0, len(versions))
				for _, version := range nativeDirectories(versions) {
					if !diskVersion.MatchString(version) {
						continue
					}
					info, err := fs.Stat(browserFS, pathJoin(path, version, "manifest.json"))
					if err == nil && info.Mode().IsRegular() {
						valid = append(valid, version)
					}
				}
				if len(valid) == 0 {
					continue
				}
				slices.SortFunc(valid, compareVersion)
				path = pathJoin(path, valid[len(valid)-1])
				name = id + ".zip"
			}
			if len(found.Entries) == maxScans {
				found.Limited = true
				continue
			}
			displayProfile := filepath.Base(filepath.Join(location.path, profile))
			if profile == "." && location.profile == "" {
				displayProfile = "Default"
			}
			coverage.Packages++
			found.Entries = append(found.Entries, extensionCopy{
				Index: len(found.Entries), Browser: location.browser, Profile: displayProfile,
				ID: id, FileName: name, location: location, relative: path, xpi: xpi,
			})
		}
	}
}

func pathJoin(parts ...string) string {
	return filepath.ToSlash(filepath.Join(parts...))
}

type limitedBuffer struct{ bytes.Buffer }

func (b *limitedBuffer) Write(data []byte) (int, error) {
	if len(data) > maxPackageBytes-b.Len() {
		return 0, errors.New("package exceeds transfer limit")
	}
	return b.Buffer.Write(data)
}

func readRegular(root *os.Root, path string, limit int64) ([]byte, error) {
	entry, err := root.Lstat(path)
	if err != nil || !entry.Mode().IsRegular() {
		return nil, errors.New("file is unavailable")
	}
	file, err := root.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > limit {
		return nil, errors.New("file is unavailable or too large")
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, errors.New("file could not be read within the scan limit")
	}
	return data, nil
}

func snapshot(ctx context.Context, root *os.Root) ([]byte, error) {
	var output limitedBuffer
	writer := zip.NewWriter(&output)
	var expanded int64
	var files int
	err := fs.WalkDir(root.FS(), ".", func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		if entry.Type() != 0 {
			return errors.New("package contains a non-regular file")
		}
		files++
		if files > maxPackageFiles {
			return errors.New("package has too many files")
		}
		data, err := readRegular(root, name, maxExpandedBytes-expanded)
		if err != nil {
			return err
		}
		expanded += int64(len(data))
		header := &zip.FileHeader{Name: name, Method: zip.Deflate}
		destination, err := writer.CreateHeader(header)
		if err != nil {
			return err
		}
		_, err = destination.Write(data)
		return err
	})
	if err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return output.Bytes(), nil
}

func (item extensionCopy) packageBytes(ctx context.Context) ([]byte, string, error) {
	base, err := os.OpenRoot(item.location.path)
	if err != nil {
		return nil, "", err
	}
	defer base.Close()
	if item.xpi {
		data, err := readRegular(base, item.relative, maxPackageBytes)
		if err != nil {
			return nil, "", err
		}
		if !bytes.HasPrefix(data, []byte("PK\x03\x04")) {
			return nil, "", errors.New("XPI is not a ZIP package")
		}
		return data, "application/octet-stream", nil
	}
	root, err := base.OpenRoot(item.relative)
	if err != nil {
		return nil, "", err
	}
	defer root.Close()
	data, err := snapshot(ctx, root)
	if err == nil {
		return data, "application/octet-stream", nil
	}
	if ctx.Err() != nil {
		return nil, "", ctx.Err()
	}
	data, err = readRegular(root, "manifest.json", maxManifestBytes)
	return data, "application/json", err
}
