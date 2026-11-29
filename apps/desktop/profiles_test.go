package main

import (
	"archive/zip"
	"bytes"
	"context"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

func createFixture(t *testing.T) location {
	t.Helper()
	root := t.TempDir()
	id := strings.Repeat("a", 32)
	for _, version := range []string{"1.9_0", "1.10_0", "1.11_0"} {
		dir := filepath.Join(root, "Profile 2", "Extensions", id, version)
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		if version == "1.11_0" {
			continue
		}
		if err := os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(`{"name":"Fixture","version":"1.0","manifest_version":3}`), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "script.js"), []byte("const fixture = true;"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	return location{browser: "Chrome", path: root}
}

func TestDiscoverAndPackageLatestCompleteFolder(t *testing.T) {
	source := createFixture(t)
	found := discover([]location{source})
	if len(found.Entries) != 1 || found.Entries[0].Profile != "Profile 2" || !strings.HasSuffix(found.Entries[0].relative, "/1.10_0") {
		t.Fatalf("unexpected inventory: %#v", found)
	}
	data, mediaType, err := found.Entries[0].packageBytes(context.Background())
	if err != nil || mediaType != "application/octet-stream" {
		t.Fatalf("package: %s %v", mediaType, err)
	}
	reader, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if len(reader.File) != 2 || reader.File[0].Name != "manifest.json" || reader.File[1].Name != "script.js" {
		t.Fatalf("unexpected ZIP files: %#v", reader.File)
	}
}

func TestFirefoxRegisteredProfiles(t *testing.T) {
	base := t.TempDir()
	defaultProfile := filepath.Join(base, "Profiles", "default")
	relativeProfile := filepath.Join(base, "alternate", "work")
	absoluteProfile := t.TempDir()
	profiles := []string{defaultProfile, relativeProfile, absoluteProfile}
	for _, profile := range profiles {
		addon := filepath.Join(profile, "extensions", "fixture@extsafe.local")
		if err := os.MkdirAll(addon, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(addon, "manifest.json"), []byte(`{"name":"Firefox fixture","version":"1","manifest_version":3}`), 0600); err != nil {
			t.Fatal(err)
		}
	}
	registry := "[Profile0]\nIsRelative=1\nPath=Profiles/default\n" +
		"[Profile1]\nIsRelative=1\nPath=alternate/work\n" +
		"[Profile2]\nIsRelative=0\nPath=" + absoluteProfile + "\n" +
		"[Profile3]\nIsRelative=1\nPath=../other\n"
	if err := os.WriteFile(filepath.Join(base, "profiles.ini"), []byte(registry), 0600); err != nil {
		t.Fatal(err)
	}
	found := discover([]location{{browser: "Firefox", path: filepath.Dir(defaultProfile), firefox: true}})
	if len(found.Browsers) != 1 || found.Browsers[0].Profiles != 3 || found.Browsers[0].Packages != 3 {
		t.Fatalf("unexpected Firefox coverage: %#v", found.Browsers)
	}
	if len(found.Entries) != 3 {
		t.Fatalf("expected three unique copies, got %d", len(found.Entries))
	}
	for _, entry := range found.Entries {
		data, media, err := entry.packageBytes(context.Background())
		if err != nil || media != "application/octet-stream" || !bytes.HasPrefix(data, []byte("PK\x03\x04")) {
			t.Fatalf("could not prepare Firefox folder: %s %v", media, err)
		}
	}
}

func TestProfileWithNoExtensionDirectory(t *testing.T) {
	base := t.TempDir()
	profile := filepath.Join(base, "Default")
	if err := os.Mkdir(profile, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(profile, "Preferences"), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	found := discover([]location{{browser: "Edge", path: base}})
	if len(found.Entries) != 0 || len(found.Browsers) != 1 || found.Browsers[0].Profiles != 1 || found.Browsers[0].Packages != 0 {
		t.Fatalf("unexpected coverage for an empty profile: %#v", found)
	}
}

func TestSessionAuthorizationAndShutdown(t *testing.T) {
	source := createFixture(t)
	closed := false
	host, key := "127.0.0.1:43210", "fixture-session-key"
	handler := sessionHandler(host, key, fstest.MapFS{"index.html": {Data: []byte("Extsafe")}}, []location{source}, func() { closed = true })
	for _, tt := range []struct {
		name, method, host, path, auth, origin string
		want                                   int
	}{
		{"home", "GET", host, "/", "", "", 200},
		{"no token", "GET", host, "/__extsafe/session", "", "", 401},
		{"foreign host", "GET", "example.test", "/__extsafe/session", key, "", 403},
		{"foreign origin", "GET", host, "/__extsafe/session", key, "https://example.test", 403},
		{"valid inventory", "GET", host, "/__extsafe/session", key, "", 200},
		{"bad package ID", "GET", host, "/__extsafe/package/9999", key, "", 404},
		{"package", "GET", host, "/__extsafe/package/0", key, "", 200},
		{"stop requires POST", "GET", host, "/__extsafe/stop", key, "", 404},
		{"unauthorized stop", "POST", host, "/__extsafe/stop", "", "", 401},
		{"authorized stop", "POST", host, "/__extsafe/stop", key, "", 204},
	} {
		t.Run(tt.name, func(t *testing.T) {
			request := httptest.NewRequest(tt.method, "http://"+tt.host+tt.path, nil)
			if tt.auth != "" {
				request.Header.Set("Authorization", "Bearer "+tt.auth)
			}
			if tt.origin != "" {
				request.Header.Set("Origin", tt.origin)
			}
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			if response.Code != tt.want {
				t.Fatalf("status %d, want %d", response.Code, tt.want)
			}
			if strings.Contains(response.Body.String(), source.path) {
				t.Fatal("absolute profile path leaked")
			}
		})
	}
	if !closed {
		t.Fatal("authorized shutdown did not stop the session")
	}
}
