// حكّاء — Windows launcher: serves the UI locally, proxies source requests, opens an app window in Edge.
package main

import (
	"embed"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed web/*
var webFS embed.FS

const addr = "127.0.0.1:47321"

var allowedHosts = []string{"archive.org", "youtube.com"}

var lastPing atomic.Int64

func hostAllowed(h string) bool {
	h = strings.ToLower(h)
	for _, a := range allowedHosts {
		if h == a || strings.HasSuffix(h, "."+a) {
			return true
		}
	}
	return false
}

var client = &http.Client{Timeout: 25 * time.Second}

func proxy(w http.ResponseWriter, r *http.Request) {
	u, err := url.Parse(r.URL.Query().Get("url"))
	if err != nil || u.Scheme != "https" || !hostAllowed(u.Hostname()) {
		http.Error(w, "not allowed", http.StatusForbidden)
		return
	}
	req, _ := http.NewRequest("GET", u.String(), nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36")
	req.Header.Set("Accept-Language", "ar,en;q=0.8")
	req.Header.Set("Cookie", "CONSENT=YES+1; SOCS=CAI")
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	w.Header().Set("Content-Type", resp.Header.Get("Content-Type"))
	w.WriteHeader(resp.StatusCode)
	io.Copy(w, resp.Body)
}

func findBrowser() string {
	cands := []string{
		os.Getenv("ProgramFiles(x86)") + `\Microsoft\Edge\Application\msedge.exe`,
		os.Getenv("ProgramFiles") + `\Microsoft\Edge\Application\msedge.exe`,
		os.Getenv("ProgramFiles") + `\Google\Chrome\Application\chrome.exe`,
		os.Getenv("ProgramFiles(x86)") + `\Google\Chrome\Application\chrome.exe`,
		os.Getenv("LocalAppData") + `\Google\Chrome\Application\chrome.exe`,
	}
	for _, c := range cands {
		if _, err := os.Stat(c); err == nil {
			return c
		}
	}
	return ""
}

func openWindow() {
	link := "http://" + addr + "/"
	if b := findBrowser(); b != "" {
		profile := filepath.Join(os.Getenv("LocalAppData"), "Hakkaa", "window")
		os.MkdirAll(profile, 0755)
		cmd := exec.Command(b, "--app="+link, "--user-data-dir="+profile,
			"--window-size=1100,780", "--autoplay-policy=no-user-gesture-required", "--no-first-run")
		hideWindow(cmd)
		if cmd.Start() == nil {
			return
		}
	}
	exec.Command("rundll32", "url.dll,FileProtocolHandler", link).Start()
}

func main() {
	ln, err := net.Listen("tcp", addr)
	if err != nil { // already running: just open another window
		openWindow()
		return
	}
	sub, _ := fs.Sub(webFS, "web")
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.FS(sub)))
	mux.HandleFunc("/api/fetch", proxy)
	mux.HandleFunc("/api/ping", func(w http.ResponseWriter, r *http.Request) {
		lastPing.Store(time.Now().Unix())
		w.Write([]byte("ok"))
	})
	lastPing.Store(time.Now().Unix() + 30) // grace period for the window to open
	go func() {
		for range time.Tick(5 * time.Second) {
			if time.Now().Unix()-lastPing.Load() > 20 {
				os.Exit(0) // window closed
			}
		}
	}()
	go openWindow()
	http.Serve(ln, mux)
}
