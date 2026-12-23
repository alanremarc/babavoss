// The API routes about the voss itself: its settings, its audit and journal, how it is, and how it runs.
package voss

import (
	"context"
	"net/http"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ping tells a page and another voss that this one is here.
func (v *Voss) ping() map[string]any {
	return map[string]any{
		"ok":        true,
		"bootId":    v.bootID,
		"version":   vossVersion,
		"startedAt": v.ownClaim().StartedAt, // tells another voss whether a claim is still ours
	}
}

func (v *Voss) apiSettings(r *http.Request) (any, error) {
	return v.layeredSettings(r.Context(), v.homeFromQuery(r))
}

func (v *Voss) apiChangeSettings(r *http.Request) (any, error) {
	body, homeDir, err := decode[settingsChange](v, r)
	if err != nil {
		return nil, err
	}
	return v.changeSettings(r.Context(), homeDir, body)
}

func (v *Voss) apiPreviewSettings(r *http.Request) (any, error) {
	patch, homeDir, err := decode[contracts.StudioSettingsPatch](v, r)
	if err != nil {
		return nil, err
	}
	return v.previewSettings(r.Context(), homeDir, patch)
}

func (v *Voss) apiAudit(r *http.Request) (any, error) {
	query := r.URL.Query()
	return v.readAudit(r.Context(), auditQuery{
		babaID:   query.Get("babaId"),
		skill:    query.Get("skill"),
		homeSlug: query.Get("home"),
		homeDir:  v.homeFromQuery(r),
		scope:    contracts.SkillScope(query.Get("scope")),
	})
}

func (v *Voss) apiChangeAuditSettings(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiAuditSettingsPatchRequest](v, r)
	if err != nil {
		return nil, err
	}
	return v.changeAuditSettings(r.Context(), homeDir, body)
}

func (v *Voss) apiDiagnose(r *http.Request) (any, error) {
	babaID := r.URL.Query().Get("babaId")
	audit, err := v.readAudit(r.Context(), auditQuery{babaID: babaID})
	return contracts.ApiDiagnoseResponse{BabaID: babaID, Report: audit.Report}, err
}

func (v *Voss) apiReadJournal(r *http.Request) (any, error) {
	res, err := v.readJournal(r.Context(), r.URL.Query().Get("target"), v.homeFromQuery(r))
	if err != nil {
		return nil, invalid(err)
	}
	return res, nil
}

func (v *Voss) apiWriteJournal(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiJournalWriteRequest](v, r)
	if err != nil {
		return nil, err
	}
	body.HomeDir = homeDir
	res, err := v.writeJournal(r.Context(), body)
	if err != nil {
		return nil, invalid(err)
	}
	return res, nil
}

func (v *Voss) apiStatus(r *http.Request) (any, error) {
	return v.statusNow(r.Context())
}

func (v *Voss) apiRestart(*http.Request) (any, error) {
	message := "Restarting the temporary voss…"
	if v.mode == contracts.VossRunModeService {
		message = "Restarting the voss service…"
	}
	// The answer is on its way before the voss ends.
	time.AfterFunc(40*time.Millisecond, v.restart)
	return contracts.ApiRestartResponse{OK: true, Mode: v.mode, Message: message}, nil
}

func (v *Voss) apiShutdown(*http.Request) (any, error) {
	time.AfterFunc(15*time.Millisecond, func() { _ = v.Stop(context.Background()) })
	return map[string]any{"ok": true}, nil
}

func (v *Voss) apiInstallService(r *http.Request) (any, error) {
	if err := needsPerson(r, "Installing the voss as a service requires explicit user confirmation"); err != nil {
		return nil, err
	}
	return v.installService(r.Context())
}

func (v *Voss) apiRemoveService(r *http.Request) (any, error) {
	if err := needsPerson(r, "Removing the voss service requires explicit user confirmation"); err != nil {
		return nil, err
	}
	return v.removeService(r.Context())
}
