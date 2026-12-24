// The routes of sessions: listed, made, changed, read, and acted on.
package httpapi

import (
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// searchLimit is how many matches are looked at before the other filters apply.
const searchLimit = 200

func (s *Server) listSessions(w http.ResponseWriter, r *http.Request) error {
	query := r.URL.Query()
	limit, err := intParam(query, "limit")
	if err != nil {
		return err
	}
	status := domain.SessionStatus(query.Get("status"))
	filter := ports.ListSessionsFilter{Skill: query.Get("skill"), Workdir: query.Get("workdir")}

	var infos []ports.SessionInfo
	search := strings.TrimSpace(query.Get("q"))
	if search != "" {
		infos, err = s.engine.SearchSessions(r.Context(), search, searchLimit)
	} else {
		infos, err = s.engine.ListSessions(r.Context(), filter)
	}
	if err != nil {
		return err
	}
	sessions := []ports.SessionSummary{}
	for _, info := range infos {
		if (status != "" && info.Session.Status != status) ||
			(filter.Skill != "" && info.Session.Skill != filter.Skill) ||
			(filter.Workdir != "" && info.Session.Workdir != filter.Workdir) {
			continue
		}
		if limit > 0 && len(sessions) == limit {
			break
		}
		sessions = append(sessions, summarize(r, info))
	}
	return writeJSON(w, http.StatusOK, ports.SessionsResponse{Sessions: sessions})
}

func (s *Server) createSession(w http.ResponseWriter, r *http.Request) error {
	var body ports.CreateSessionRequest
	if err := readJSON(w, r, &body, true); err != nil {
		return err
	}
	info, err := s.engine.CreateSession(r.Context(), ports.NewSession{
		Skill: body.Skill, Workdir: body.Workdir, Name: body.Name, Title: body.Title,
	})
	return answerSession(w, r, http.StatusCreated, info, err)
}

func (s *Server) importSession(w http.ResponseWriter, r *http.Request) error {
	var exported domain.ExportedSession
	if err := readJSON(w, r, &exported, true); err != nil {
		return err
	}
	info, err := s.engine.ImportSession(r.Context(), exported)
	return answerSession(w, r, http.StatusCreated, info, err)
}

func (s *Server) getSession(w http.ResponseWriter, r *http.Request) error {
	info, err := s.engine.GetSession(r.Context(), r.PathValue("ref"))
	return answerSession(w, r, http.StatusOK, info, err)
}

func (s *Server) deleteSession(w http.ResponseWriter, r *http.Request) error {
	if err := s.engine.DeleteSession(r.Context(), r.PathValue("ref")); err != nil {
		return err
	}
	return writeOK(w)
}

func (s *Server) exportSession(w http.ResponseWriter, r *http.Request) error {
	exported, err := s.engine.ExportSession(r.Context(), r.PathValue("ref"))
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, exported)
}

func (s *Server) snapshots(w http.ResponseWriter, r *http.Request) error {
	snapshots, err := s.engine.ListSnapshots(r.Context(), r.PathValue("ref"))
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, ports.SnapshotsResponse{Snapshots: orEmpty(snapshots)})
}

func (s *Server) forkSession(w http.ResponseWriter, r *http.Request) error {
	var body ports.ForkSessionRequest
	if err := readJSON(w, r, &body, false); err != nil {
		return err
	}
	info, err := s.engine.ForkSession(r.Context(), r.PathValue("ref"), body.Gen, body.Name)
	return answerSession(w, r, http.StatusCreated, info, err)
}

func (s *Server) renameSession(w http.ResponseWriter, r *http.Request) error {
	var body ports.RenameSessionRequest
	if err := readJSON(w, r, &body, true); err != nil {
		return err
	}
	info, err := s.engine.RenameSession(r.Context(), r.PathValue("ref"), body.Name)
	return answerSession(w, r, http.StatusOK, info, err)
}

func (s *Server) resetSession(w http.ResponseWriter, r *http.Request) error {
	info, err := s.engine.ResetSession(r.Context(), r.PathValue("ref"), s.actor(r, ""))
	return answerSession(w, r, http.StatusOK, info, err)
}

func (s *Server) undoSession(w http.ResponseWriter, r *http.Request) error {
	var body ports.UndoSessionRequest
	if err := readJSON(w, r, &body, false); err != nil {
		return err
	}
	info, err := s.engine.UndoSession(r.Context(), r.PathValue("ref"), body.Gen, s.actor(r, ""))
	return answerSession(w, r, http.StatusOK, info, err)
}

// reloadSession ends the VM and starts another from what is saved. The engine tells open screens to reload.
func (s *Server) reloadSession(w http.ResponseWriter, r *http.Request) error {
	ref := r.PathValue("ref")
	if err := s.engine.CloseSession(r.Context(), ref); err != nil {
		return err
	}
	result, err := s.engine.View(r.Context(), ports.ViewQuery{Ref: ref, Actor: domain.ActorSystem})
	return answerSession(w, r, http.StatusOK, result.Session, err)
}

func (s *Server) closeSession(w http.ResponseWriter, r *http.Request) error {
	ref := r.PathValue("ref")
	if err := s.engine.CloseSession(r.Context(), ref); err != nil {
		return err
	}
	info, err := s.engine.GetSession(r.Context(), ref)
	return answerSession(w, r, http.StatusOK, info, err)
}

