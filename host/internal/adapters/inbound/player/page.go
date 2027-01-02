// The page of a baba: its document with the switcher of Voss added to it.
package player

import (
	"bytes"
	"context"
	"encoding/json"
	"html"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// What a baba and the switcher in its page may ask for. Registering projects and the resources of Home are for Home alone.
var pageOps = map[string]bool{
	"state":     true,
	"directory": true, "invoke": true, "storage.get": true, "storage.set": true, "changes": true, "visit": true, "seen": true,
	"library": true, "pin": true, "unpin": true, "observe": true,
}

// Shown in place of a baba that is not there. The switcher says so.
const missing = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Baba Voss</title>
</head>
<body></body>
</html>
`

// find names the baba of an address, and the checkout when the address has one. Home owns the short addresses.
func find(list []domain.Baba, path string) (app domain.Baba, tree string) {
	scope, name, deep := strings.Cut(path[1:], "/")
	if !deep {
		return domain.Baba{ID: domain.HomeID}, ""
	}
	project, tree, linked := strings.Cut(scope, "@")
	for _, app := range list {
		if app.Path == "/"+project+"/"+name && (!linked || app.Checkout) {
			return app, tree
		}
	}
	return domain.Baba{}, ""
}

func checkouts(ctx context.Context, p ports.Player) []domain.Checkout {
	value, _ := p.Run(ctx, domain.Request{Op: "directory"})
	directory, _ := value.(map[string]any)
	trees, _ := directory["checkouts"].([]domain.Checkout)
	return trees
}

// position is where the person left the avatar, as JSON. It is empty until it was moved.
func position(ctx context.Context, p ports.Player) json.RawMessage {
	value, err := p.Run(ctx, domain.Request{Op: "storage.get", Name: "hud.position", Entry: domain.Entry{URL: "/"}})
	if saved, ok := value.(json.RawMessage); err == nil && ok && len(saved) > 0 {
		return saved
	}
	return json.RawMessage("null")
}

// asPage puts the switcher before the first script. Relative addresses keep pointing into the files of the baba.
func asPage(document []byte, source, script string, about map[string]any) []byte {
	// Encoded JSON has no "<", so it cannot end the script around it.
	data, _ := json.Marshal(about)
	// A style that never arrives keeps the page before this one on screen, until the first reads are drawn here or it took too long.
	head := "<base href=\"" + html.EscapeString(source) + "\">\n<script>vossPage = " + string(data) + `
if (vossPage.embedded) history.replaceState(null, "", vossPage.embedded + location.search)
vossPage.port = new Promise((done) => addEventListener("message", (e) => e.source === window && e.data === "voss:connect" && done(e.ports[0])))
const wait = document.createElement("link")
Object.assign(wait, { rel: "stylesheet", blocking: "render", href: "/_/page-wait.css" })
// Without a page of Voss before it there is nothing to hold but the white of an empty tab.
if (window.navigation?.activation ? navigation.activation.from : history.length > 1) document.head.append(wait)
vossPage.show = () => document.fonts.load('1em "Inter Variable"').finally(() => wait.remove())
// What the last visit left was drawn, or it takes too long.
addEventListener("voss:drawn", vossPage.show, { once: true })
setTimeout(vossPage.show, 450)</script>
<script defer src="` + script + `"></script>
`
	// Without a word about it a browser draws a page on white, in a dark desktop too.
	if !bytes.Contains(document, []byte("color-scheme")) {
		head = "<meta name=\"color-scheme\" content=\"light dark\">\n" + head
	}
	at := bytes.Index(document, []byte("<head>"))
	if at < 0 {
		return append([]byte("<!doctype html>\n"+head), document...)
	}
	at += len("<head>")
	return bytes.Join([][]byte{document[:at], []byte("\n" + head), document[at:]}, nil)
}
