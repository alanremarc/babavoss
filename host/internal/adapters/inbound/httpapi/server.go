// Package httpapi serves sessions over HTTP and event streams. This file holds the server and its routes.
package httpapi

import (
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

//go:embed all:dist
var embedded embed.FS

// maxBodyBytes bounds a request, of which an imported session is the largest.
const maxBodyBytes = 64 << 20

// keepAlive is how often a quiet event stream says that it is still there.
var keepAlive = 20 * time.Second

// Config describes the daemon to its clients and says who may talk to it.
type Config struct {
	Port     int
	BindHost string // empty for loopback
	Token    string // the bearer token that opens everything
	// RequireAuth asks everyone for the token. A server that is not bound to loopback always does.
	RequireAuth bool

	Version     string
	DataDir     string
	DistDir     string
	MachineName string
	Ephemeral   bool
	StartedAt   time.Time

	OnShutdown func() // called once an answer to a shutdown was sent
}

// Server answers HTTP requests from an engine.
type Server struct {
	cfg       Config
	engine    ports.Engine
	screenKey []byte
	hud       fs.FS
}

// NewServer makes a server for an engine.
func NewServer(cfg Config, engine ports.Engine) *Server {
	if !isLoopback(cfg.BindHost) {
		cfg.RequireAuth = true
	}
	hud, err := fs.Sub(embedded, "dist")
	if err != nil {
		panic(err) // the directory is part of the binary
	}
	s := &Server{cfg: cfg, engine: engine, screenKey: make([]byte, 32), hud: hud}
	_, _ = rand.Read(s.screenKey) // never fails
	return s
}

// Handler returns every route of the server.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	api := func(pattern string, handler func(http.ResponseWriter, *http.Request) error) {
		mux.Handle(pattern, s.guard(handler))
	}

	// Whoever looks for a daemon finds it before it has a token.
	mux.HandleFunc("GET /__api/ping", s.ping)
	api("GET /__api/status", s.status)
	api("POST /__api/service", s.applyService)
	api("POST /__api/shutdown", s.shutdown)
	api("GET /__api/settings", s.settings)
	api("PATCH /__api/settings", s.patchSettings)

	api("GET /__api/skills", s.skills)
	api("GET /__api/workdirs", s.workdirs)

	api("GET /__api/sessions", s.listSessions)
	api("POST /__api/sessions", s.createSession)
	api("POST /__api/sessions/import", s.importSession)
	api("GET /__api/sessions/{ref}", s.getSession)
	api("DELETE /__api/sessions/{ref}", s.deleteSession)
	api("GET /__api/sessions/{ref}/export", s.exportSession)
	api("GET /__api/sessions/{ref}/snapshots", s.snapshots)
	api("POST /__api/sessions/{ref}/fork", s.forkSession)
	api("POST /__api/sessions/{ref}/rename", s.renameSession)
	api("POST /__api/sessions/{ref}/reset", s.resetSession)
	api("POST /__api/sessions/{ref}/reload", s.reloadSession)
	api("POST /__api/sessions/{ref}/close", s.closeSession)
	api("POST /__api/sessions/{ref}/open", s.openSession)
	api("POST /__api/sessions/{ref}/undo", s.undoSession)
	api("POST /__api/sessions/{ref}/restore", s.restoreSession)

	// The three routes a screen may use, from an origin of its own and with a token of its own.
	screen := func(method, operation string, handler func(http.ResponseWriter, *http.Request) error) {
		path := "/__api/sessions/{ref}/" + operation
		mux.Handle(method+" "+path, s.guardScreen(handler))
		mux.HandleFunc("OPTIONS "+path, preflight)
	}
	screen("GET", "view", s.view)
	screen("POST", "act", s.act)
	screen("GET", "events", s.sessionEvents)

	api("GET /__api/events", s.globalEvents)
	api("GET /__api/audit/events", s.auditEvents)
	api("GET /__api/journals", s.journals)
	api("POST /__api/journals", s.addJournal)
	api("/__api/", func(_ http.ResponseWriter, r *http.Request) error {
		return domain.NewError(domain.E_NOT_FOUND, "there is no %s %s", r.Method, r.URL.Path)
	})

	mux.HandleFunc("GET /__screen/{ref}/{path...}", s.screen)
	mux.HandleFunc("GET /__hud/{path...}", s.hudAsset)
	mux.HandleFunc("GET /{$}", s.shell)
	mux.HandleFunc("GET /{name}", s.shell)
	mux.HandleFunc("GET /-/audit", s.shell)
	mux.HandleFunc("GET /-/settings", s.shell)
	return mux
}

func writeJSON(w http.ResponseWriter, status int, body any) error {
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	header := w.Header()
	header.Set("Content-Type", "application/json; charset=utf-8")
	header.Set("Cache-Control", "no-store")
	header.Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_, _ = w.Write(append(raw, '\n')) // the reader may be gone
	return nil
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	known, ok := errors.AsType[*domain.Error](err)
	if !ok {
		known = domain.NewError(domain.E_PROGRAM, "%s", err.Error())
	}
	if wantsText(r) {
		writeText(w, known.HTTPStatus(), known.Error()+"\n")
		return
	}
	_ = writeJSON(w, known.HTTPStatus(), ports.ErrorResponse{Code: known.Code, Message: known.Message})
}

func writeText(w http.ResponseWriter, status int, text string) {
	header := w.Header()
	header.Set("Content-Type", "text/plain; charset=utf-8")
	header.Set("Cache-Control", "no-store")
	header.Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(text))
}

// wantsText reports whether a caller asks for plain text and not for JSON.
func wantsText(r *http.Request) bool {
	accept := r.Header.Get("Accept")
	return strings.Contains(accept, "text/plain") && !strings.Contains(accept, "application/json")
}

// readJSON reads a body into a value. An empty body leaves it as it is when the route needs none.
func readJSON(w http.ResponseWriter, r *http.Request, into any, needed bool) error {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	err := decoder.Decode(into)
	if err != nil && !needed && errors.Is(err, io.EOF) {
		return nil
	}
	if err != nil {
		return domain.NewError(domain.E_INVALID, "the body is not the JSON this route takes: %v", err)
	}
	if decoder.More() {
		return domain.NewError(domain.E_INVALID, "the body has more than one JSON value")
	}
	return nil
}

func orEmpty[T any](list []T) []T {
	if list == nil {
		return []T{}
	}
	return list
}