func (s *Server) view(w http.ResponseWriter, r *http.Request) error {
	query := r.URL.Query()
	since, err := genParam(query, "since")
	if err != nil {
		return err
	}
	result, err := s.engine.View(r.Context(), ports.ViewQuery{
		Ref: r.PathValue("ref"), Route: query.Get("route"), Since: since, Actor: s.actor(r, query.Get("actor")),
	})
	if err != nil {
		return err
	}
	w.Header().Add("Vary", "Accept")
	w.Header().Set("X-Babavoss-Gen", strconv.Itoa(result.Gen))
	if wantsText(r) {
		writeText(w, http.StatusOK, result.Text+"\n")
		return nil
	}
	return writeJSON(w, http.StatusOK, ports.ViewResponse{
		Session: summarize(r, result.Session), Gen: result.Gen, Full: result.Full, SinceGen: result.SinceGen,
		View: result.View, Text: result.Text, Diff: result.Diff,
	})
}

func (s *Server) act(w http.ResponseWriter, r *http.Request) error {
	var body ports.ActRequest
	if err := readJSON(w, r, &body, true); err != nil {
		return err
	}
	steps := body.Steps
	switch {
	case body.Action != "" && len(steps) > 0:
		return domain.NewError(domain.E_INVALID, "an act has one action or steps, not both")
	case body.Action != "":
		steps = []ports.ActStep{{Action: body.Action, Payload: body.Payload, Route: body.Route}}
	case len(steps) > 0 && steps[0].Route == "":
		steps[0].Route = body.Route
	}
	outcome, err := s.engine.Act(r.Context(), ports.ActCommand{
		Ref: r.PathValue("ref"), Steps: steps, IfGen: body.IfGen, Actor: s.actor(r, body.Actor),
	})
	if err != nil {
		return err
	}
	w.Header().Set("X-Babavoss-Gen", strconv.Itoa(outcome.Gen))
	if conflict := outcome.Conflict; conflict != nil {
		return writeJSON(w, http.StatusConflict, ports.ConflictResponse{
			Status: http.StatusConflict, Code: domain.E_CONFLICT,
			Message:     domain.NewError(domain.E_CONFLICT, "expected gen %d, but the session is at gen %d", conflict.ExpectedGen, conflict.CurrentGen).Message,
			ExpectedGen: conflict.ExpectedGen, CurrentGen: conflict.CurrentGen,
			Diff: conflict.Diff, View: conflict.View, Text: conflict.Text,
		})
	}
	status := http.StatusOK
	if !outcome.Result.OK {
		status = http.StatusUnprocessableEntity
	}
	session := summarize(r, outcome.Session)
	return writeJSON(w, status, ports.ActResponse{
		OK: outcome.Result.OK, Status: status, Gen: outcome.Gen, Result: outcome.Result,
		View: outcome.View, Text: outcome.Text, Session: &session,
	})
}

// actor says who a request comes from. A screen is a person's, whatever it says; anyone else can say.
func (s *Server) actor(r *http.Request, said string) string {
	switch {
	case s.isScreen(r):
		return domain.ActorPerson
	case said == domain.ActorAgent || said == domain.ActorPerson:
		return said
	case isBrowser(r):
		return domain.ActorPerson
	default:
		return domain.ActorAgent
	}
}

func answerSession(w http.ResponseWriter, r *http.Request, status int, info ports.SessionInfo, err error) error {
	if err != nil {
		return err
	}
	return writeJSON(w, status, summarize(r, info))
}

func writeOK(w http.ResponseWriter) error {
	return writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func summarize(r *http.Request, info ports.SessionInfo) ports.SessionSummary {
	session, base := info.Session, baseURL(r)
	summary := ports.SessionSummary{
		SessionID: session.SessionID, Name: session.Name, Title: session.Title,
		Skill: session.Skill, Source: session.Source, Schema: session.Schema, Hash: session.Hash,
		Status: session.Status, Error: session.Error, Viewers: session.Viewers,
		Gen: session.Gen, Route: session.Route, Workdir: session.Workdir,
		URL: base + "/" + session.Name, ScreenURL: base + "/__screen/" + session.SessionID + "/",
		CanUndo: info.CanUndo, CreatedAt: session.CreatedAt, UpdatedAt: session.UpdatedAt,
	}
	if info.HasAvatar {
		summary.AvatarURL = avatarURL(r, session.Skill, session.Workdir)
	}
	return summary
}

func avatarURL(r *http.Request, skill, workdir string) string {
	address := baseURL(r) + "/__api/skills/" + url.PathEscape(skill) + "/avatar"
	if workdir != "" {
		address += "?workdir=" + url.QueryEscape(workdir)
	}
	return address
}

// baseURL is the server's address as the caller knows it.
func baseURL(r *http.Request) string {
	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	return scheme + "://" + r.Host
}

// genParam reads a gen that may be left out. Gen 0 is not the same as none.
func genParam(query url.Values, name string) (*int, error) {
	if query.Get(name) == "" {
		return nil, nil
	}
	gen, err := intParam(query, name)
	return &gen, err
}

func intParam(query url.Values, name string) (int, error) {
	raw := query.Get(name)
	if raw == "" {
		return 0, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < 0 {
		return 0, domain.NewError(domain.E_INVALID, "%s must be a whole number of 0 or more, not %q", name, raw)
	}
	return value, nil
}
