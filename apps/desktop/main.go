package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed all:web
var embedded embed.FS

func sessionHandler(host, key string, assets fs.FS, sources []location, stop func()) http.Handler {
	static := http.FileServerFS(assets)
	var once sync.Once
	var found inventory
	slot := make(chan struct{}, 1)
	getInventory := func() inventory {
		once.Do(func() { found = discover(sources) })
		return found
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		if r.Host != host || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+host) {
			http.Error(w, "Local Extsafe requests only.", http.StatusForbidden)
			return
		}
		if !strings.HasPrefix(r.URL.Path, "/__extsafe/") {
			if (r.Method == http.MethodGet || r.Method == http.MethodHead) &&
				(r.URL.Path == "/" || r.URL.Path == "/index.html" || r.URL.Path == "/mark.svg" || strings.HasPrefix(r.URL.Path, "/assets/")) {
				static.ServeHTTP(w, r)
			} else {
				http.NotFound(w, r)
			}
			return
		}
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+key)) != 1 {
			http.Error(w, "Open the session from the Extsafe desktop tool.", http.StatusUnauthorized)
			return
		}
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__extsafe/session":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(getInventory())
		case r.Method == http.MethodPost && r.URL.Path == "/__extsafe/stop":
			w.WriteHeader(http.StatusNoContent)
			stop()
		case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/__extsafe/package/"):
			index, err := strconv.Atoi(strings.TrimPrefix(r.URL.Path, "/__extsafe/package/"))
			items := getInventory().Entries
			if err != nil || index < 0 || index >= len(items) {
				http.NotFound(w, r)
				return
			}
			select {
			case slot <- struct{}{}:
				defer func() { <-slot }()
			default:
				http.Error(w, "The tool is already reading another package.", http.StatusTooManyRequests)
				return
			}
			ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
			defer cancel()
			data, mediaType, err := items[index].packageBytes(ctx)
			if err != nil {
				http.Error(w, "The file changed, is unreadable, or exceeds the scan limits.", http.StatusUnprocessableEntity)
				return
			}
			w.Header().Set("Content-Type", mediaType)
			w.Header().Set("Content-Length", strconv.Itoa(len(data)))
			_, _ = w.Write(data)
		default:
			http.NotFound(w, r)
		}
	})
}

func run(noOpen bool, explicit []location) error {
	assets, err := fs.Sub(embedded, "web")
	if err != nil {
		return err
	}
	if _, err := fs.Stat(assets, "index.html"); err != nil {
		return errors.New("web assets are missing. Build the tool with npm run build:desktop")
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer listener.Close()
	host := listener.Addr().String()
	sessionKey := make([]byte, 32)
	if _, err := rand.Read(sessionKey); err != nil {
		return err
	}
	key := hex.EncodeToString(sessionKey)
	home, _ := os.UserHomeDir()
	sources := append(browserLocations(runtime.GOOS, home, os.Getenv), explicit...)
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	ctx, expire := context.WithTimeout(ctx, 30*time.Minute)
	defer expire()
	server := &http.Server{
		Handler:           sessionHandler(host, key, assets, sources, cancel),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    8 << 10,
	}
	go func() {
		<-ctx.Done()
		shutdown, stop := context.WithTimeout(context.Background(), 2*time.Second)
		defer stop()
		if err := server.Shutdown(shutdown); err != nil {
			_ = server.Close()
		}
	}()
	url := "http://" + host + "/#desktop/" + key
	fmt.Println("Extsafe scans extension files from standard browser profiles on this computer.")
	fmt.Println("Keep this window open while you review the results.")
	fmt.Println("Private report address:")
	fmt.Println(url)
	if !noOpen {
		go func() {
			launch, stop := context.WithTimeout(ctx, 15*time.Second)
			defer stop()
			if err := openBrowser(launch, url); err != nil && ctx.Err() == nil {
				fmt.Println("The default browser could not open automatically. Open the private report address above in your browser.")
			}
		}()
	}
	err = server.Serve(listener)
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func main() {
	noOpen := flag.Bool("no-open", false, "print the local address without opening a browser")
	version := flag.Bool("version", false, "show the Extsafe desktop build and operating system")
	var explicit []location
	addProfile := func(browser string, firefox bool) func(string) error {
		return func(path string) error {
			absolute, err := filepath.Abs(path)
			if err != nil {
				return err
			}
			info, err := os.Stat(absolute)
			if err != nil || !info.IsDir() {
				return errors.New("choose an existing browser profile folder")
			}
			explicit = append(explicit, location{browser: browser, path: absolute, firefox: firefox, profile: "."})
			return nil
		}
	}
	flag.Func("chromium-profile", "also check a custom Chromium profile folder", addProfile("Custom Chromium profile", false))
	flag.Func("firefox-profile", "also check a custom Firefox profile folder", addProfile("Custom Firefox profile", true))
	flag.Parse()
	if *version {
		fmt.Printf("Extsafe desktop (%s/%s)\n", runtime.GOOS, runtime.GOARCH)
		return
	}
	if err := run(*noOpen, explicit); err != nil {
		fmt.Fprintln(os.Stderr, "Extsafe:", err)
		os.Exit(1)
	}
}
