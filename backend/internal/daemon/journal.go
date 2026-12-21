// Agent journal: resolves a taskId or skill target, stamps and anchors entries, marks stale ones, and decides friction invites.
package daemon

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/fspicker"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
	"github.com/alanremarc/babavoss/backend/internal/salience"
)

type journalTarget struct {
	skill      string
	taskID     string
	projectDir string
	gen        int
}

// journalProject maps a directory to the project that owns its journal: the main checkout of its repository,
// so every worktree writes to and reads from one journal. A directory outside git is its own project.
func journalProject(dir string) string {
	if dir == "" {
		return ""
	}
	for at := dir; ; at = filepath.Dir(at) {
		if git := fspicker.InspectGit(at); git.IsGit {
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

// resolveJournalTarget accepts an open taskId, a saved taskId, or a bare skill name. Unlike view and act, a bare
// skill is fine here: an entry mutates no task, and a complaint may come before any tab exists. The skill may be promptware only, without a surface.
func (d *Daemon) resolveJournalTarget(ctx context.Context, target, projectDir string) (journalTarget, error) {
	target = strings.TrimSpace(target)
	if target == "" {
		return journalTarget{}, fmt.Errorf("missing taskId or skill")
	}
	resolvedDir := absCleanPath(strings.TrimSpace(projectDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultProjectDir
	}

	if slot := d.getSlot(target); slot != nil {
		gen := 0
		if snap, ok := d.tasks.Get(slot.taskID); ok {
			gen = snap.Gen
		}
		return journalTarget{skill: slot.skill, taskID: slot.taskID, projectDir: slot.getProjectDir(), gen: gen}, nil
	}
	if saved, err := d.saves.Load(ctx, target); err == nil && saved != nil {
		dir := saved.ProjectDir
		if dir == "" {
			dir = resolvedDir
		}
		return journalTarget{skill: saved.Skill, taskID: saved.TaskID, projectDir: dir, gen: saved.Gen}, nil
	}
	if skill, err := d.registry.Find(ctx, resolvedDir, target); err == nil && skill != nil {
		return journalTarget{skill: skill.Name, projectDir: resolvedDir}, nil
	}
	slug := salience.ToSlug(target)
	if _, ok := salience.ScanPromptwareSkills(resolvedDir, d.paths.GlobalSkillsDir, salience.ScopeAll)[slug]; ok {
		return journalTarget{skill: slug, projectDir: resolvedDir}, nil
	}
	return journalTarget{}, fmt.Errorf(`"%s" is not an open or saved taskId, nor a skill (see baba tasks --all, baba skills)`, target)
}

// WriteJournal appends one agent-authored entry, stamped with task, gen, bundle hash, and the trouble it follows.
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
		TS:         nowISO(),
		Skill:      target.skill,
		Text:       text,
		Actor:      contracts.AuditActorAgent,
		TaskID:     target.taskID,
		ProjectDir: target.projectDir,
		Session:    strings.TrimSpace(req.Session),
		Gen:        target.gen,
	}
	if skill, findErr := d.registry.Find(ctx, target.projectDir, target.skill); findErr == nil && skill != nil {
		entry.BundleSha256 = skill.BundleSha256
	}
	if target.taskID != "" {
		if events, readErr := d.audit.Read(ctx, target.taskID); readErr == nil {
			entry.After = core.FindJournalAnchor(events, time.Now())
		}
	}

	project := journalProject(target.projectDir)
	if err := d.journal.Append(ctx, project, entry); err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	return contracts.ApiJournalWriteResponse{OK: true, Entry: entry, File: d.journal.File(project)}, nil
}

// ReadJournal returns one project's journal, whichever of its worktrees asks, narrowed to a task or skill when target is given.
func (d *Daemon) ReadJournal(ctx context.Context, target, projectDir string) (contracts.ApiJournalResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	resolvedDir := absCleanPath(strings.TrimSpace(projectDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultProjectDir
	}
	skill, taskID := "", ""
	if strings.TrimSpace(target) != "" {
		t, err := d.resolveJournalTarget(ctx, target, resolvedDir)
		if err != nil {
			return contracts.ApiJournalResponse{}, err
		}
		skill, taskID, resolvedDir = t.skill, t.taskID, t.projectDir
	}
	entries, err := d.readJournalEntries(ctx, resolvedDir, skill, taskID)
	if err != nil {
		return contracts.ApiJournalResponse{}, err
	}
	return contracts.ApiJournalResponse{
		Target:  strings.TrimSpace(target),
		File:    d.journal.File(journalProject(resolvedDir)),
		Entries: entries,
	}, nil
}

// readJournalEntries reads the journal of projectDir's project (the user-level one when empty), filters it, and marks
// entries as stale once the checkout they were written in has a newer build of their skill. Nobody resolves an entry: a rebuild ages it.
func (d *Daemon) readJournalEntries(ctx context.Context, projectDir, skill, taskID string) ([]contracts.JournalEntry, error) {
	all, err := d.journal.Read(ctx, journalProject(projectDir))
	if err != nil {
		return nil, err
	}
	currentSha := map[string]string{}
	entries := make([]contracts.JournalEntry, 0, len(all))
	for _, entry := range all {
		if taskID != "" && entry.TaskID != taskID {
			continue
		}
		if skill != "" && entry.Skill != skill {
			continue
		}
		dir := entry.ProjectDir
		if dir == "" {
			dir = projectDir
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
func (d *Daemon) observeAgentAct(ctx context.Context, slot *taskRuntimeSlot, handle string, status int) bool {
	refusalLoop, conflictChurn := 0, 0
	if cfg, err := d.GetLayeredAuditSettings(ctx, slot.getProjectDir()); err == nil && cfg.Effective.Enabled {
		refusalLoop = cfg.Effective.Thresholds.RefusalLoopCount
		conflictChurn = cfg.Effective.Thresholds.ConflictChurnCount
	}
	return d.friction.ObserveAct(slot.taskID, handle, status, refusalLoop, conflictChurn)
}
