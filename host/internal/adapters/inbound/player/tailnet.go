// The way in for the person's other devices: Tailscale names the caller, and previews get addresses that work there.
package player

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/ports"
)

// Devices serves one instance at its tailnet address.
type Devices struct {
	Origin url.URL
	// Owner is the only login that gets in.
	Owner   string
	Network ports.Tailnet
	// Target is the loopback address behind every port.
	Target string
	// Commands is the command line of this instance, for a device that sends one.
	Commands Commands
	open     sync.Map
}

const loopback = "http://127.0.0.1:"

// A whole text of an answer that is a loopback address. Inside a longer text the quote before it is escaped.
var localAddress = regexp.MustCompile(`([:,\[]")http://127\.0\.0\.1:([0-9]{1,5})(["/?#])`)

// at returns the address of a local port for a device.
func (d *Devices) at(port string) string {
	return "https://" + net.JoinHostPort(d.Origin.Hostname(), port)
}

// addresses replaces the local addresses in an answer that the baba may show, and opens them.
func (d *Devices) addresses(answer json.RawMessage, origins []string) (json.RawMessage, error) {
	// Voss keeps its own port, which its address leaves out when it is that of HTTPS.
	own := d.Origin.Port()
	if own == "" {
		own = "443"
	}
	may := func(port string) bool {
		if _, err := strconv.ParseUint(port, 10, 16); err != nil || port[0] == '0' || port == own {
			return false
		}
		return slices.Contains(origins, loopback+"*") || slices.Contains(origins, loopback+port)
	}
	for _, found := range localAddress.FindAllSubmatch(answer, -1) {
		port := string(found[2])
		if !may(port) {
			continue
		}
		if _, known := d.open.Load(port); !known {
			// A preview gets another port each time, so those that ended make room first.
			d.Network.Shut(func(port string) bool {
				if _, preview := d.open.Load(port); !preview || answers(port) {
					return false
				}
				d.open.Delete(port)
				return true
			})
		}
		if err := d.Network.Open(port, d.Target); err != nil {
			return nil, fmt.Errorf("The tool already ran. Only its preview could not be opened on this device: %w", err)
		}
		d.open.Store(port, true)
	}
	return localAddress.ReplaceAllFunc(answer, func(text []byte) []byte {
		found := localAddress.FindSubmatch(text)
		if port := string(found[2]); may(port) {
			return []byte(string(found[1]) + d.at(port) + string(found[3]))
		}
		return text
	}), nil
}

func answers(port string) bool {
	c, err := net.DialTimeout("tcp4", "127.0.0.1:"+port, time.Second)
	if err != nil {
		return false
	}
	c.Close()
	return true
}

// origins are the addresses that a baba may show, as a device reaches them.
func (d *Devices) origins(declared []string) []string {
	shown := slices.Clone(declared)
	for i, origin := range shown {
		if port, local := strings.CutPrefix(origin, loopback); local {
			shown[i] = d.at(port)
		}
	}
	return shown
}

// Admit lets the owner in and leads each port to what is behind it.
func (d *Devices) Admit(voss http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Tailscale removes such a header from what a caller sent.
		if login := r.Header.Get("Tailscale-User-Login"); login == "" || login != d.Owner {
			http.Error(w, "This Voss opens for the devices of its owner only.", http.StatusForbidden)
			return
		}
		if r.URL.Path == "/_/command" {
			d.command(w, r)
			return
		}
		if name, port, err := net.SplitHostPort(r.Host); err == nil && name == d.Origin.Hostname() {
			if _, preview := d.open.Load(port); preview {
				d.pass(w, r, port)
				return
			}
		}
		voss.ServeHTTP(w, r)
	})
}

// command runs the words that `voss --at` sent from another device, as the command line of this machine does.
func (d *Devices) command(w http.ResponseWriter, r *http.Request) {
	// A page says where it comes from and a program does not, so no site that the person visits can send a command.
	if r.Method != "POST" || r.Host != d.Origin.Host || r.Header.Get("Origin") != "" || r.Header.Get("X-Voss") != "1" {
		http.Error(w, "Commands come from voss --at alone.", http.StatusForbidden)
		return
	}
	var words []string
	// The largest input of a tool, with room for the words around it.
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 5<<20)).Decode(&words); err != nil {
		http.Error(w, "invalid command", http.StatusBadRequest)
		return
	}
	var printed bytes.Buffer
	answer := struct {
		Output string `json:"output"`
		Error  string `json:"error,omitempty"`
	}{}
	if err := Command(r.Context(), d.Commands, words, &printed); err != nil {
		answer.Error = err.Error()
	}
	answer.Output = printed.String()
	w.Header().Set("Content-Type", "application/json")
	// What a tool gave is JSON already, so its signs stay as they are and the answer stays near its size.
	sent := json.NewEncoder(w)
	sent.SetEscapeHTML(false)
	sent.Encode(answer)
}

// foreign reports whether another site sent a request that does more than open a preview as a page of its own.
func (d *Devices) foreign(r *http.Request) bool {
	h := r.Header
	switch h.Get("Sec-Fetch-Site") {
	case "same-origin", "none":
		return false
	case "same-site", "":
		// The same site can be another machine of the tailnet. An older browser names only the origin, and a program neither.
		origin := h.Get("Origin")
		if origin == "" {
			return false
		}
		from, err := url.Parse(origin)
		return err != nil || from.Scheme != "https" || from.Hostname() != d.Origin.Hostname()
	}
	return r.Method != "GET" || h.Get("Sec-Fetch-Mode") != "navigate" || h.Get("Sec-Fetch-Dest") != "document"
}

// pass hands a request to a preview, which believes that it is asked on this computer.
func (d *Devices) pass(w http.ResponseWriter, r *http.Request, port string) {
	// A preview expects this computer only and may answer whoever asks, so Voss checks.
	if d.foreign(r) {
		http.Error(w, "Another site can only link to a preview.", http.StatusForbidden)
		return
	}
	here, there := loopback+port, d.at(port)
	swap := func(h http.Header, name, from, to string) {
		if rest, ok := strings.CutPrefix(h.Get(name), from); ok && (rest == "" || rest[0] == '/') {
			h.Set(name, to+rest)
		}
	}
	// A video or a socket stays open for longer than any answer of Voss.
	c := http.NewResponseController(w)
	c.SetReadDeadline(time.Time{})
	c.SetWriteDeadline(time.Time{})
	target, _ := url.Parse(here)
	proxy := httputil.ReverseProxy{
		FlushInterval: -1,
		Rewrite: func(p *httputil.ProxyRequest) {
			p.SetURL(target)
			for name := range p.Out.Header {
				if strings.HasPrefix(name, "Tailscale-") {
					p.Out.Header.Del(name)
				}
			}
			swap(p.Out.Header, "Origin", there, here)
			swap(p.Out.Header, "Referer", there, here)
		},
		ModifyResponse: func(r *http.Response) error {
			swap(r.Header, "Location", here, there)
			swap(r.Header, "Access-Control-Allow-Origin", here, there)
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
			http.Error(w, "The preview does not answer", http.StatusBadGateway)
		},
	}
	proxy.ServeHTTP(w, r)
}
