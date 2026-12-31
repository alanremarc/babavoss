// The way in for the person's other devices: Tailscale names the caller, and previews get addresses that work there.
package player

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"slices"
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
	open   sync.Map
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
	may := func(port string) bool {
		return slices.Contains(origins, loopback+"*") || slices.Contains(origins, loopback+port)
	}
	for _, found := range localAddress.FindAllSubmatch(answer, -1) {
		port := string(found[2])
		if !may(port) || port == d.Origin.Port() {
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
			return nil, err
		}
		d.open.Store(port, true)
	}
	return localAddress.ReplaceAllFunc(answer, func(text []byte) []byte {
		found := localAddress.FindSubmatch(text)
		if port := string(found[2]); may(port) && port != d.Origin.Port() {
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
		if name, port, err := net.SplitHostPort(r.Host); err == nil && name == d.Origin.Hostname() {
			if _, preview := d.open.Load(port); preview {
				d.pass(w, r, port)
				return
			}
		}
		voss.ServeHTTP(w, r)
	})
}

// pass hands a request to a preview, which believes that it is asked on this computer.
func (d *Devices) pass(w http.ResponseWriter, r *http.Request, port string) {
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
