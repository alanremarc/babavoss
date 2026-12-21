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
			TaskID:    "p-1",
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
			TaskID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Handle:    "move",
			GenBefore: 0,
			GenAfter:  0,
			Status:    422,
			Quiet:     false,
			Reason:    "unknown card",
			LatencyMs: 12,
		},
		{
			TS:        "2026-12-17T20:00:02Z",
			TaskID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Handle:    "move",
			GenBefore: 0,
			GenAfter:  0,
			Status:    422,
			Quiet:     false,
			Reason:    "unknown card",
			LatencyMs: 14,
		},
		{
			TS:        "2026-12-17T20:00:03Z",
			TaskID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Handle:    "move",
			GenBefore: 0,
			GenAfter:  0,
			Status:    422,
			Quiet:     false,
			Reason:    "unknown card",
			LatencyMs: 10,
		},
		{
			TS:        "2026-12-17T20:00:04Z",
			TaskID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Handle:    "add",
			GenBefore: 0,
			GenAfter:  1,
			Status:    409,
			Quiet:     false,
			LatencyMs: 5,
		},
		{
			TS:        "2026-12-17T20:00:05Z",
			TaskID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Handle:    "add",
			GenBefore: 1,
			GenAfter:  2,
			Status:    409,
			Quiet:     false,
			LatencyMs: 5,
		},
		{
			TS:        "2026-12-17T20:00:06Z",
			TaskID:    "p-1",
			Skill:     "board",
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Handle:    "add",
			GenBefore: 2,
			GenAfter:  3,
			Status:    409,
			Quiet:     false,
			LatencyMs: 5,
		},
		{
			TS:         "2026-12-17T20:00:07Z",
			TaskID:     "p-1",
			Skill:      "board",
			Actor:      contracts.AuditActorSystem,
			Kind:       contracts.AuditKindSyscall,
			Capability: contracts.CapFsWrite,
			Target:     "/work/out.json",
			Decision:   "deny",
			Reason:     "not granted",
			LatencyMs:  2,
		},
	}

	permissions := &contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants: map[string]contracts.PermissionGrant{
			"board": {
				BundleSha256: "abc",
				GrantedAt:    "2026-12-17T19:00:00Z",
				Capabilities: contracts.CapabilityDeclarations{
					FsRead: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/**"}},
				},
			},
		},
	}

	report := AnalyzeAuditEvents(events, DiagnoseOptions{Permissions: permissions})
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
		contracts.DiagnosticCapabilityDenied,
		contracts.DiagnosticUnusedCapability,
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

func TestInspectViewMetricsAndSurfaceQualityDiagnostics(t *testing.T) {
	metrics := InspectViewMetrics(contracts.ViewSnapshot{
		Route: "/",
		Title: "Heavy",
		Facts: map[string]any{
			"blob": strings.Repeat("x", 1200),
			"deep": map[string]any{"a": map[string]any{"b": map[string]any{"c": map[string]any{"d": 1}}}},
		},
		Handles: []contracts.HandleDescriptor{
			{Name: "good", Description: "Well described"},
			{Name: "mystery", Description: "   "},
		},
	})
	if metrics.MaxFactBytes <= MaxSingleFactBytes {
		t.Fatalf("expected MaxFactBytes > %d, got %d", MaxSingleFactBytes, metrics.MaxFactBytes)
	}
	if metrics.MaxFactDepth != 4 {
		t.Fatalf("expected MaxFactDepth=4, got %d", metrics.MaxFactDepth)
	}
	if len(metrics.FactsHash) != 12 {
		t.Fatalf("expected 12-char FactsHash, got %q", metrics.FactsHash)
	}
	if metrics.UndocumentedHandles != 1 {
		t.Fatalf("expected UndocumentedHandles=1, got %d", metrics.UndocumentedHandles)
	}

	yes := true
	no := false
	events := []contracts.AuditEvent{
		// Unstructured fact + undocumented handle + identical factsHash across / and /1 (unscoped_route) + read storm
		{
			TS: "2026-12-19T10:00:00Z", TaskID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/", Gen: 0, ViewBytes: 2200, DiffBytes: 2200,
			MaxFactBytes: 1500, MaxFactDepth: 4, FactsHash: "aabbccddeeff", UndocumentedHandles: 1, FullRead: true,
		},
		{
			TS: "2026-12-19T10:00:01Z", TaskID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/1", Gen: 0, ViewBytes: 2200, DiffBytes: 2200,
			FactsHash: "aabbccddeeff",
		},
		{
			TS: "2026-12-19T10:00:02Z", TaskID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/", Gen: 0, ViewBytes: 2200, DiffBytes: 2200, FullRead: true,
		},
		{
			TS: "2026-12-19T10:00:03Z", TaskID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/", Gen: 1, ViewBytes: 2200, DiffBytes: 2200, FullRead: true,
		},
		// Dedicated /ui route must NOT trigger unstructured_fact
		{
			TS: "2026-12-19T10:00:03Z", TaskID: "t-1", Skill: "cleanui", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/ui", Gen: 0, ViewBytes: 4000, DiffBytes: 4000,
			MaxFactBytes: 3000, MaxFactDepth: 5,
		},
		// Offered handle refused with no params schema + vague reason
		{
			TS: "2026-12-19T10:00:04Z", TaskID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindAct, Handle: "publish", GenBefore: 1, GenAfter: 1, Status: 422,
			Offered: &yes, HandleHasParams: &no, Reason: "bad",
		},
		// Non-quiet empty-diff gen churn (x2) + empty summary (x2) + diff amplification
		{
			TS: "2026-12-19T10:00:05Z", TaskID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindAct, Handle: "select", GenBefore: 1, GenAfter: 2, Status: 200,
			Quiet: false, EmptySummary: true, EmptyDiff: true,
		},
		{
			TS: "2026-12-19T10:00:06Z", TaskID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindAct, Handle: "select", GenBefore: 2, GenAfter: 3, Status: 200,
			Quiet: false, EmptySummary: true, EmptyDiff: true,
		},
		{
			TS: "2026-12-19T10:00:07Z", TaskID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindAct, Handle: "edit", GenBefore: 3, GenAfter: 4, Status: 200,
			ViewBytes: 3000, DiffBytes: 2600,
		},
	}

	report := AnalyzeAuditEvents(events, DiagnoseOptions{})
	kinds := make(map[contracts.DiagnosticKind]bool)
	for _, f := range report.Findings {
		if f.Skill == "cleanui" {
			t.Fatalf("unexpected finding on /ui route: %+v", f)
		}
		kinds[f.Kind] = true
	}

	for _, want := range []contracts.DiagnosticKind{
		contracts.DiagnosticUnstructuredFact,
		contracts.DiagnosticUnscopedRoute,
		contracts.DiagnosticDiffAmplification,
		contracts.DiagnosticOfferedHandleRefused,
		contracts.DiagnosticUndocumentedHandle,
		contracts.DiagnosticVagueAnswer,
		contracts.DiagnosticNoisyGenChurn,
		contracts.DiagnosticReadStorm,
	} {
		if !kinds[want] {
			t.Fatalf("expected surface-quality diagnostic %q in %+v", want, report.Findings)
		}
	}
}
