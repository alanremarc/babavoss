// Read an explicitly provisioned loopback TLS identity without modifying machine trust.
package local

import (
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type HTTPS struct {
	Origin      url.URL
	ListenPort  string
	Certificate tls.Certificate
}

var localName = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.localhost$`)

func ReadHTTPS(dir string) (*HTTPS, error) {
	info, err := os.Lstat(dir)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, fmt.Errorf("expected a private HTTPS directory (0700)")
	}
	for _, name := range []string{"address", "cert.pem", "key.pem"} {
		file, err := os.Lstat(filepath.Join(dir, name))
		if err != nil {
			return nil, err
		}
		if !file.Mode().IsRegular() || (name == "key.pem" && file.Mode().Perm()&0077 != 0) {
			return nil, fmt.Errorf("expected a regular %s and a private key (0600)", name)
		}
	}
	b, err := os.ReadFile(filepath.Join(dir, "address"))
	if err != nil {
		return nil, err
	}
	host, port, err := net.SplitHostPort(strings.TrimSpace(string(b)))
	n, e := strconv.ParseUint(port, 10, 16)
	if err != nil || !localName.MatchString(host) || e != nil || n == 0 || n == 7777 || strconv.Itoa(int(n)) != port {
		return nil, fmt.Errorf("expected <name>.localhost and a valid port")
	}
	pair, err := tls.LoadX509KeyPair(filepath.Join(dir, "cert.pem"), filepath.Join(dir, "key.pem"))
	if err != nil {
		return nil, err
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return nil, err
	}
	if leaf.IsCA {
		return nil, fmt.Errorf("expected a server certificate, got a CA")
	}
	if err = leaf.VerifyHostname(host); err != nil {
		return nil, err
	}
	now := time.Now()
	if now.Before(leaf.NotBefore) || !now.Before(leaf.NotAfter) {
		return nil, fmt.Errorf("HTTPS certificate outside its validity period")
	}
	pair.Leaf = leaf
	authority := net.JoinHostPort(host, port)
	if n == 443 {
		authority = host
	}
	// A local TCP forwarder can own 443 without granting Voss a privileged bind.
	if raw, err := os.ReadFile(filepath.Join(dir, "listen-port")); err == nil {
		port = strings.TrimSpace(string(raw))
		listen, err := strconv.ParseUint(port, 10, 16)
		if n != 443 || err != nil || listen < 1024 || listen == 7777 || strconv.Itoa(int(listen)) != port {
			return nil, fmt.Errorf("listen-port requires HTTPS on 443 and an unprivileged local listener")
		}
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	return &HTTPS{Origin: url.URL{Scheme: "https", Host: authority}, ListenPort: port, Certificate: pair}, nil
}
