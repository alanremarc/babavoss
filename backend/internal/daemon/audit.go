// Audit log enrichment, layered audit settings, and self-diagnostics.
package daemon

import (
	"context"
	"fmt"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// ReadAuditOptions configures filtering for ReadAudit.
type ReadAuditOptions struct {
	BabaID   string
	Skill    string
	HomeDir  string
	HomeSlug string
	Scope    string
}

func bundleShaOf(skill *contracts.DiscoveredSkill) string {
	if skill == nil {
		return ""
	}
	return skill.BundleSha256
}

func (d *Daemon) appendAudit(ctx context.Context, event contracts.AuditEvent) error {
	if d.isStopped() {
		return nil
	}
	if ctx == nil {
		ctx = context.Background()
	}

	homeDir := event.HomeDir
	if homeDir == "" {
		if slot := d.getSlot(event.BabaID); slot != nil {
			homeDir = slot.getHomeDir()
		}
	}

	if auditCfg, err := d.GetLayeredAuditSettings(ctx, homeDir); err == nil {
		if !auditCfg.Effective.Enabled {
			return nil
		}
	}

	scope := event.Scope
	bundleSha := event.BundleSha256
	if scope == "" {
		if slot := d.getSlot(event.BabaID); slot != nil {
			switch slot.getSkillSource() {
			case contracts.SkillSourceGlobal:
				scope = "user"
			case contracts.SkillSourceHome:
				scope = "home"
			}
		}
		if scope == "" && homeDir != "" {
			if skill, err := d.registry.Find(ctx, homeDir, event.Skill); err == nil && skill != nil {
				if skill.Source == contracts.SkillSourceGlobal {
					scope = "user"
				} else {
					scope = "home"
				}
				if bundleSha == "" {
					bundleSha = skill.BundleSha256
				}
			}
		}
	}

	enriched := event
	enriched.HomeDir = homeDir
	enriched.Scope = scope
	enriched.BundleSha256 = bundleSha

	if err := d.audit.Append(ctx, enriched); err != nil {
		return err
	}
	d.emitStudioEvent(contracts.StudioEventAuditEvent, enriched)
	return nil
}

// GetLayeredAuditSettings merges user, home, and local audit settings layers.
func (d *Daemon) GetLayeredAuditSettings(ctx context.Context, homeDir string) (contracts.LayeredAuditSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	user, err := d.auditSettings.LoadLayer(ctx, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}
	inputs := core.AuditSettingsLayerInputs{User: &user}
	if homeDir != "" {
		if proj, pErr := d.auditSettings.LoadLayer(ctx, contracts.LayerHome, homeDir); pErr == nil {
			inputs.Home = &proj
		}
		if loc, lErr := d.auditSettings.LoadLayer(ctx, contracts.LayerLocal, homeDir); lErr == nil {
			inputs.Local = &loc
		}
	}
	return core.MergeAuditSettingsLayers(inputs, d.auditSettings.LayerFiles(homeDir)), nil
}

// UpdateAuditSettings updates or resets a config layer of audit settings.
func (d *Daemon) UpdateAuditSettings(ctx context.Context, req contracts.ApiAuditSettingsPatchRequest) (contracts.LayeredAuditSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	resolvedDir := d.resolveHomeDirFromParams(ctx, req.Home, req.HomeDir)
	layer := req.Layer
	if layer == "" {
		if resolvedDir != "" {
			layer = contracts.LayerLocal
		} else {
			layer = contracts.LayerUser
		}
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
		return contracts.LayeredAuditSettings{}, fmt.Errorf(`Home is required to update "%s" audit settings`, layer)
	}

	if req.Reset {
		if _, err := d.auditSettings.ResetLayer(ctx, layer, resolvedDir); err != nil {
			return contracts.LayeredAuditSettings{}, err
		}
	} else {
		if _, err := d.auditSettings.PatchLayer(ctx, layer, req.AuditSettingsPatch, resolvedDir); err != nil {
			return contracts.LayeredAuditSettings{}, err
		}
	}

	updated, err := d.GetLayeredAuditSettings(ctx, resolvedDir)
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}

	d.emitStudioEvent(contracts.StudioEventAuditEvent, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: "studio",
		Skill:  "babavoss",
		Actor:  contracts.AuditActorPerson,
		Kind:   contracts.AuditKindBaba,
		From:   contracts.BabaStateClosed,
		To:     contracts.BabaStateClosed,
		Reason: "closed",
	})
	return updated, nil
}

func thresholdsToPatch(t contracts.DiagnosticThresholds) *contracts.DiagnosticThresholdsPatch {
	f := func(v int) *float64 {
		x := float64(v)
		return &x
	}
	return &contracts.DiagnosticThresholdsPatch{
		MaxViewBytes:        f(t.MaxViewBytes),
		RefusalLoopCount:    f(t.RefusalLoopCount),
		ConflictChurnCount:  f(t.ConflictChurnCount),
		SlowViewMs:          f(t.SlowViewMs),
		SlowActMs:           f(t.SlowActMs),
		SlowSyscallMs:       f(t.SlowSyscallMs),
		CapabilityDenyCount: f(t.CapabilityDenyCount),
	}
}

// ReadAudit reads and filters audit events and computes the self-diagnostics report.
func (d *Daemon) ReadAudit(ctx context.Context, opts ReadAuditOptions) (contracts.ApiAuditResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	rawEvents, err := d.audit.Read(ctx, opts.BabaID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	scope := opts.Scope
	if scope == "" {
		if opts.HomeDir != "" {
			scope = "home"
		} else {
			scope = "all"
		}
	}
	targetHomeDir := ""
	if opts.HomeDir != "" {
		targetHomeDir = absCleanPath(opts.HomeDir)
	}

	events := make([]contracts.AuditEvent, 0, len(rawEvents))
	for _, ev := range rawEvents {
		if opts.Skill != "" && ev.Skill != opts.Skill {
			continue
		}
		if scope == "user" {
			if ev.Scope != "user" {
				continue
			}
		} else if scope == "home" && targetHomeDir != "" {
			if ev.HomeDir == "" || absCleanPath(ev.HomeDir) != targetHomeDir {
				continue
			}
		}
		events = append(events, ev)
	}

	auditHomeDir := ""
	if scope == "home" {
		auditHomeDir = targetHomeDir
	}
	auditSettings, err := d.GetLayeredAuditSettings(ctx, auditHomeDir)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	report := core.AnalyzeAuditEvents(events, core.DiagnoseOptions{
		Thresholds: thresholdsToPatch(auditSettings.Effective.Thresholds),
	})

	// The journal rides along with its skill's audit: telemetry says what went wrong, the journal says why.
	journal, err := d.readJournalEntries(ctx, auditHomeDir, opts.Skill, opts.BabaID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	return contracts.ApiAuditResponse{
		BabaID:   opts.BabaID,
		Skill:    opts.Skill,
		Scope:    scope,
		HomeSlug: opts.HomeSlug,
		Events:   events,
		Journal:  journal,
		Report:   report,
		Settings: &auditSettings,
	}, nil
}

// Diagnose runs self-diagnostics over audit events (globally or for a single babaId).
func (d *Daemon) Diagnose(ctx context.Context, babaID string) (contracts.ApiDiagnoseResponse, error) {
	res, err := d.ReadAudit(ctx, ReadAuditOptions{BabaID: babaID})
	if err != nil {
		return contracts.ApiDiagnoseResponse{}, err
	}
	return contracts.ApiDiagnoseResponse{
		BabaID: babaID,
		Report: res.Report,
	}, nil
}
