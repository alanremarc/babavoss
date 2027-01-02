// Command voss composes a loopback browser for a checkout or installed personal registry.
package main

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"errors"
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
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/remote"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/updater"
	"github.com/alanremarc/babavoss/host/internal/app/player"
	"github.com/alanremarc/babavoss/host/internal/domain"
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
	// A command for another machine needs no instance here.
	if machine, words, err := web.At(os.Args[1:]); err != nil {
		return err
	} else if machine != "" {
		origin, err := local.Machine(context.Background(), machine)
		if err != nil {
			return err
		}
		return remote.Command(context.Background(), origin, words, os.Stdout)
	}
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
		return os.CopyFS(os.Args[2], skills.Files)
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
	framework, err := fs.Sub(hud.Files, "dist/framework")
	if err != nil {
		return err
	}
	if err := apps.IncludeFramework(framework); err != nil {
		return err
	}
	if action == "tailnet" {
		return tailnet(data, os.Args[2:])
	}
	secure, tlsErr := local.ReadHTTPS(filepath.Join(data, "https"))
	devices, err := local.ReadTailnet(data)
	if err != nil {
		return err
	}
	if action == "list" || action == "origin" {
		if tlsErr != nil {
			return tlsErr
		}
		base := localOrigin(port)
		origin := base.String()
		if secure != nil {
			origin = secure.Origin.String()
		}
		var others []domain.Instance
		if devices != nil {
			if err := devices.Find(context.Background()); err == nil {
				origin = devices.Origin.String()
				others, _ = local.Machines{}.Others(context.Background())
			} else {
				fmt.Fprintln(os.Stderr, "Your other devices can't open these:", err)
			}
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
		for _, other := range others {
			fmt.Printf("%s/\tVoss at %s\n", other.Origin, other.Machine)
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
	listeners, port, err := listen(port, net.Listen)
	if err != nil {
		return err
	}
	for _, ln := range listeners {
		defer ln.Close()
	}
	db, err := local.Open(filepath.Join(data, "voss.sqlite"))
	if err != nil {
		return err
	}
	defer db.Close()
	apps.Audit = db
	if err := db.MigrateLinks(apps); err != nil {
		return err
	}
	base := localOrigin(port)
	core := &player.Player{Applications: apps, Data: db, Version: version, Updates: updater.New(updater.Options{})}
	access := &player.Access{Dialog: local.Desktop{}, Store: db}
	limits := func(handler http.Handler) *http.Server {
		return &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 75 * time.Second, IdleTimeout: time.Minute}
	}
	handler := func(origin url.URL) http.Handler {
		return web.Handler(core, hud.Files, origin, token, access.At(origin.String()), nil)
	}
	srv := limits(web.Legacy(authority("127.0.0.1", port), base, handler(base)))
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 3)
	preferred := base.String()
	if secure != nil {
		core.Hostnames = []string{secure.Origin.Hostname()}
		var listener net.Listener
		listener, tlsErr = net.Listen("tcp4", net.JoinHostPort("127.0.0.1", secure.ListenPort))
		if tlsErr == nil {
			defer listener.Close()
			preferred = secure.Origin.String()
			https := limits(handler(secure.Origin))
			defer https.Close()
			https.TLSConfig = &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{secure.Certificate}}
			go func() { done <- https.ServeTLS(listener, "", "") }()
		}
	}
	if tlsErr != nil {
		fmt.Fprintln(os.Stderr, "Voss HTTPS unavailable:", tlsErr)
	}
	if devices != nil {
		core.Instances = local.Machines{}
		defer devices.Shut(func(string) bool { return true })
		go open(ctx, devices, func(target string) http.Handler {
			d := &web.Devices{Origin: devices.Origin, Owner: devices.Owner, Network: devices, Target: target, Commands: player.FromDevice{Player: core}}
			return d.Admit(web.Handler(core, hud.Files, d.Origin, token, access.At(d.Origin.String()), d))
		}, limits)
	}
	fmt.Printf("Voss %s/  ·  request access in the browser\n", preferred)
	defer srv.Close()
	for _, ln := range listeners {
		go func() { done <- srv.Serve(ln) }()
	}
	go sweep(ctx, apps)
	// A failure shows up again, with its caller, on the first call.
	go func() { _ = local.WarmEngine() }()
	select {
	case <-ctx.Done():
		return nil
	case err := <-done:
		return err
	}
}

