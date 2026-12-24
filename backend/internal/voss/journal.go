// The journal: what agents write down about babas and tools, stamped with where it was written and what it followed.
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
	tool   string
	babaID string
	folder string
	gen    int
}

// journalFolder maps a directory to the folder that owns its journal: the main checkout of its repository,
// so every worktree writes to and reads from one journal. A directory outside git has its own.
func (v *Voss) journalFolder(dir string) string {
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

// findJournalTarget accepts an open babaId, a saved babaId, or a bare tool name. Unlike view and act, a bare tool is
// fine here: an entry changes no baba, and a complaint may come before any baba exists. It may be a skill that has only
// promptware, and no firmware.
func (v *Voss) findJournalTarget(ctx context.Context, target, folder string) (journalTarget, error) {
	target = strings.TrimSpace(target)
	if target == "" {
		return journalTarget{}, fmt.Errorf("missing babaId or tool")
	}
	if baba := v.liveBaba(target); baba != nil {
		return journalTarget{tool: baba.tool(), babaID: baba.id, folder: baba.facts().folder, gen: v.genNow(ctx, baba.id)}, nil
	}
	if saved, err := v.saves.Load(ctx, target); err == nil && saved != nil {
		return journalTarget{tool: saved.Tool, babaID: saved.BabaID, folder: cmp.Or(saved.Folder, folder), gen: saved.Gen}, nil
	}
	if tool, err := v.tools.Find(ctx, folder, target); err == nil && tool != nil {
		return journalTarget{tool: tool.Name, folder: folder}, nil
	}
	slug := salience.ToSlug(target)
	if v.promptware.Detail(folder, slug, contracts.ScopeAll) != nil {
		return journalTarget{tool: slug, folder: folder}, nil
	}
	return journalTarget{}, fmt.Errorf(`"%s" is not an open or saved babaId, nor a tool (see baba list --all, baba tools)`, target)
}

// writeJournal appends one entry of an agent, stamped with the baba, its gen and code, and the trouble it follows.
func (v *Voss) writeJournal(ctx context.Context, req contracts.ApiJournalWriteRequest) (contracts.ApiJournalWriteResponse, error) {
	text, err := core.NormalizeJournalText(req.Text)
	if err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	target, err := v.findJournalTarget(ctx, req.Target, v.folderOrDefault(req.Folder))
	if err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}

	entry := contracts.JournalEntry{
		TS:      nowISO(),
		Tool:    target.tool,
		Text:    text,
		Actor:   contracts.AuditActorAgent,
		BabaID:  target.babaID,
		Folder:  target.folder,
		Session: strings.TrimSpace(req.Session),
		Gen:     target.gen,
	}
	if tool, err := v.tools.Find(ctx, target.folder, target.tool); err == nil && tool != nil {
		entry.Version = tool.Version
	}
	if target.babaID != "" {
		if baba := v.liveBaba(target.babaID); baba != nil && baba.facts().loaded != nil {
			entry.Version = baba.facts().version() // the one the agent met
		}
		if events, err := v.audit.Read(ctx, target.babaID); err == nil {
			entry.After = core.FindJournalAnchor(events, time.Now())
		}
	}

	folder := v.journalFolder(target.folder)
	if err := v.journal.Append(ctx, folder, entry); err != nil {
		return contracts.ApiJournalWriteResponse{}, err
	}
	return contracts.ApiJournalWriteResponse{OK: true, Entry: entry, File: v.journal.File(folder)}, nil
}

// readJournal returns one folder's journal, whichever of its worktrees asks, narrowed to a baba or tool when target is given.
func (v *Voss) readJournal(ctx context.Context, target, folder string) (contracts.ApiJournalResponse, error) {
	about := journalTarget{folder: v.folderOrDefault(folder)}
	if target = strings.TrimSpace(target); target != "" {
		found, err := v.findJournalTarget(ctx, target, about.folder)
		if err != nil {
			return contracts.ApiJournalResponse{}, err
		}
		about = found
	}
	entries, err := v.journalEntries(ctx, about.folder, about.tool, about.babaID)
	if err != nil {
		return contracts.ApiJournalResponse{}, err
	}
	return contracts.ApiJournalResponse{Target: target, File: v.journal.File(v.journalFolder(about.folder)), Entries: entries}, nil
}

// journalEntries reads the journal of folder (every journal when empty), filters it, and marks entries as
// stale once the checkout they were written in has a newer build of their tool. Nobody resolves an entry: a rebuild ages it.
func (v *Voss) journalEntries(ctx context.Context, folder, tool, babaID string) ([]contracts.JournalEntry, error) {
	all, err := v.journal.Read(ctx, v.journalFolder(folder))
	if err != nil {
		return nil, err
	}
	builds := map[[2]string]string{} // by folder and tool, the version of its code now
	entries := make([]contracts.JournalEntry, 0, len(all))
	for _, entry := range all {
		if (babaID != "" && entry.BabaID != babaID) || (tool != "" && entry.Tool != tool) {
			continue
		}
		key := [2]string{cmp.Or(entry.Folder, folder), entry.Tool}
		version, seen := builds[key]
		if !seen {
			if found, err := v.tools.Find(ctx, key[0], key[1]); err == nil && found != nil {
				version = found.Version
			}
			builds[key] = version
		}
		entry.Stale = entry.Version != "" && version != "" && entry.Version != version
		entries = append(entries, entry)
	}
	return entries, nil
}

// observeAgentAct counts how an agent's acts end, and reports whether to invite a journal entry now. The thresholds are
// the audit's own for refusals and conflicts; a paused audit invites nothing.
func (v *Voss) observeAgentAct(ctx context.Context, baba *liveBaba, action string, status int) bool {
	refusalLoop, conflictChurn := 0, 0
	if settings, err := v.auditSettingsSnapshot(ctx); err == nil && settings.Effective.Enabled {
		refusalLoop = settings.Effective.Thresholds.RefusalLoopCount
		conflictChurn = settings.Effective.Thresholds.ConflictChurnCount
	}
	return v.friction.ObserveAct(baba.id, action, status, refusalLoop, conflictChurn)
}
