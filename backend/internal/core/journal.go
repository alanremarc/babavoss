// Pure agent-journal logic: text normalization, anchoring an entry to recent trouble, friction streaks, and CLI formatting.
package core

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// JournalAnchorWindow is how far back an entry may reach for the trouble it is about.
const JournalAnchorWindow = 15 * time.Minute

// NormalizeJournalText folds an entry to one line and caps its length.
func NormalizeJournalText(raw string) (string, error) {
	text := strings.Join(strings.Fields(raw), " ")
	if text == "" {
		return "", errors.New("journal entry is empty: say what you expected and what happened")
	}
	runes := []rune(text)
	if len(runes) > contracts.MaxJournalTextRunes {
		text = string(runes[:contracts.MaxJournalTextRunes-1]) + "…"
	}
	return text, nil
}

// FindJournalAnchor returns the most recent refusal, conflict, or host call that did not go through inside the anchor window before now.
// Events must be in log order (oldest first), as the AuditLog returns them for one task.
func FindJournalAnchor(events []contracts.AuditEvent, now time.Time) *contracts.JournalAnchor {
	for i := len(events) - 1; i >= 0; i-- {
		ev := events[i]
		ts, err := time.Parse(time.RFC3339Nano, ev.TS)
		if err != nil {
			continue
		}
		if now.Sub(ts) > JournalAnchorWindow {
			return nil
		}
		switch {
		case ev.Kind == contracts.AuditKindAct && (ev.Status == 422 || ev.Status == 409):
			return &contracts.JournalAnchor{
				TS: ev.TS, Kind: ev.Kind, Target: ev.Handle, Outcome: strconv.Itoa(ev.Status), Reason: ev.Reason,
			}
		case ev.Kind == contracts.AuditKindSyscall && ev.Outcome != contracts.CallOK:
			target := ev.Label
			if target == "" {
				target = string(ev.Capability)
			}
			return &contracts.JournalAnchor{
				TS: ev.TS, Kind: ev.Kind, Target: target, Outcome: string(ev.Outcome), Reason: ev.Reason,
			}
		}
	}
	return nil
}

// FrictionStreaks counts consecutive agent refusals per (task, handle) and conflicts per task.
// It answers one question: did this outcome just complete a streak worth asking the agent about?
type FrictionStreaks struct {
	mu        sync.Mutex
	refusals  map[string]int
	conflicts map[string]int
}

// NewFrictionStreaks creates an empty streak tracker.
func NewFrictionStreaks() *FrictionStreaks {
	return &FrictionStreaks{refusals: map[string]int{}, conflicts: map[string]int{}}
}

// ObserveAct records one agent act outcome. It returns true exactly once per streak, on the outcome that
// reaches the threshold, so an agent that keeps failing is asked once rather than nagged.
func (f *FrictionStreaks) ObserveAct(taskID, handle string, status, refusalLoop, conflictChurn int) bool {
	f.mu.Lock()
	defer f.mu.Unlock()

	handleKey := taskID + "\x00" + handle
	switch status {
	case 422:
		f.refusals[handleKey]++
		return refusalLoop > 0 && f.refusals[handleKey] == refusalLoop
	case 409:
		f.conflicts[taskID]++
		return conflictChurn > 0 && f.conflicts[taskID] == conflictChurn
	default:
		delete(f.refusals, handleKey)
		delete(f.conflicts, taskID)
		return false
	}
}

// FormatJournalAnchor renders an anchor as "act record_finding 422".
func FormatJournalAnchor(a contracts.JournalAnchor) string {
	return fmt.Sprintf("%s %s %s", a.Kind, strings.TrimPrefix(a.Target, "host."), a.Outcome)
}

// FormatJournal renders entries oldest-first as two lines each: where and when, then the testimony.
func FormatJournal(entries []contracts.JournalEntry) string {
	if len(entries) == 0 {
		return "journal is empty"
	}
	lines := make([]string, 0, len(entries)*2)
	for _, e := range entries {
		when := e.TS
		if ts, err := time.Parse(time.RFC3339Nano, e.TS); err == nil {
			when = ts.Local().Format("2006-01-02 15:04")
		}
		where := e.Skill
		if e.TaskID != "" {
			where = fmt.Sprintf("%s (%s, gen %d)", e.Skill, e.TaskID, e.Gen)
		}
		head := when + "  " + where
		if e.After != nil {
			head += "  after " + FormatJournalAnchor(*e.After)
		}
		if e.Stale {
			head += "  [before the last rebuild]"
		}
		if e.Session != "" {
			head += "  session " + e.Session
		}
		lines = append(lines, head, "  "+e.Text)
	}
	return strings.Join(lines, "\n")
}
