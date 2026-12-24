// The address of a session: a local name or id, or the URL of a session on another host.
package domain

import (
	"net/url"
	"strings"
)

// Address names one session. BaseURL is "http(s)://<host>" for a remote session and empty for a local one.
type Address struct {
	BaseURL string
	Ref     string // the session's name or id
}

// IsRemote reports whether the address names its own host.
func (a Address) IsRemote() bool {
	return a.BaseURL != ""
}

func (a Address) String() string {
	if a.IsRemote() {
		return a.BaseURL + "/" + a.Ref
	}
	return a.Ref
}

// ParseAddress reads "<name>", "<sessionId>", or "http(s)://<host>/<name>".
func ParseAddress(target string) (Address, error) {
	target = strings.TrimSpace(target)
	if !strings.Contains(target, "://") {
		ref, err := NormalizeSessionName(target)
		return Address{Ref: ref}, err
	}

	// The errors do not repeat the URL, which may carry a password.
	parsed, err := url.Parse(target)
	if err != nil {
		return Address{}, NewError(E_INVALID, "the session URL cannot be read: use http(s)://<host>/<name>")
	}
	if (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Hostname() == "" {
		return Address{}, NewError(E_INVALID, "a session URL needs http or https and a host: http(s)://<host>/<name>")
	}
	if parsed.User != nil {
		return Address{}, NewError(E_INVALID, "a session URL carries no user or password: give the token apart from it")
	}
	if parsed.RawQuery != "" || parsed.Fragment != "" {
		return Address{}, NewError(E_INVALID, "a session URL ends with the session's name: http(s)://<host>/<name>")
	}
	ref, err := NormalizeSessionName(strings.Trim(parsed.Path, "/"))
	if err != nil {
		return Address{}, err
	}
	return Address{BaseURL: parsed.Scheme + "://" + strings.ToLower(parsed.Host), Ref: ref}, nil
}
