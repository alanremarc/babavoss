// Tests for the diagnostics of an audit log.
package core

import (
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestAnalyzeAuditEventsAndFormat(t *testing.T) {
	events := []contracts.AuditEvent{
		{
			TS:        "2026-12-17T20:00:00Z",
			BabaID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindView,
			Route:     "/",
			Gen:       0,
			ViewBytes: 20000,
			DiffBytes: 20000,
			LatencyMs: 320,
		},
		{
			TS:        "2026-12-17T20:00:01Z",
			BabaID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Action:    "move",
			GenBefore: 0,
			GenAfter:  0,
			Status:    422,
			Quiet:     false,
			Reason:    "unknown card",
			LatencyMs: 12,
		},
		{
			TS:        "2026-12-17T20:00:02Z",
			BabaID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Action:    "move",
			GenBefore: 0,
			GenAfter:  0,
			Status:    422,
			Quiet:     false,
			Reason:    "unknown card",
			LatencyMs: 14,
		},
		{
			TS:        "2026-12-17T20:00:03Z",
			BabaID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Action:    "move",
			GenBefore: 0,
			GenAfter:  0,
			Status:    422,
			Quiet:     false,
			Reason:    "unknown card",
			LatencyMs: 10,
		},
		{
			TS:        "2026-12-17T20:00:04Z",
			BabaID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Action:    "add",
			GenBefore: 0,
			GenAfter:  1,
			Status:    409,
			Quiet:     false,
			LatencyMs: 5,
		},
		{
			TS:        "2026-12-17T20:00:05Z",
			BabaID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Action:    "add",
			GenBefore: 1,
			GenAfter:  2,
			Status:    409,
			Quiet:     false,
			LatencyMs: 5,
		},
		{
			TS:        "2026-12-17T20:00:06Z",
			BabaID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Action:    "add",
			GenBefore: 2,
			GenAfter:  3,
			Status:    409,
			Quiet:     false,
			LatencyMs: 5,
		},
		{
			TS:        "2026-12-17T20:00:07Z",
			BabaID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorSystem,
			Kind:      contracts.AuditKindCall,
			Call:      contracts.CallFsWrite,
			Target:    "/work/out.json",
			Outcome:   contracts.CallFailed,
			Code:      contracts.E_NOT_DECLARED,
			Reason:    "not declared",
			LatencyMs: 2,
		},
	}

	report := AnalyzeAuditEvents(events, DiagnoseOptions{})
	if report.TotalEvents != 8 {
		t.Fatalf("TotalEvents = %d, want 8", report.TotalEvents)
	}

	kinds := make(map[contracts.DiagnosticKind]bool)
	for _, f := range report.Findings {
		kinds[f.Kind] = true
	}

	for _, want := range []contracts.DiagnosticKind{
		contracts.DiagnosticViewBloat,
		contracts.DiagnosticRefusalLoop,
		contracts.DiagnosticConflictChurn,
		contracts.DiagnosticSlowPath,
		contracts.DiagnosticUndeclaredPath,
	} {
		if !kinds[want] {
			t.Fatalf("expected diagnostic finding kind %q in %+v", want, report.Findings)
		}
	}

	text := FormatDiagnosticReport(report)
	if !strings.Contains(text, "view_bloat") || !strings.Contains(text, "refusal_loop") {
		t.Fatalf("unexpected diagnostic report text:\n%s", text)
	}

	clean := AnalyzeAuditEvents(nil, DiagnoseOptions{})
	if len(clean.Findings) != 0 || clean.Findings == nil {
		t.Fatalf("expected empty non-nil findings slice")
	}
	if !strings.Contains(FormatDiagnosticReport(clean), "health: clean") {
		t.Fatalf("expected clean report message")
	}
}
