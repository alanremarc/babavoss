// Agent journal: resolves a babaId or skill target, stamps and anchors entries, marks stale ones, and decides friction invites.
package voss

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/git"
	"github.com/alanremarc/babavoss/backend/internal/adapters/skills"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
	"github.com/alanremarc/babavoss/backend/internal/salience"
)

type journalTarget struct {
	skill   string
	babaID  string
	homeDir string
	gen     int
}

// journalHome maps a directory to the home that owns its journal: the main checkout of its repository,
// so every worktree writes to and reads from one journal. A directory outside git is its own home.
func journalHome(dir string) string {
	if dir == "" {
		return ""
	}
	for at := dir; ; at = filepath.Dir(at) {
		if git := git.Inspect(at); git.IsGit {
			if git.RepoRoot != "" {
				return git.RepoRoot
			}
			return at
		}
		if at == filepath.Dir(at) {
			return dir
		}
	}
}

// resolveJournalTarget accepts an open babaId, a saved babaId, or a bare skill name. Unlike view and act, a bare
// skill is fine here: an entry mutates no baba, and a complaint may come before any baba exists. The skill may be promptware only, without a program.
func (d *Voss) resolveJournalTarget(ctx context.Context, target, homeDir string) (journalTarget, error) {
	target = strings.TrimSpace(target)
	if target == "" {
		return journalTarget{}, fmt.Errorf("missing babaId or skill")
	}
	resolvedDir := absCleanPath(strings.TrimSpace(homeDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultHomeDir
	}

	if slot := d.getSlot(target); slot != nil {
		gen := d.genOf(ctx, slot.babaID)
		return journalTarget{skill: slot.skill, babaID: slot.babaID, homeDir: slot.getHomeDir(), gen: gen}, nil
	}
	if saved, err := d.saves.Load(ctx, target); err == nil && saved != nil {
		dir := saved.HomeDir
		if dir == "" {
			dir = resolvedDir
		}
		return journalTarget{skill: saved.Skill, babaID: saved.BabaID, homeDir: dir, gen: saved.Gen}, nil
	}
	if skill, err := d.registry.Find(ctx, resolvedDir, target); err == nil && skill != nil {
		return journalTarget{skill: skill.Name, homeDir: resolvedDir}, nil
	}
	slug := salience.ToSlug(target)
	if _, ok := skills.ScanPromptware(resolvedDir, d.paths.GlobalSkillsDir, skills.ScopeAll)[slug]; ok {
		return journalTarget{skill: slug, homeDir: resolvedDir}, nil
	}
	return journalTarget{}, fmt.Errorf(`"%s" is not an open or saved babaId, nor a skill (see baba list --all, baba skills)`, target)
}

// WriteJournal appends one agent-authored entry, stamped with baba, gen, bundle hash, and the trouble it follows.
func (d *Voss) WriteJournal(ctx context.Context, req contracts.ApiJournalWriteRequest) (contracts.ApiJournalWriteResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	text, err := core.NormalizeJournalText(req.Text)
	if err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	target, err := d.resolveJournalTarget(ctx, req.Target, req.HomeDir)
	if err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}

	entry := contracts.JournalEntry{
		TS:      nowISO(),
		Skill:   target.skill,
		Text:    text,
		Actor:   contracts.AuditActorAgent,
		BabaID:  target.babaID,
		HomeDir: target.homeDir,
		Session: strings.TrimSpace(req.Session),
		Gen:     target.gen,
	}
	if skill, findErr := d.registry.Find(ctx, target.homeDir, target.skill); findErr == nil && skill != nil {
		entry.BundleSha256 = skill.BundleSha256
	}
	if target.babaID != "" {
		if code, _ := d.saves.Code(target.homeDir, target.babaID); code != nil {
			entry.BundleSha256 = code.BundleSha256 // the code the agent met, which may be older than its blueprint's
		}
		if events, readErr := d.audit.Read(ctx, target.babaID); readErr == nil {
			entry.After = core.FindJournalAnchor(events, time.Now())
		}
	}

	home := journalHome(target.homeDir)
	if err := d.journal.Append(ctx, home, entry); err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	return contracts.ApiJournalWriteResponse{OK: true, Entry: entry, File: d.journal.File(home)}, nil
}

// ReadJournal returns one home's journal, whichever of its worktrees asks, narrowed to a baba or skill when target is given.
func (d *Voss) ReadJournal(ctx context.Context, target, homeDir string) (contracts.ApiJournalResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	resolvedDir := absCleanPath(strings.TrimSpace(homeDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultHomeDir
	}
	skill, babaID := "", ""
	if strings.TrimSpace(target) != "" {
		t, err := d.resolveJournalTarget(ctx, target, resolvedDir)
		if err != nil {
			return contracts.ApiJournalResponse{}, err
		}
		skill, babaID, resolvedDir = t.skill, t.babaID, t.homeDir
	}
	entries, err := d.readJournalEntries(ctx, resolvedDir, skill, babaID)
	if err != nil {
		return contracts.ApiJournalResponse{}, err
	}
	return contracts.ApiJournalResponse{
		Target:  strings.TrimSpace(target),
		File:    d.journal.File(journalHome(resolvedDir)),
		Entries: entries,
	}, nil
}

// readJournalEntries reads the journal of homeDir's home (the person's own when empty), filters it, and marks
// entries as stale once the checkout they were written in has a newer build of their skill. Nobody resolves an entry: a rebuild ages it.
func (d *Voss) readJournalEntries(ctx context.Context, homeDir, skill, babaID string) ([]contracts.JournalEntry, error) {
	all, err := d.journal.Read(ctx, journalHome(homeDir))
	if err != nil {
		return nil, err
	}
	currentSha := map[string]string{}
	entries := make([]contracts.JournalEntry, 0, len(all))
	for _, entry := range all {
		if babaID != "" && entry.BabaID != babaID {
			continue
		}
		if skill != "" && entry.Skill != skill {
			continue
		}
		dir := entry.HomeDir
		if dir == "" {
			dir = homeDir
		}
		key := dir + "\x00" + entry.Skill
		sha, seen := currentSha[key]
		if !seen {
			if found, findErr := d.registry.Find(ctx, dir, entry.Skill); findErr == nil && found != nil {
				sha = found.BundleSha256
			}
			currentSha[key] = sha
		}
		entry.Stale = entry.BundleSha256 != "" && sha != "" && entry.BundleSha256 != sha
		entries = append(entries, entry)
	}
	return entries, nil
}

// observeAgentAct feeds an agent act outcome to the friction tracker and reports whether to invite a journal entry.
// The thresholds are the audit's own refusal-loop and conflict-churn settings; a paused audit invites nothing.
func (d *Voss) observeAgentAct(ctx context.Context, slot *babaRuntimeSlot, action string, status int) bool {
	refusalLoop, conflictChurn := 0, 0
	if cfg, err := d.GetLayeredAuditSettings(ctx, slot.getHomeDir()); err == nil && cfg.Effective.Enabled {
		refusalLoop = cfg.Effective.Thresholds.RefusalLoopCount
		conflictChurn = cfg.Effective.Thresholds.ConflictChurnCount
	}
	return d.friction.ObserveAct(slot.babaID, action, status, refusalLoop, conflictChurn)
}
