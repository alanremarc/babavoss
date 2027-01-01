// The address of this machine in the person's Tailscale network, held open by the Tailscale program.
package local

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type Tailnet struct {
	Port string
	// Owner is the login of this machine. Origin is where its other devices find Voss.
	Owner  string
	Origin url.URL
	// User is the account that Tailscale runs under. It is root, except for a stand-in.
	User uint32

	mu   sync.Mutex
	open map[string]*opened
}

type opened struct {
	stop context.CancelFunc
	done chan struct{}
}

func validPort(port string) bool {
	n, err := strconv.ParseUint(port, 10, 16)
	return err == nil && n > 0 && strconv.Itoa(int(n)) == port
}

// ReadTailnet returns nil when the person has not turned the address on.
func ReadTailnet(data string) (*Tailnet, error) {
	raw, err := os.ReadFile(filepath.Join(data, "tailnet"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	port := strings.TrimSpace(string(raw))
	if !validPort(port) {
		return nil, errors.New("expected a port in the tailnet file")
	}
	return &Tailnet{Port: port, open: map[string]*opened{}}, nil
}

// WriteTailnet turns the address on at a port, or off without one.
func WriteTailnet(data, port string) error {
	path := filepath.Join(data, "tailnet")
	if port == "" {
		if err := os.Remove(path); !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	if !validPort(port) {
		return errors.New("expected a port")
	}
	if err := os.MkdirAll(data, 0700); err != nil {
		return err
	}
	return os.WriteFile(path, []byte(port+"\n"), 0600)
}

func tailscale() string {
	if path, err := exec.LookPath("tailscale"); err == nil {
		return path
	}
	// The app of macOS puts nothing on the path.
	return "/Applications/Tailscale.app/Contents/MacOS/Tailscale"
}

// What Tailscale says about this machine and its network.
type network struct {
	BackendState   string
	CertDomains    []string
	MagicDNSSuffix string
	Self           struct {
		UserID int64
		Tags   []string
	}
	User map[string]struct{ LoginName string }
	// Peer holds the other machines, and only when they were asked for.
	Peer map[string]struct {
		DNSName string
		UserID  int64
		Online  bool
		Tags    []string
	}
}

func ask(ctx context.Context, peers bool) (status network, err error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, tailscale(), "status", "--json", "--peers="+strconv.FormatBool(peers)).Output()
	if err != nil {
		return status, errors.New("Tailscale does not answer")
	}
	if err = json.Unmarshal(out, &status); err == nil && status.BackendState != "Running" {
		err = errors.New("Tailscale is not connected")
	}
	return status, err
}

var machineName = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// Machine returns the tailnet address of another machine of this network, named as Tailscale names it.
// A port follows the name when the address there has one.
func Machine(ctx context.Context, name string) (url.URL, error) {
	status, err := ask(ctx, false)
	if err != nil {
		return url.URL{}, err
	}
	host, port, found := strings.Cut(strings.ToLower(name), ":")
	host = strings.TrimSuffix(host, "."+status.MagicDNSSuffix)
	if status.MagicDNSSuffix == "" || !machineName.MatchString(host) || found && !validPort(port) {
		return url.URL{}, fmt.Errorf("%s is no machine of your Tailscale network: name it as Tailscale does, such as desk or desk:8443", name)
	}
	host += "." + status.MagicDNSSuffix
	if found && port != "443" {
		host = net.JoinHostPort(host, port)
	}
	return url.URL{Scheme: "https", Host: host}, nil
}

// Find asks Tailscale for the name and the owner of this machine.
func (t *Tailnet) Find(ctx context.Context) error {
	if !knowsCaller {
		return errors.New("Voss can be opened from other devices only when it runs on Linux, where it can tell Tailscale from another program")
	}
	status, err := ask(ctx, false)
	if err != nil {
		return err
	}
	owner := status.User[strconv.FormatInt(status.Self.UserID, 10)].LoginName
	switch {
	case len(status.CertDomains) == 0:
		return errors.New("HTTPS certificates are off for this tailnet: turn them on under DNS in the Tailscale admin console")
	case len(status.Self.Tags) > 0 || owner == "":
		return errors.New("this machine belongs to a tag in Tailscale, so it has no owner to let in")
	}
	host := status.CertDomains[0]
	if t.Port != "443" {
		host = net.JoinHostPort(host, t.Port)
	}
	t.Owner, t.Origin = owner, url.URL{Scheme: "https", Host: host}
	return nil
}

// Listen opens the loopback port that Tailscale leads to. Every program of this machine can connect to it and
// claim any login, so a connection that Tailscale does not hold is closed before anything is read from it.
func (t *Tailnet) Listen() (net.Listener, error) {
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	return &fromTailscale{Listener: ln, user: t.User}, nil
}

type fromTailscale struct {
	net.Listener
	user uint32
	said sync.Once
}

func (l *fromTailscale) Accept() (net.Conn, error) {
	for {
		c, err := l.Listener.Accept()
		if err != nil {
			return nil, err
		}
		if heldBy(c, l.user) {
			return c, nil
		}
		c.Close()
		l.said.Do(func() {
			fmt.Fprintln(os.Stderr, "Voss closed a connection to its tailnet address: it did not come from a Tailscale that runs as root")
		})
	}
}

// Open leads a port of the tailnet address to a loopback address, until Close or until Tailscale ends it.
func (t *Tailnet) Open(port, target string) error {
	// Tailscale refuses a change that another one overtakes, so they go one by one.
	t.mu.Lock()
	defer t.mu.Unlock()
	if one := t.open[port]; one != nil {
		select {
		case <-one.done:
		default:
			return nil
		}
	}
	var err error
	for range 3 {
		var one *opened
		if one, err = serve(port, target); err == nil {
			t.open[port] = one
			return nil
		}
		if !strings.Contains(err.Error(), "try again") {
			break
		}
	}
	return err
}

func serve(port, target string) (*opened, error) {
	ctx, stop := context.WithCancel(context.Background())
	cmd := exec.CommandContext(ctx, tailscale(), "serve", "--https="+port, target)
	out, err := cmd.StdoutPipe()
	if err != nil {
		stop()
		return nil, err
	}
	cmd.Stderr = cmd.Stdout
	one := &opened{stop, make(chan struct{})}
	started, ready := make(chan error, 1), make(chan struct{})
	var said []string
	go func() {
		defer close(one.done)
		defer endWithVoss(cmd)()
		err := cmd.Start()
		started <- err
		if err != nil {
			return
		}
		lines := bufio.NewScanner(out)
		for up := false; lines.Scan(); {
			if up {
				continue
			}
			if up = strings.HasPrefix(lines.Text(), "https://"); up {
				close(ready)
			} else if text := strings.TrimSpace(lines.Text()); text != "" {
				said = append(said, text)
			}
		}
		cmd.Wait()
	}()
	if <-started != nil {
		stop()
		return nil, errors.New("Tailscale is not installed")
	}
	select {
	case <-ready:
		return one, nil
	case <-one.done:
		stop()
		return nil, fmt.Errorf("Tailscale: %s", strings.Join(said, " "))
	case <-time.After(10 * time.Second):
		stop()
		<-one.done
		return nil, fmt.Errorf("Tailscale did not open port %s: %s", port, strings.Join(said, " "))
	}
}

// Shut ends the ports for which `ended` is true.
func (t *Tailnet) Shut(ended func(port string) bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	for port, one := range t.open {
		if ended(port) {
			one.stop()
			<-one.done
			delete(t.open, port)
		}
	}
}

// Ended is closed when a port is no longer open.
func (t *Tailnet) Ended(port string) <-chan struct{} {
	t.mu.Lock()
	defer t.mu.Unlock()
	if one := t.open[port]; one != nil {
		return one.done
	}
	done := make(chan struct{})
	close(done)
	return done
}

// Machines are the other machines of the person in the Tailscale network.
type Machines struct {
	// Client reaches a tailnet address. Without one the usual client does.
	Client *http.Client
}

// Others returns the instances that answer at the tailnet addresses of the person's other machines.
// A machine of another login, a tagged one and one that is away are not asked.
func (m Machines) Others(ctx context.Context) ([]domain.Instance, error) {
	status, err := ask(ctx, true)
	if err != nil {
		return nil, err
	}
	if len(status.Self.Tags) > 0 {
		return nil, nil
	}
	// The first answer of a machine takes longest, while Tailscale finds the way to it.
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	client := m.Client
	if client == nil {
		client = http.DefaultClient
	}
	var found []domain.Instance
	var mu sync.Mutex
	var asked sync.WaitGroup
	for _, peer := range status.Peer {
		host := strings.TrimSuffix(peer.DNSName, ".")
		if peer.UserID != status.Self.UserID || len(peer.Tags) > 0 || !peer.Online || host == "" {
			continue
		}
		origin := "https://" + host
		asked.Go(func() {
			if answers(ctx, client, origin) {
				mu.Lock()
				defer mu.Unlock()
				name, _, _ := strings.Cut(host, ".")
				found = append(found, domain.Instance{Machine: name, Origin: origin})
			}
		})
	}
	asked.Wait()
	slices.SortFunc(found, func(a, b domain.Instance) int { return strings.Compare(a.Machine, b.Machine) })
	return found, nil
}

// answers says whether a Voss names itself at an address.
func answers(ctx context.Context, client *http.Client, origin string) bool {
	req, err := http.NewRequestWithContext(ctx, "GET", origin+"/_/health", nil)
	if err != nil {
		return false
	}
	res, err := client.Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	said, _ := io.ReadAll(io.LimitReader(res.Body, 64))
	return res.StatusCode == http.StatusOK && strings.HasPrefix(string(said), "voss ")
}
