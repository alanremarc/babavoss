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
	event.TS, event.BabaID, event.Tool = cmp.Or(event.TS, nowISO()), baba.id, baba.tool()
	_ = v.appendAudit(ctx, event)
}

func (v *Voss) recordStatus(ctx context.Context, baba *liveBaba, from, to contracts.BabaStatus, reason contracts.BabaTransitionReason, actor contracts.AuditActor) {
	v.record(ctx, baba, contracts.AuditEvent{Actor: actor, Kind: contracts.AuditKindBaba, From: from, To: to, Reason: string(reason)})
}

// noteStatus records a change of a baba's status, if there was one, and tells Studio.
func (v *Voss) noteStatus(ctx context.Context, baba *liveBaba, effect *contracts.BabaTransitionEffect, actor contracts.AuditActor) {
	if effect != nil {
		v.recordStatus(ctx, baba, effect.From, effect.To, effect.Reason, actor)
		v.tellBabaChanged(baba.id)
	}
}

// appendAudit completes an event with the folder and the code of its baba, and appends it unless auditing is off.
func (v *Voss) appendAudit(ctx context.Context, event contracts.AuditEvent) error {
	if v.isStopped() {
		return nil
	}
	var known facts
	if baba := v.liveBaba(event.BabaID); baba != nil {
		known = baba.facts()
	}
	event.Folder = cmp.Or(event.Folder, known.folder)
	if settings, err := v.auditSettingsSnapshot(ctx); err == nil && !settings.Effective.Enabled {
		return nil
	}

	event.Version = cmp.Or(event.Version, known.version())
	if event.Version == "" && event.Folder != "" {
		if tool, err := v.tools.Find(ctx, event.Folder, event.Tool); err == nil && tool != nil {
			event.Version = tool.Version
		}
	}
	if err := v.audit.Append(ctx, event); err != nil {
		return err
	}
	v.tell(contracts.StudioEventAuditEvent, event)
	return nil
}

// auditSettingsSnapshot returns the audit settings, and which of them the person set.
func (v *Voss) auditSettingsSnapshot(ctx context.Context) (contracts.AuditSettingsSnapshot, error) {
	set, err := v.auditSettings.Load(ctx)
	return contracts.AuditSettingsSnapshot{
		Effective: core.EffectiveAuditSettings(set),
		Set:       set,
		File:      v.auditSettings.File(),
	}, err
}

// changeAuditSettings changes or clears what the person set for the audit.
func (v *Voss) changeAuditSettings(ctx context.Context, req contracts.ApiAuditSettingsPatchRequest) (contracts.AuditSettingsSnapshot, error) {
	var err error
	if req.Reset {
		err = v.auditSettings.Reset(ctx)
	} else {
		err = v.auditSettings.Patch(ctx, req.AuditSettingsPatch)
	}
	if err != nil {
		return contracts.AuditSettingsSnapshot{}, err
	}
	changed, err := v.auditSettingsSnapshot(ctx)
	if err != nil {
		return contracts.AuditSettingsSnapshot{}, err
	}
	// Studio reads the audit again when it hears of an event, so it hears of one that is not written down.
	v.tell(contracts.StudioEventAuditEvent, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: "studio",
		Tool:   "babavoss",
		Actor:  contracts.AuditActorPerson,
		Kind:   contracts.AuditKindBaba,
		From:   contracts.BabaAsleep,
		To:     contracts.BabaAsleep,
		Reason: "closed",
	})
	return changed, nil
}

// auditQuery narrows the audit to a baba, a tool, or a folder.
type auditQuery struct {
	babaID string
	tool   string
	folder string
}

// readAudit reads the audit events that are asked for, the journal beside them, and what they say about trouble.
func (v *Voss) readAudit(ctx context.Context, query auditQuery) (contracts.ApiAuditResponse, error) {
	all, err := v.audit.Read(ctx, query.babaID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}
	events := make([]contracts.AuditEvent, 0, len(all))
	for _, event := range all {
		if (query.tool == "" || event.Tool == query.tool) && (query.folder == "" || v.abs(event.Folder) == query.folder) {
			events = append(events, event)
		}
	}
	settings, err := v.auditSettingsSnapshot(ctx)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}
	// The journal rides along with its tool's audit: telemetry says what went wrong, the journal says why.
	journal, err := v.journalEntries(ctx, query.folder, query.tool, query.babaID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}
	return contracts.ApiAuditResponse{
		BabaID:   query.babaID,
		Tool:     query.tool,
		Folder:   query.folder,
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
