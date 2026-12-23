// The journal: what agents write down about babas and skills, stamped with where it was written and what it followed.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"time"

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
func (v *Voss) journalHome(dir string) string {
	if dir == "" {
		return ""
	}
	for at := dir; ; at = filepath.Dir(at) {
		if git := v.inspectGit(at); git.IsGit {
			return cmp.Or(git.RepoRoot, at)
		}
		if at == filepath.Dir(at) {
			return dir
		}
	}
}

// findJournalTarget accepts an open babaId, a saved babaId, or a bare skill name. Unlike view and act, a bare skill is
// fine here: an entry changes no baba, and a complaint may come before any baba exists. The skill may be promptware only,
// without a program.
func (v *Voss) findJournalTarget(ctx context.Context, target, homeDir string) (journalTarget, error) {
	target = strings.TrimSpace(target)
	if target == "" {
		return journalTarget{}, fmt.Errorf("missing babaId or skill")
	}
	if baba := v.liveBaba(target); baba != nil {
		return journalTarget{skill: baba.skill, babaID: baba.id, homeDir: baba.facts().homeDir, gen: v.genNow(ctx, baba.id)}, nil
	}
	if saved, err := v.saves.Load(ctx, target); err == nil && saved != nil {
		return journalTarget{skill: saved.Skill, babaID: saved.BabaID, homeDir: cmp.Or(saved.HomeDir, homeDir), gen: saved.Gen}, nil
	}
	if skill, err := v.skills.Find(ctx, homeDir, target); err == nil && skill != nil {
		return journalTarget{skill: skill.Name, homeDir: homeDir}, nil
	}
	slug := salience.ToSlug(target)
	if v.promptware.Detail(homeDir, slug, contracts.ScopeAll) != nil {
		return journalTarget{skill: slug, homeDir: homeDir}, nil
	}
	return journalTarget{}, fmt.Errorf(`"%s" is not an open or saved babaId, nor a skill (see baba list --all, baba skills)`, target)
}

// writeJournal appends one entry of an agent, stamped with the baba, its gen and code, and the trouble it follows.
func (v *Voss) writeJournal(ctx context.Context, req contracts.ApiJournalWriteRequest) (contracts.ApiJournalWriteResponse, error) {
	text, err := core.NormalizeJournalText(req.Text)
	if err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	target, err := v.findJournalTarget(ctx, req.Target, v.homeOrDefault(req.HomeDir))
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
	if skill, err := v.skills.Find(ctx, target.homeDir, target.skill); err == nil && skill != nil {
		entry.BundleSha256 = skill.BundleSha256
	}
	if target.babaID != "" {
		if code, _ := v.saves.Code(target.homeDir, target.babaID); code != nil {
			entry.BundleSha256 = code.BundleSha256 // the code the agent met, which may be older than its blueprint's
		}
		if events, err := v.audit.Read(ctx, target.babaID); err == nil {
			entry.After = core.FindJournalAnchor(events, time.Now())
		}
	}

	home := v.journalHome(target.homeDir)
	if err := v.journal.Append(ctx, home, entry); err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	return contracts.ApiJournalWriteResponse{OK: true, Entry: entry, File: v.journal.File(home)}, nil
}

// readJournal returns one home's journal, whichever of its worktrees asks, narrowed to a baba or skill when target is given.
func (v *Voss) readJournal(ctx context.Context, target, homeDir string) (contracts.ApiJournalResponse, error) {
	about := journalTarget{homeDir: v.homeOrDefault(homeDir)}
	if target = strings.TrimSpace(target); target != "" {
		found, err := v.findJournalTarget(ctx, target, about.homeDir)
		if err != nil {
			return contracts.ApiJournalResponse{}, err
		}
		about = found
	}
	entries, err := v.journalEntries(ctx, about.homeDir, about.skill, about.babaID)
	if err != nil {
		return contracts.ApiJournalResponse{}, err
	}
	return contracts.ApiJournalResponse{Target: target, File: v.journal.File(v.journalHome(about.homeDir)), Entries: entries}, nil
}

// journalEntries reads the journal of homeDir's home (the person's own when empty), filters it, and marks entries as
// stale once the checkout they were written in has a newer build of their skill. Nobody resolves an entry: a rebuild ages it.
func (v *Voss) journalEntries(ctx context.Context, homeDir, skill, babaID string) ([]contracts.JournalEntry, error) {
	all, err := v.journal.Read(ctx, v.journalHome(homeDir))
	if err != nil {
		return nil, err
	}
	builds := map[[2]string]string{} // by home and skill, the bundleSha256 of its code now
	entries := make([]contracts.JournalEntry, 0, len(all))
	for _, entry := range all {
		if (babaID != "" && entry.BabaID != babaID) || (skill != "" && entry.Skill != skill) {
			continue
		}
		key := [2]string{cmp.Or(entry.HomeDir, homeDir), entry.Skill}
		sha, seen := builds[key]
		if !seen {
			if found, err := v.skills.Find(ctx, key[0], key[1]); err == nil && found != nil {
				sha = found.BundleSha256
			}
			builds[key] = sha
		}
		entry.Stale = entry.BundleSha256 != "" && sha != "" && entry.BundleSha256 != sha
		entries = append(entries, entry)
	}
	return entries, nil
}

// observeAgentAct counts how an agent's acts end, and reports whether to invite a journal entry now. The thresholds are
// the audit's own for refusals and conflicts; a paused audit invites nothing.
func (v *Voss) observeAgentAct(ctx context.Context, baba *liveBaba, action string, status int) bool {
	refusalLoop, conflictChurn := 0, 0
	if settings, err := v.auditSettingsOf(ctx, baba.facts().homeDir); err == nil && settings.Effective.Enabled {
		refusalLoop = settings.Effective.Thresholds.RefusalLoopCount
		conflictChurn = settings.Effective.Thresholds.ConflictChurnCount
	}
	return v.friction.ObserveAct(baba.id, action, status, refusalLoop, conflictChurn)
}
