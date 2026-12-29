// Command voss composes a loopback browser for a checkout or installed personal registry.
package main

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	web "github.com/alanremarc/babavoss/host/internal/adapters/inbound/player"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/updater"
	"github.com/alanremarc/babavoss/host/internal/app/player"
	"github.com/alanremarc/babavoss/hud"
	"github.com/alanremarc/babavoss/skills"
)

var version = "dev"

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// T3 Code keeps every harness's threads in one database. VOSS_THREADS names another one.
func threads() local.Threads {
	if path, ok := os.LookupEnv("VOSS_THREADS"); ok {
		return local.Threads(path)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return local.Threads(filepath.Join(home, ".t3", "userdata", "statev2.sqlite"))
}

func run() error {
	action := "serve"
	if len(os.Args) > 1 {
		action = os.Args[1]
	}
	switch action {
	case "version":
		fmt.Println(version)
		return nil
	case "export-skills":
		if len(os.Args) != 3 {
			return fmt.Errorf("usage: voss export-skills <new directory>")
		}
		if err := os.Mkdir(os.Args[2], 0700); err != nil {
			return err
		}
		if err := os.CopyFS(os.Args[2], skills.Files); err != nil {
			return err
		}
		for _, layout := range []string{"levels", "starter", "reader"} {
			assets, err := fs.Sub(hud.Files, "dist/"+layout)
			if err != nil {
				return err
			}
			if err := os.CopyFS(filepath.Join(os.Args[2], "babavoss", "assets", layout, "assets", "build"), assets); err != nil {
				return err
			}
		}
		return nil
	case "check-https":
		if len(os.Args) != 3 {
			return fmt.Errorf("usage: voss check-https <directory>")
		}
		config, err := local.ReadHTTPS(os.Args[2])
		if err != nil {
			return err
		}
		if config == nil {
			return fmt.Errorf("no HTTPS configuration")
		}
		fmt.Println(config.Origin.String())
		return nil
	}
	port := os.Getenv("BABAVOSS_PORT")
	if port == "" {
		port = "7788"
	}
	data := os.Getenv("VOSS_HOME")
	var apps *local.Apps
	var err error
	if data != "" {
		if !filepath.IsAbs(data) {
			return fmt.Errorf("VOSS_HOME must be absolute")
		}
		apps, err = local.DiscoverPersonal(data)
	} else {
		root, e := os.Getwd()
		if e != nil {
			return e
		}
		data = os.Getenv("BABAVOSS_DATA")
		if data == "" {
			data = filepath.Join(root, ".local", "voss")
		}
		data, e = filepath.Abs(data)
		if e != nil {
			return e
		}
		apps, err = local.Discover(root, data)
	}
	if err != nil {
		return err
	}
	apps.Threads = threads()
	home, err := fs.Sub(hud.Files, "dist/home")
	if err != nil {
		return err
	}
	if err := apps.IncludeHome(home); err != nil {
		return err
	}
	secure, tlsErr := local.ReadHTTPS(filepath.Join(data, "https"))
	if action == "list" || action == "origin" {
		if tlsErr != nil {
			return tlsErr
		}
		origin := "http://127.0.0.1:" + port
		if secure != nil {
			origin = secure.Origin.String()
		}
		if action == "origin" {
			fmt.Println(origin)
			return nil
		}
		installed := apps.List()
		for _, app := range installed {
			fmt.Printf("%s%s\t%s\n", origin, app.Path, app.Title)
		}
		for _, tree := range apps.Checkouts(context.Background()) {
			if tree.Key == "" {
				continue
			}
			prefix := origin + "/" + tree.Project + "@" + tree.Key
			fmt.Printf("%s\t%s / %s\n", prefix, tree.Project, tree.Name)
			for _, app := range installed {
				if app.Checkout && app.Project == tree.Project {
					fmt.Printf("%s%s\t%s / %s\n", prefix, strings.TrimPrefix(app.Path, "/"+tree.Project), tree.Name, app.Title)
				}
			}
		}
		return nil
	}
	if err = os.MkdirAll(data, 0700); err != nil {
		return err
	}
	if action != "serve" && action != "token" {
		db, err := local.Open(filepath.Join(data, "voss.sqlite"))
		if err != nil {
			return err
		}
		defer db.Close()
		apps.Audit = db
		return web.Command(context.Background(), &player.Player{Applications: apps, Data: db}, os.Args[1:], os.Stdout)
	}
	file := filepath.Join(data, "voss.token")
	if _, e := os.Lstat(file); os.IsNotExist(e) {
		b := make([]byte, 32)
		rand.Read(b)
		f, e := os.OpenFile(file, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
		if e != nil {
			return e
		}
		_, e = f.WriteString(hex.EncodeToString(b) + "\n")
		if err := f.Close(); err != nil {
			return err
		}
		if e != nil {
			return e
		}
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	token := strings.TrimSpace(string(raw))
	if len(token) < 32 {
		return fmt.Errorf("invalid access token file")
	}
	if action == "token" {
		fmt.Println(token)
		return nil
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:"+port)
	if err != nil {
		return err
	}
	defer ln.Close()
	db, err := local.Open(filepath.Join(data, "voss.sqlite"))
	if err != nil {
		return err
	}
	defer db.Close()
	apps.Audit = db
	if err := db.MigrateLinks(apps); err != nil {
		return err
	}
	base := url.URL{Scheme: "http", Host: ln.Addr().String()}
	core := &player.Player{Applications: apps, Data: db, Version: version, Updates: updater.New(updater.Options{})}
	access := &player.Access{Dialog: local.Desktop{}, Store: db}
	server := func(origin url.URL) *http.Server {
		scope := ""
		if origin.Scheme == "https" {
			scope = origin.String()
		}
		return &http.Server{Handler: web.Handler(core, hud.Files, origin, token, access.At(scope)), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 75 * time.Second, IdleTimeout: time.Minute}
	}
	srv := server(base)
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 2)
	preferred := base.String()
	if secure != nil {
		var listener net.Listener
		listener, tlsErr = net.Listen("tcp4", net.JoinHostPort("127.0.0.1", secure.ListenPort))
		if tlsErr == nil {
			defer listener.Close()
			preferred = secure.Origin.String()
			https := server(secure.Origin)
			defer https.Close()
			https.TLSConfig = &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{secure.Certificate}}
			go func() { done <- https.ServeTLS(listener, "", "") }()
		}
	}
	if tlsErr != nil {
		fmt.Fprintln(os.Stderr, "Voss HTTPS unavailable:", tlsErr)
	}
	fmt.Printf("Voss %s/  ·  request access in the browser\n", preferred)
	defer srv.Close()
	go func() { done <- srv.Serve(ln) }()
	// A failure shows up again, with its caller, on the first call.
	go func() { _ = local.WarmEngine() }()
	select {
	case <-ctx.Done():
		return nil
	case err := <-done:
		return err
	}
}
