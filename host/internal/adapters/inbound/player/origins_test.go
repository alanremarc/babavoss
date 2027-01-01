// Gives a device the addresses of previews that a package declared, and no other.
package player

import (
	"encoding/json"
	"maps"
	"net/url"
	"testing"
)

func TestDeclaredPreviews(t *testing.T) {
	// 4101 is declared, 4102 is another program and 8443 is the port of Voss itself. None of them has to be open.
	const rest = `"other":"http://127.0.0.1:4102/a","voss":"http://127.0.0.1:8443/",` +
		`"alike":["http://127.0.0.1:41010/","http://127.0.0.1:4101.example.invalid/","http://127.0.0.1:4101@example.invalid/","http://127.0.0.10:4101/","http://localhost:4101/","https://127.0.0.1:4101/"],` +
		`"text":"see http://127.0.0.1:4101/a or \"http://127.0.0.1:4101/a\""}`
	const local = `{"url":"http://127.0.0.1:4101/a?b=c","all":["http://127.0.0.1:4101"],` + rest
	const there = `{"url":"https://desk.example.ts.net:4101/a?b=c","all":["https://desk.example.ts.net:4101"],` + rest
	const target = "http://127.0.0.1:1"
	for name, one := range map[string]struct {
		origins []string
		want    string
		open    openPorts
	}{
		"no origins":       {nil, local, openPorts{}},
		"one exact origin": {[]string{"http://127.0.0.1:4101"}, there, openPorts{"4101": target}},
		"the port of Voss": {[]string{"http://127.0.0.1:8443"}, local, openPorts{}},
	} {
		t.Run(name, func(t *testing.T) {
			open := openPorts{}
			d := &Devices{Origin: url.URL{Scheme: "https", Host: "desk.example.ts.net:8443"}, Network: open, Target: target}
			got, err := d.addresses(json.RawMessage(local), one.origins)
			if err != nil || string(got) != one.want {
				t.Fatalf("%v\ngot  %s\nwant %s", err, got, one.want)
			}
			if !maps.Equal(open, one.open) {
				t.Fatal("opened", open, "instead of", one.open)
			}
		})
	}
}

// A port that Voss holds itself or that no network has is never a preview, whatever the package declared.
func TestPortsThatAreNoPreview(t *testing.T) {
	const host, target = "desk.example.ts.net", "http://127.0.0.1:1"
	for name, one := range map[string]struct {
		voss, port string
		preview    bool
	}{
		"the implied port of Voss":   {host, "443", false},
		"the named port of Voss":     {host + ":8443", "8443", false},
		"443 with Voss at another":   {host + ":8443", "443", true},
		"zero":                       {host, "0", false},
		"a zero before the port":     {host, "04101", false},
		"a zero before that of Voss": {host, "0443", false},
		"the first port":             {host, "1", true},
		"the last port":              {host, "65535", true},
		"a port after the last":      {host, "65536", false},
	} {
		t.Run(name, func(t *testing.T) {
			local := `{"url":"http://127.0.0.1:` + one.port + `/a"}`
			want, opened := local, openPorts{}
			if one.preview {
				want, opened = `{"url":"https://`+host+`:`+one.port+`/a"}`, openPorts{one.port: target}
			}
			for _, declared := range []string{"*", one.port} {
				open := openPorts{}
				d := &Devices{Origin: url.URL{Scheme: "https", Host: one.voss}, Network: open, Target: target}
				got, err := d.addresses(json.RawMessage(local), []string{"http://127.0.0.1:" + declared})
				if err != nil || string(got) != want || !maps.Equal(open, opened) {
					t.Fatalf("declared %s: got %s and opened %v, want %s and %v (%v)", declared, got, open, want, opened, err)
				}
			}
		})
	}
}
