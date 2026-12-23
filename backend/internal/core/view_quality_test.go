// Tests for the measures of a view and the findings they lead to.
package core

import (
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestInspectViewMetricsAndViewQualityDiagnostics(t *testing.T) {
	metrics := InspectViewMetrics(contracts.BabaView{
		Route: "/",
		Title: "Heavy",
		Facts: map[string]any{
			"blob": strings.Repeat("x", 1200),
			"deep": map[string]any{"a": map[string]any{"b": map[string]any{"c": map[string]any{"d": 1}}}},
		},
		Actions: []contracts.ActionDescriptor{
			{Name: "good", Description: "Well described"},
			{Name: "mystery", Description: "   "},
		},
	})
	if metrics.MaxFactBytes <= maxSingleFactBytes {
		t.Fatalf("expected MaxFactBytes > %d, got %d", maxSingleFactBytes, metrics.MaxFactBytes)
	}
	if metrics.MaxFactDepth != 4 {
		t.Fatalf("expected MaxFactDepth=4, got %d", metrics.MaxFactDepth)
	}
	if len(metrics.FactsHash) != 12 {
		t.Fatalf("expected 12-char FactsHash, got %q", metrics.FactsHash)
	}
	if metrics.UndocumentedActions != 1 {
		t.Fatalf("expected UndocumentedActions=1, got %d", metrics.UndocumentedActions)
	}

	yes := true
	no := false
	events := []contracts.AuditEvent{
		// Unstructured fact + undocumented action + identical factsHash across / and /1 (unscoped_route) + read storm
		{
			TS: "2026-12-19T10:00:00Z", BabaID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/", Gen: 0, ViewBytes: 2200, DiffBytes: 2200,
			MaxFactBytes: 1500, MaxFactDepth: 4, FactsHash: "aabbccddeeff", UndocumentedActions: 1, FullRead: true,
		},
		{
			TS: "2026-12-19T10:00:01Z", BabaID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/1", Gen: 0, ViewBytes: 2200, DiffBytes: 2200,
			FactsHash: "aabbccddeeff",
		},
		{
			TS: "2026-12-19T10:00:02Z", BabaID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/", Gen: 0, ViewBytes: 2200, DiffBytes: 2200, FullRead: true,
		},
		{
			TS: "2026-12-19T10:00:03Z", BabaID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/", Gen: 1, ViewBytes: 2200, DiffBytes: 2200, FullRead: true,
		},
		// Dedicated /ui route must NOT trigger unstructured_fact
		{
			TS: "2026-12-19T10:00:03Z", BabaID: "t-1", Skill: "cleanui", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindView, Route: "/ui", Gen: 0, ViewBytes: 4000, DiffBytes: 4000,
			MaxFactBytes: 3000, MaxFactDepth: 5,
		},
		// Offered action refused with no params schema + vague reason
		{
			TS: "2026-12-19T10:00:04Z", BabaID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindAct, Action: "publish", GenBefore: 1, GenAfter: 1, Status: 422,
			Offered: &yes, ActionHasParams: &no, Reason: "bad",
		},
		// Non-quiet empty-diff gen churn (x2) + empty summary (x2) + diff amplification
		{
			TS: "2026-12-19T10:00:05Z", BabaID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindAct, Action: "select", GenBefore: 1, GenAfter: 2, Status: 200,
			Quiet: false, EmptySummary: true, EmptyDiff: true,
		},
		{
			TS: "2026-12-19T10:00:06Z", BabaID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindAct, Action: "select", GenBefore: 2, GenAfter: 3, Status: 200,
			Quiet: false, EmptySummary: true, EmptyDiff: true,
		},
		{
			TS: "2026-12-19T10:00:07Z", BabaID: "t-1", Skill: "sloppy", Actor: contracts.AuditActorAgent,
			Kind: contracts.AuditKindAct, Action: "edit", GenBefore: 3, GenAfter: 4, Status: 200,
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
		contracts.DiagnosticOfferedActionRefused,
		contracts.DiagnosticUndocumentedAction,
		contracts.DiagnosticVagueAnswer,
		contracts.DiagnosticNoisyGenChurn,
		contracts.DiagnosticReadStorm,
	} {
		if !kinds[want] {
			t.Fatalf("expected view-quality diagnostic %q in %+v", want, report.Findings)
		}
	}
}
