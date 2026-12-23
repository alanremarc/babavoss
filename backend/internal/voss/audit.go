// The audit log: what happened to babas and who did it, and what it says about trouble.
package voss

import (
	"cmp"
	"context"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// record writes down what somebody did to a baba, now unless the event names its time.
func (v *Voss) record(ctx context.Context, baba *liveBaba, event contracts.AuditEvent) {
	event.TS, event.BabaID, event.Skill = cmp.Or(event.TS, nowISO()), baba.id, baba.skill
	_ = v.appendAudit(ctx, event)
}

func (v *Voss) recordStatus(ctx context.Context, baba *liveBaba, from, to contracts.BabaStatus, reason contracts.BabaTransitionReason, actor contracts.AuditActor) {
	v.record(ctx, baba, contracts.AuditEvent{Actor: actor, Kind: contracts.AuditKindBaba, From: from, To: to, Reason: string(reason)})
}

// noteStatus records a change of a baba's status, if there was one, and tells Studio.
func (v *Voss) noteStatus(ctx context.Context, baba *liveBaba, effect *contracts.BabaTransitionEffect, actor contracts.AuditActor) {
	if effect != nil {
		v.recordStatus(ctx, baba, effect.From, effect.To, effect.Reason, actor)
		v.tellStatusChanged(baba.id)
	}
}

// appendAudit completes an event with the home, the code, and the scope of its baba, and appends it unless auditing is off.
func (v *Voss) appendAudit(ctx context.Context, event contracts.AuditEvent) error {
	if v.isStopped() {
		return nil
	}
	var known facts
	if baba := v.liveBaba(event.BabaID); baba != nil {
		known = baba.facts()
	}
	event.HomeDir = cmp.Or(event.HomeDir, known.homeDir)
	if settings, err := v.auditSettingsOf(ctx, event.HomeDir); err == nil && !settings.Effective.Enabled {
		return nil
	}

	event.Version = cmp.Or(event.Version, known.version())
	source := known.source
	if event.Scope == "" && source == "" && event.HomeDir != "" {
		if skill, err := v.skills.Find(ctx, event.HomeDir, event.Skill); err == nil && skill != nil {
			source = skill.Source
			event.Version = cmp.Or(event.Version, skill.Version)
		}
	}
	if event.Scope == "" && source != "" {
		event.Scope = string(contracts.ScopeHome)
		if source == contracts.SkillSourceGlobal {
			event.Scope = string(contracts.ScopePerson)
		}
	}
	if err := v.audit.Append(ctx, event); err != nil {
		return err
	}
	v.tell(contracts.StudioEventAuditEvent, event)
	return nil
}

// auditSettingsOf merges the person's, the home's, and the local audit settings.
func (v *Voss) auditSettingsOf(ctx context.Context, homeDir string) (contracts.LayeredAuditSettings, error) {
	person, err := v.auditSettings.LoadLayer(ctx, contracts.LayerPerson, "")
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}
	layers := contracts.AuditSettingsLayers{Person: person}
	if homeDir != "" {
		if home, err := v.auditSettings.LoadLayer(ctx, contracts.LayerHome, homeDir); err == nil {
			layers.Home = &home
		}
		if local, err := v.auditSettings.LoadLayer(ctx, contracts.LayerLocal, homeDir); err == nil {
			layers.Local = &local
		}
	}
	return core.MergeAuditSettingsLayers(layers, v.auditSettings.LayerFiles(homeDir)), nil
}

// changeAuditSettings changes or clears one layer of the audit settings.
func (v *Voss) changeAuditSettings(ctx context.Context, homeDir string, req contracts.ApiAuditSettingsPatchRequest) (contracts.LayeredAuditSettings, error) {
	layer, _, err := layerToChange(req.Layer, homeDir, "audit settings")
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}
	if req.Reset {
		_, err = v.auditSettings.ResetLayer(ctx, layer, homeDir)
	} else {
		_, err = v.auditSettings.PatchLayer(ctx, layer, req.AuditSettingsPatch, homeDir)
	}
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}
	changed, err := v.auditSettingsOf(ctx, homeDir)
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}
	// Studio reads the audit again when it hears of an event, so it hears of one that is not written down.
	v.tell(contracts.StudioEventAuditEvent, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: "studio",
		Skill:  "babavoss",
		Actor:  contracts.AuditActorPerson,
		Kind:   contracts.AuditKindBaba,
		From:   contracts.BabaAsleep,
		To:     contracts.BabaAsleep,
		Reason: "closed",
	})
	return changed, nil
}

// auditQuery narrows the audit to a baba, a skill, or a home. Without a scope, a home means the home's.
type auditQuery struct {
	babaID   string
	skill    string
	homeDir  string
	homeSlug string
	scope    contracts.SkillScope
}

// readAudit reads the audit events that are asked for, the journal beside them, and what they say about trouble.
func (v *Voss) readAudit(ctx context.Context, query auditQuery) (contracts.ApiAuditResponse, error) {
	all, err := v.audit.Read(ctx, query.babaID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}
	scope := query.scope
	switch scope {
	case contracts.ScopeAll, contracts.ScopeHome, contracts.ScopePerson:
	default:
		scope = contracts.ScopeAll
		if query.homeDir != "" {
			scope = contracts.ScopeHome
		}
	}
	homeDir := ""
	if scope == contracts.ScopeHome {
		homeDir = v.abs(query.homeDir)
	}

	events := make([]contracts.AuditEvent, 0, len(all))
	for _, event := range all {
		if (query.skill != "" && event.Skill != query.skill) ||
			(scope == contracts.ScopePerson && event.Scope != string(contracts.ScopePerson)) ||
			(homeDir != "" && v.abs(event.HomeDir) != homeDir) {
			continue
		}
		events = append(events, event)
	}
	settings, err := v.auditSettingsOf(ctx, homeDir)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}
	// The journal rides along with its skill's audit: telemetry says what went wrong, the journal says why.
	journal, err := v.journalEntries(ctx, homeDir, query.skill, query.babaID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}
	return contracts.ApiAuditResponse{
		BabaID:   query.babaID,
		Skill:    query.skill,
		Scope:    string(scope),
		HomeSlug: query.homeSlug,
		Events:   events,
		Journal:  journal,
		Report:   core.AnalyzeAuditEvents(events, core.DiagnoseOptions{Thresholds: thresholdsToPatch(settings.Effective.Thresholds)}),
		Settings: &settings,
	}, nil
}

func thresholdsToPatch(t contracts.DiagnosticThresholds) *contracts.DiagnosticThresholdsPatch {
	f := func(n int) *float64 {
		x := float64(n)
		return &x
	}
	return &contracts.DiagnosticThresholdsPatch{
		MaxViewBytes:        f(t.MaxViewBytes),
		RefusalLoopCount:    f(t.RefusalLoopCount),
		ConflictChurnCount:  f(t.ConflictChurnCount),
		SlowViewMs:          f(t.SlowViewMs),
		SlowActMs:           f(t.SlowActMs),
		SlowCallMs:          f(t.SlowCallMs),
		UndeclaredPathCount: f(t.UndeclaredPathCount),
	}
}
