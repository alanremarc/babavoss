// Agent journal: resolves a pageId or skill target, stamps and anchors entries, marks stale ones, and decides friction invites.
package daemon

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

type journalTarget struct {
	skill      string
	pageID     string
	projectDir string
	gen        int
}

// resolveJournalTarget accepts an open pageId, a saved pageId, or a bare skill name. Unlike view and act, a bare
// skill is fine here: an entry mutates no page, and a complaint may come before any tab exists.
func (d *Daemon) resolveJournalTarget(ctx context.Context, target, projectDir string) (journalTarget, error) {
	target = strings.TrimSpace(target)
	if target == "" {
		return journalTarget{}, fmt.Errorf("missing pageId or skill")
	}
	resolvedDir := absCleanPath(strings.TrimSpace(projectDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultProjectDir
	}

	if slot := d.getSlot(target); slot != nil {
		gen := 0
		if snap, ok := d.pages.Get(slot.pageID); ok {
			gen = snap.Gen
		}
		return journalTarget{skill: slot.skill, pageID: slot.pageID, projectDir: slot.getProjectDir(), gen: gen}, nil
	}
	if saved, err := d.saves.Load(ctx, target); err == nil && saved != nil {
		dir := saved.ProjectDir
		if dir == "" {
			dir = resolvedDir
		}
		return journalTarget{skill: saved.Skill, pageID: saved.PageID, projectDir: dir, gen: saved.Gen}, nil
	}
	if skill, err := d.registry.Find(ctx, resolvedDir, target); err == nil && skill != nil {
		return journalTarget{skill: skill.Name, projectDir: resolvedDir}, nil
	}
	return journalTarget{}, fmt.Errorf(`"%s" is not an open or saved pageId, nor a skill (see baba pages --all, baba skills)`, target)
}

// WriteJournal appends one agent-authored entry, stamped with page, gen, bundle hash, and the trouble it follows.
func (d *Daemon) WriteJournal(ctx context.Context, req contracts.ApiJournalWriteRequest) (contracts.ApiJournalWriteResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	text, err := core.NormalizeJournalText(req.Text)
	if err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	target, err := d.resolveJournalTarget(ctx, req.Target, req.ProjectDir)
	if err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}

	entry := contracts.JournalEntry{
		TS:     nowISO(),
		Skill:  target.skill,
		Text:   text,
		Actor:  contracts.AuditActorAgent,
		PageID: target.pageID,
		Gen:    target.gen,
	}
	if skill, findErr := d.registry.Find(ctx, target.projectDir, target.skill); findErr == nil && skill != nil {
		entry.BundleSha256 = skill.BundleSha256
	}
	if target.pageID != "" {
		if events, readErr := d.audit.Read(ctx, target.pageID); readErr == nil {
			entry.After = core.FindJournalAnchor(events, time.Now())
		}
	}

	if err := d.journal.Append(ctx, target.projectDir, entry); err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	return contracts.ApiJournalWriteResponse{OK: true, Entry: entry, File: d.journal.File(target.projectDir)}, nil
}

// ReadJournal returns one workspace's journal, narrowed to a page or skill when target is given.
func (d *Daemon) ReadJournal(ctx context.Context, target, projectDir string) (contracts.ApiJournalResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	resolvedDir := absCleanPath(strings.TrimSpace(projectDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultProjectDir
	}
	skill, pageID := "", ""
	if strings.TrimSpace(target) != "" {
		t, err := d.resolveJournalTarget(ctx, target, resolvedDir)
		if err != nil {
			return contracts.ApiJournalResponse{}, err
		}
		skill, pageID, resolvedDir = t.skill, t.pageID, t.projectDir
	}
	entries, err := d.readJournalEntries(ctx, resolvedDir, skill, pageID)
	if err != nil {
		return contracts.ApiJournalResponse{}, err
	}
	return contracts.ApiJournalResponse{
		Target:  strings.TrimSpace(target),
		File:    d.journal.File(resolvedDir),
		Entries: entries,
	}, nil
}

// readJournalEntries reads projectDir's journal (the user-level one when empty), filters it, and marks entries
// written against an older build of their skill as stale. Nobody resolves an entry: a rebuild ages it.
func (d *Daemon) readJournalEntries(ctx context.Context, projectDir, skill, pageID string) ([]contracts.JournalEntry, error) {
	all, err := d.journal.Read(ctx, projectDir)
	if err != nil {
		return nil, err
	}
	currentSha := map[string]string{}
	entries := make([]contracts.JournalEntry, 0, len(all))
	for _, entry := range all {
		if pageID != "" && entry.PageID != pageID {
			continue
		}
		if skill != "" && entry.Skill != skill {
			continue
		}
		sha, seen := currentSha[entry.Skill]
		if !seen {
			if found, findErr := d.registry.Find(ctx, projectDir, entry.Skill); findErr == nil && found != nil {
				sha = found.BundleSha256
			}
			currentSha[entry.Skill] = sha
		}
		entry.Stale = entry.BundleSha256 != "" && sha != "" && entry.BundleSha256 != sha
		entries = append(entries, entry)
	}
	return entries, nil
}

// observeAgentAct feeds an agent act outcome to the friction tracker and reports whether to invite a journal entry.
// The thresholds are the audit's own refusal-loop and conflict-churn settings; a paused audit invites nothing.
func (d *Daemon) observeAgentAct(ctx context.Context, slot *pageRuntimeSlot, handle string, status int) bool {
	refusalLoop, conflictChurn := 0, 0
	if cfg, err := d.GetLayeredAuditSettings(ctx, slot.getProjectDir()); err == nil && cfg.Effective.Enabled {
		refusalLoop = cfg.Effective.Thresholds.RefusalLoopCount
		conflictChurn = cfg.Effective.Thresholds.ConflictChurnCount
	}
	return d.friction.ObserveAct(slot.pageID, handle, status, refusalLoop, conflictChurn)
}