// sweep follows deletions in T3 Code, which tells nobody about them. A machine without it has nothing to follow.
func sweep(ctx context.Context, apps *local.Apps) {
	for {
		if err := apps.Sweep(ctx); err != nil && !errors.Is(err, domain.ErrSourceUnavailable) {
			fmt.Fprintln(os.Stderr, "Couldn’t remove what deleted threads left:", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Hour):
		}
	}
}

// listen opens a port at both loopback addresses, because a browser may look for the local name at either.
// A machine without IPv6 has only the first. If another program holds the second, it could pass for Voss.
func listen(port string, open func(network, address string) (net.Listener, error)) ([]net.Listener, string, error) {
	for tries := 1; ; tries++ {
		four, err := open("tcp4", net.JoinHostPort("127.0.0.1", port))
		if err != nil {
			return nil, "", err
		}
		_, given, _ := net.SplitHostPort(four.Addr().String())
		six, err := open("tcp6", net.JoinHostPort("::1", given))
		if err == nil {
			return []net.Listener{four, six}, given, nil
		}
		if errors.Is(err, syscall.EADDRNOTAVAIL) || errors.Is(err, syscall.EAFNOSUPPORT) {
			return []net.Listener{four}, given, nil
		}
		four.Close()
		// Any free port will do for port 0, so one that is taken at the second address is no failure yet.
		if port != "0" || tries == 10 || !errors.Is(err, syscall.EADDRINUSE) {
			return nil, "", fmt.Errorf("Voss needs port %s at [::1] too, where a browser can look for %s: %w", given, domain.Hostname, err)
		}
	}
}

// localOrigin is where a browser of this machine opens Voss.
func localOrigin(port string) url.URL {
	return url.URL{Scheme: "http", Host: authority(domain.Hostname, port)}
}

// authority leaves out the port of HTTP, as browsers do.
func authority(host, port string) string {
	if port == "80" {
		return host
	}
	return net.JoinHostPort(host, port)
}

// tailnet turns the address for other devices on or off. A running Voss reads it when it starts.
func tailnet(data string, words []string) error {
	port := "443"
	switch {
	case len(words) == 1 && words[0] == "off":
		return local.WriteTailnet(data, "")
	case len(words) == 2 && words[0] == "on":
		port = words[1]
	case len(words) != 1 || words[0] != "on":
		return fmt.Errorf("usage: voss tailnet on [port] | off")
	}
	devices := &local.Tailnet{Port: port}
	if err := devices.Find(context.Background()); err != nil {
		return err
	}
	if err := local.WriteTailnet(data, port); err != nil {
		return err
	}
	fmt.Println(devices.Origin.String())
	return nil
}

// open keeps the tailnet address while Voss runs. Tailscale can start later than Voss, and end before it.
func open(ctx context.Context, devices *local.Tailnet, handler func(target string) http.Handler, limits func(http.Handler) *http.Server) {
	ln, err := devices.Listen()
	if err != nil {
		fmt.Fprintln(os.Stderr, "Voss tailnet address unavailable:", err)
		return
	}
	defer ln.Close()
	target := "http://" + ln.Addr().String()
	said := ""
	for served := false; ctx.Err() == nil; {
		err := error(nil)
		if !served {
			err = devices.Find(ctx)
		}
		if err == nil {
			if !served {
				served = true
				srv := limits(handler(target))
				defer srv.Close()
				go srv.Serve(ln)
			}
			err = devices.Open(devices.Port, target)
		}
		if err == nil {
			said = ""
			fmt.Printf("Voss %s/  ·  on your other devices\n", devices.Origin.String())
			select {
			case <-ctx.Done():
				return
			case <-devices.Ended(devices.Port):
			}
		} else if said != err.Error() {
			said = err.Error()
			fmt.Fprintln(os.Stderr, "Voss tailnet address unavailable:", said)
		}
		select {
		case <-ctx.Done():
		case <-time.After(3 * time.Second):
		}
	}
}
