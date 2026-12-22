// Tests for pure journal logic: normalization, anchoring, friction streaks, and formatting.
package core

import (
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestNormalizeJournalText(t *testing.T) {
	got, err := NormalizeJournalText("  refused me\n\n three   times \t")
	if err != nil || got != "refused me three times" {
		t.Fatalf("got %q, %v", got, err)
	}
	if _, err := NormalizeJournalText(" \n\t "); err == nil {
		t.Fatal("expected an error for an empty entry")
	}
	long, err := NormalizeJournalText(strings.Repeat("é", contracts.MaxJournalTextRunes+50))
	if err != nil {
		t.Fatal(err)
	}
	if n := len([]rune(long)); n != contracts.MaxJournalTextRunes || !strings.HasSuffix(long, "…") {
		t.Fatalf("expected a %d-rune entry ending in an ellipsis, got %d runes", contracts.MaxJournalTextRunes, n)
	}
}

func TestFindJournalAnchor(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 30, 0, 0, time.UTC)
	at := func(minutesAgo int) string {
		return now.Add(-time.Duration(minutesAgo) * time.Minute).Format("2006-01-02T15:04:05.000Z")
	}
	events := []contracts.AuditEvent{
		{TS: at(40), Kind: contracts.AuditKindAct, Action: "too_old", Status: 422},
		{TS: at(9), Kind: contracts.AuditKindSyscall, Capability: "host.exec", Outcome: contracts.CallFailed, Reason: "not declared"},
		{TS: at(5), Kind: contracts.AuditKindAct, Action: "record_finding", Status: 422, Reason: "no open review"},
		{TS: at(2), Kind: contracts.AuditKindAct, Action: "sign", Status: 200},
		{TS: at(1), Kind: contracts.AuditKindView, Route: "/"},
	}

	a := FindJournalAnchor(events, now)
	if a == nil || a.Target != "record_finding" || a.Outcome != "422" || a.Reason != "no open review" {
		t.Fatalf("expected the latest refusal, got %+v", a)
	}
	if got := FormatJournalAnchor(*a); got != "act record_finding 422" {
		t.Fatalf("got %q", got)
	}

	deny := FindJournalAnchor(events[:2], now)
	if deny == nil || FormatJournalAnchor(*deny) != "syscall exec failed" {
		t.Fatalf("expected the denial, got %+v", deny)
	}
	if got := FindJournalAnchor(events[:1], now); got != nil {
		t.Fatalf("trouble outside the window must not anchor, got %+v", got)
	}
	if got := FindJournalAnchor(events[3:], now); got != nil {
		t.Fatalf("clean activity must not anchor, got %+v", got)
	}
}

func TestFrictionStreaksInviteOncePerStreak(t *testing.T) {
	f := NewFrictionStreaks()
	observe := func(action string, status int) bool { return f.ObserveAct("p1", action, status, 3, 2) }

	if observe("a", 422) || observe("a", 422) {
		t.Fatal("invited before the refusal threshold")
	}
	if !observe("a", 422) {
		t.Fatal("expected an invite on the third refusal")
	}
	if observe("a", 422) {
		t.Fatal("must not nag past the threshold")
	}
	if observe("b", 422) {
		t.Fatal("another action starts its own streak")
	}

	if observe("a", 200) {
		t.Fatal("success never invites")
	}
	if observe("a", 422) || observe("a", 422) || !observe("a", 422) {
		t.Fatal("a success must reset the streak so the next one invites again")
	}

	if observe("a", 409) || !observe("b", 409) {
		t.Fatal("conflicts count per baba across actions and invite at the churn threshold")
	}
	if f.ObserveAct("p2", "a", 409, 3, 2) {
		t.Fatal("babas keep separate streaks")
	}
	if f.ObserveAct("p3", "a", 422, 0, 0) {
		t.Fatal("a zero threshold disables invites")
	}
}

func TestFormatJournal(t *testing.T) {
	if got := FormatJournal(nil); got != "journal is empty" {
		t.Fatalf("got %q", got)
	}
	out := FormatJournal([]contracts.JournalEntry{
		{TS: "not-a-time", Skill: "review", Text: "promptware never mentions --id"},
		{
			TS: "not-a-time", Skill: "review", BabaID: "review-1", Gen: 4, Text: "refused thrice", Stale: true,
			After: &contracts.JournalAnchor{Kind: contracts.AuditKindAct, Target: "record_finding", Outcome: "422"},
		},
	})
	want := "not-a-time  review\n" +
		"  promptware never mentions --id\n" +
		"not-a-time  review (review-1, gen 4)  after act record_finding 422  [before the last rebuild]\n" +
		"  refused thrice"
	if out != want {
		t.Fatalf("got:\n%s\nwant:\n%s", out, want)
	}
}
