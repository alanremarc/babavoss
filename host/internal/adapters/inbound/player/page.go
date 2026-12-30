// A baba as the page itself: its document with the switcher of Voss added to it.
package player

import (
	"bytes"
	"context"
	"encoding/json"
	"html"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// What a baba and the switcher in its page may ask for. Registering projects and reading for Home stay with the HUD.
var pageOps = map[string]bool{
	"invoke": true, "storage.get": true, "storage.set": true, "changes": true, "visit": true, "seen": true,
	"library": true, "pin": true, "unpin": true, "observe": true,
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
vossPage.port = new Promise((done) => addEventListener("message", (e) => e.source === window && e.data === "voss:connect" && done(e.ports[0])))
const wait = document.createElement("link")
Object.assign(wait, { rel: "stylesheet", blocking: "render", href: "/_/page-wait.css" })
document.head.append(wait)
vossPage.show = () => document.fonts.load('1em "Inter Variable"').finally(() => wait.remove())
// What the last visit left was drawn, or it takes too long.
addEventListener("voss:drawn", vossPage.show, { once: true })
setTimeout(vossPage.show, 450)</script>
<script defer src="` + script + `"></script>
`
	at := bytes.Index(document, []byte("<head>"))
	if at < 0 {
		return append([]byte("<!doctype html>\n"+head), document...)
	}
	at += len("<head>")
	return bytes.Join([][]byte{document[:at], []byte("\n" + head), document[at:]}, nil)
}
