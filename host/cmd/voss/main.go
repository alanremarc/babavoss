// Command voss composes a personal browser bound to this checkout and loopback.
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	web "github.com/alanremarc/babavoss/host/internal/adapters/inbound/player"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
	"github.com/alanremarc/babavoss/host/internal/app/player"
	"github.com/alanremarc/babavoss/hud"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	root, err := os.Getwd()
	if err != nil {
		return err
	}
	data := os.Getenv("BABAVOSS_DATA")
	if data == "" {
		data = filepath.Join(root, ".local", "voss")
	}
	data, err = filepath.Abs(data)
	if err != nil {
		return err
	}
	port := os.Getenv("BABAVOSS_PORT")
	if port == "" {
		port = "7788"
	}
	action := "serve"
	if len(os.Args) > 1 {
		action = os.Args[1]
	}
	if action != "serve" && action != "list" && action != "token" {
		fmt.Println("voss serve | list | token   ·   run from the project root")
		return nil
	}
	apps, err := local.Discover(root, data)
	if err != nil {
		return err
	}
	if action == "list" {
		for _, app := range apps.List() {
			fmt.Printf("http://127.0.0.1:%s/b/%s\t%s\n", port, app.ID, app.Title)
		}
		return nil
	}
	if err = os.MkdirAll(data, 0700); err != nil {
		return err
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
	base := "http://" + ln.Addr().String()
	core := &player.Player{Applications: apps, Data: db, T3: local.T3{Root: root}, Base: base}
	access := &player.Access{Dialog: local.Desktop{}, Store: db}
	srv := http.Server{Handler: web.Handler(core, hud.Files, ln.Addr().String(), token, access), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 75 * time.Second, IdleTimeout: time.Minute}
	fmt.Printf("Voss %s/  ·  request access in the browser\n", base)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() { <-ctx.Done(); srv.Close() }()
	if err = srv.Serve(ln); err == http.ErrServerClosed {
		return nil
	}
	return err
}
