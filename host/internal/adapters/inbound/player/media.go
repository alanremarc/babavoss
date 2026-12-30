// Serve what a baba shows from its project: pictures, sounds and videos, and nothing that a browser would run.
package player

import (
	"io"
	"mime"
	"net/http"
	"path"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/ports"
)

func media(w http.ResponseWriter, r *http.Request, p ports.Player, id, tree, name string) {
	kind := mime.TypeByExtension(path.Ext(name))
	group, _, _ := strings.Cut(kind, "/")
	if group != "image" && group != "audio" && group != "video" {
		http.NotFound(w, r)
		return
	}
	file, err := p.Media(r.Context(), id, tree, name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	content, ok := file.(io.ReadSeeker)
	if err != nil || !ok || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", kind)
	// A picture can hold a script, which runs only when it is opened as a document.
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Cache-Control", "private, no-cache")
	http.ServeContent(w, r, "", info.ModTime(), content)
}
