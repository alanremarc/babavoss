// The routes of the daemon itself, its skills and workdirs, its audit, and its journal.
package httpapi

import (
	"net/http"
	"os"
	"runtime"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

func (s *Server) ping(w http.ResponseWriter, _ *http.Request) {
	_ = writeJSON(w, http.StatusOK, ports.PingResponse{
		OK: true, PID: os.Getpid(), Port: s.cfg.Port, Version: s.cfg.Version, StartedAt: s.cfg.StartedAt,
	})
}

func (s *Server) status(w http.ResponseWriter, r *http.Request) error {
	sessions, err := s.engine.ListSessions(r.Context(), ports.ListSessionsFilter{})
	if err != nil {
		return err
	}
	active := 0
	for _, info := range sessions {
		if info.Session.Status == domain.StatusActive {
			active++
		}
	}
	settings, err := s.engine.Settings(r.Context())
	if err != nil {
		return err
	}
	service, err := s.engine.ServiceStatus(r.Context())
	if err != nil {
		return err
	}
	memory, cpu := usage()
	return writeJSON(w, http.StatusOK, ports.StatusResponse{
		PID: os.Getpid(), Port: s.cfg.Port, URL: baseURL(r), Version: s.cfg.Version,
		DataDir: s.cfg.DataDir, DistDir: s.cfg.DistDir, MachineName: s.cfg.MachineName,
		MemoryBytes: memory, CPUMs: cpu, ActiveSessions: active, TotalSessions: len(sessions),
		Ephemeral: s.cfg.Ephemeral, Service: wireService(service), Settings: settings,
	})
}

// usage returns the memory the daemon holds and the CPU time it has used.
func usage() (memoryBytes, cpuMs int64) {
	var memory runtime.MemStats
	runtime.ReadMemStats(&memory)
	var spent syscall.Rusage
	if syscall.Getrusage(syscall.RUSAGE_SELF, &spent) == nil {
		cpuMs = time.Duration(spent.Utime.Nano() + spent.Stime.Nano()).Milliseconds()
	}
	return int64(memory.Sys - memory.HeapReleased), cpuMs
}

func wireService(status ports.ServiceStatus) ports.ServiceStatusWire {
	return ports.ServiceStatusWire(status)
}

func (s *Server) applyService(w http.ResponseWriter, r *http.Request) error {
	var body ports.ServiceActionRequest
	if err := readJSON(w, r, &body, true); err != nil {
		return err
	}
	status, err := s.engine.ApplyService(r.Context(), body.Action)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, wireService(status))
}

func (s *Server) shutdown(w http.ResponseWriter, _ *http.Request) error {
	if s.cfg.OnShutdown == nil {
		return domain.NewError(domain.E_OFF, "this server does not stop on request")
	}
	if err := writeOK(w); err != nil {
		return err
	}
	_ = http.NewResponseController(w).Flush() // the answer goes out before the server does
	go s.cfg.OnShutdown()
	return nil
}

func (s *Server) settings(w http.ResponseWriter, r *http.Request) error {
	settings, err := s.engine.Settings(r.Context())
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, settings)
}

func (s *Server) patchSettings(w http.ResponseWriter, r *http.Request) error {
	var patch domain.SettingsPatch
	if err := readJSON(w, r, &patch, true); err != nil {
		return err
	}
	settings, err := s.engine.PatchSettings(r.Context(), patch)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, settings)
}

func (s *Server) skills(w http.ResponseWriter, r *http.Request) error {
	workdir := r.URL.Query().Get("workdir")
	bundles, err := s.engine.ListSkills(r.Context(), workdir)
	if err != nil {
		return err
	}
	skills := make([]ports.SkillSummary, len(bundles))
	for i, bundle := range bundles {
		source := bundle.Source
		if source == "" {
			source = bundle.About.Source
		}
		skills[i] = ports.SkillSummary{
			Name: bundle.Name, Description: bundle.About.Description, Source: source, Version: bundle.About.Version,
			Schemas: orEmpty(bundle.Schemas), Hash: bundle.Hash, DistDir: bundle.DistDir, HasScreen: bundle.HasScreen,
			Paths: bundle.About.Paths, Calls: bundle.About.Calls, Broken: bundle.Broken,
		}
		if hasAvatar(bundle) {
			skills[i].AvatarURL = avatarURL(r, bundle.Name, workdir)
		}
	}
	return writeJSON(w, http.StatusOK, ports.SkillsResponse{Skills: skills})
}

func hasAvatar(bundle domain.SkillBundle) bool {
	return bundle.AvatarSVG != "" || bundle.AvatarPath != ""
}

func (s *Server) avatar(w http.ResponseWriter, r *http.Request) error {
	bundles, err := s.engine.ListSkills(r.Context(), r.URL.Query().Get("workdir"))
	if err != nil {
		return err
	}
	for _, bundle := range bundles {
		if bundle.Name != r.PathValue("skill") || !hasAvatar(bundle) {
			continue
		}
		svg := []byte(bundle.AvatarSVG)
		if len(svg) == 0 {
			if svg, err = os.ReadFile(bundle.AvatarPath); err != nil {
				break
			}
		}
		header := w.Header()
		header.Set("Content-Type", "image/svg+xml")
		header.Set("Cache-Control", "no-cache")
		header.Set("X-Content-Type-Options", "nosniff")
		// Opened as a page of its own, an avatar must not run what it carries.
		header.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox")
		_, _ = w.Write(svg)
		return nil
	}
	return domain.NewError(domain.E_NOT_FOUND, "the skill %q has no avatar", r.PathValue("skill"))
}

func (s *Server) workdirs(w http.ResponseWriter, r *http.Request) error {
	workdirs, worktrees, err := s.engine.Workdirs(r.Context())
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, ports.WorkdirsResponse{Workdirs: orEmpty(workdirs), Worktrees: orEmpty(worktrees)})
}

func (s *Server) auditEvents(w http.ResponseWriter, r *http.Request) error {
	query := r.URL.Query()
	limit, err := intParam(query, "limit")
	if err != nil {
		return err
	}
	before, err := intParam(query, "beforeId")
	if err != nil {
		return err
	}
	unnamed := query.Get("unnamedOnly")
	events, err := s.engine.QueryEvents(r.Context(), domain.EventFilter{
		SessionID: query.Get("sessionId"), Skill: query.Get("skill"), Workdir: query.Get("workdir"),
		Kind: domain.EventKind(query.Get("kind")), Actor: query.Get("actor"),
		UnnamedOnly: unnamed == "1" || unnamed == "true", BeforeID: int64(before), Limit: limit,
	})
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, ports.AuditEventsResponse{Events: orEmpty(events)})
}

func (s *Server) journals(w http.ResponseWriter, r *http.Request) error {
	query := r.URL.Query()
	limit, err := intParam(query, "limit")
	if err != nil {
		return err
	}
	entries, err := s.engine.QueryJournals(r.Context(), domain.JournalFilter{
		Skill: query.Get("skill"), Workdir: query.Get("workdir"), SessionID: query.Get("sessionId"), Limit: limit,
	})
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, ports.JournalsResponse{Entries: orEmpty(entries)})
}

func (s *Server) addJournal(w http.ResponseWriter, r *http.Request) error {
	var body ports.CreateJournalRequest
	if err := readJSON(w, r, &body, true); err != nil {
		return err
	}
	entry, err := s.engine.AddJournal(r.Context(), body.Target, body.Workdir, body.Text)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusCreated, entry)
}
