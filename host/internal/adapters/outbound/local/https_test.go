// Check local endpoint validation with a disposable leaf and no trust-store changes.
package local

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"math/big"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestLocalHTTPSConfiguration(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "https")
	if v, err := ReadHTTPS(dir); err != nil || v != nil {
		t.Fatalf("HTTPS should be opt-in: %v", err)
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	write := func(name string, b []byte) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), b, 0600); err != nil {
			t.Fatal(err)
		}
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	write("key.pem", pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: raw}))
	issue := func(expires time.Time) {
		t.Helper()
		leaf := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{"voss.localhost", "outside.example"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: expires}
		der, err := x509.CreateCertificate(rand.Reader, leaf, leaf, &key.PublicKey, key)
		if err != nil {
			t.Fatal(err)
		}
		write("cert.pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}))
	}
	issue(time.Now().Add(time.Hour))
	for _, addr := range []string{"outside.example:443", "voss.localhost:0", "voss.localhost:65536", "voss.localhost:443/foo", "voss.localhost:0443", "wrong.localhost:8443", "127.0.0.1:8443", "voss.localhost:7777"} {
		write("address", []byte(addr))
		if _, err := ReadHTTPS(dir); err == nil {
			t.Errorf("accepted %q", addr)
		}
	}
	for _, port := range []string{"8443", "443"} {
		write("address", []byte("voss.localhost:"+port))
		cfg, err := ReadHTTPS(dir)
		want := "https://voss.localhost"
		if port != "443" {
			want += ":" + port
		}
		if err != nil || cfg.ListenPort != port || cfg.Origin.String() != want {
			t.Fatalf("expected %s, error %v", want, err)
		}
	}
	write("listen-port", []byte("8443"))
	if cfg, err := ReadHTTPS(dir); err != nil || cfg.ListenPort != "8443" || cfg.Origin.String() != "https://voss.localhost" {
		t.Fatal("portless origin with local forwarding", err)
	}
	for _, port := range []string{"0", "80", "7777", "0.0.0.0:8443", "65536"} {
		write("listen-port", []byte(port))
		if _, err := ReadHTTPS(dir); err == nil {
			t.Errorf("accepted listen-port %q", port)
		}
	}
	write("listen-port", []byte("8443"))
	write("address", []byte("voss.localhost:8443"))
	if _, err := ReadHTTPS(dir); err == nil {
		t.Fatal("accepted forwarding for a nonstandard public port")
	}
	write("address", []byte("voss.localhost:443"))
	issue(time.Now().Add(-time.Minute))
	if _, err := ReadHTTPS(dir); err == nil {
		t.Fatal("expired leaf accepted")
	}
	issue(time.Now().Add(time.Hour))
	if err := os.Chmod(filepath.Join(dir, "key.pem"), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadHTTPS(dir); err == nil {
		t.Fatal("public key file permissions accepted")
	}
}
