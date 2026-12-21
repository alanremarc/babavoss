// Daemon tests for the agent journal: friction invites, anchoring, the project file, worktrees, plain skills, the audit join, and stale marking.
package daemon

import (
	"context"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestJournalInviteAnchorAuditJoinAndStale(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	const surface = `window.__surface = {
  view: (route) => ({ route, title: "Picky", facts: {}, handles: [{ name: "ok", description: "Works" }] }),
  act: (h) => (h === "ok" ? { ok: true } : { ok: false, status: 422, reason: "needs an open review" }),
  dump: () => ({}),
  load: () => {},
};
`
	skillDir := makePackedSkill(t, project, "picky", map[string]any{
		"schemaVersion": 1,
		"name":          "picky",
		"version":       "0.1.0",
		"description":   "Refuses everything but ok",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, surface)

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})
	ctx := context.Background()
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	proj, err := d.AddProject(ctx, contracts.ApiAddProjectRequest{Path: project, Name: "journal"})
	if err != nil {
		t.Fatalf("AddProject: %v", err)
	}
	opened, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "picky", Headless: true, ProjectDir: project})
	if err != nil {
		t.Fatalf("OpenTask: %v", err)
	}

	// The invite fires once, on the refusal that completes the streak (default refusal loop = 3).
	refuse := func() contracts.ApiActResponse {
		t.Helper()
		res, actErr := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "record", Gen: 0})
		if actErr != nil || res.Status != 422 {
			t.Fatalf("expected a 422 refusal, got %+v err=%v", res, actErr)
		}
		return res
	}
	if refuse().JournalInvite || refuse().JournalInvite {
		t.Fatal("invited before the refusal loop threshold")
	}
	if !refuse().JournalInvite {
		t.Fatal("expected an invite on the third refusal")
	}
	if refuse().JournalInvite {
		t.Fatal("must not nag after the invite")
	}

	journalFile := d.journal.File(project)
	post := func(body map[string]any) *http.Response {
		t.Helper()
		return doReq(t, http.MethodPost, d.BaseURL()+"/__api/journal", "", auth, body)
	}

	// A task-addressed entry is normalized, stamped, and anchored to the refusal it follows.
	written := decodeBodyJSON[contracts.ApiJournalWriteResponse](t, post(map[string]any{
		"target": opened.TaskID,
		"text":   "  record refused me;\n facts never say a review must be open  ",
	}))
	entry := written.Entry
	if !written.OK || written.File != journalFile {
		t.Fatalf("unexpected write response: %+v", written)
	}
	if entry.Skill != "picky" || entry.TaskID != opened.TaskID || entry.Actor != contracts.AuditActorAgent {
		t.Fatalf("entry not stamped with its task: %+v", entry)
	}
	if entry.Text != "record refused me; facts never say a review must be open" {
		t.Fatalf("text not folded to one line: %q", entry.Text)
	}
	if entry.BundleSha256 == "" {
		t.Fatal("entry must carry the skill's bundle hash")
	}
	if entry.After == nil || entry.After.Target != "record" || entry.After.Outcome != "422" || entry.After.Reason != "needs an open review" {
		t.Fatalf("entry not anchored to the refusal: %+v", entry.After)
	}
	if _, statErr := os.Stat(journalFile); statErr != nil {
		t.Fatalf("workspace journal not written: %v", statErr)
	}
	if _, statErr := os.Stat(filepath.Join(home, "journal.json")); !os.IsNotExist(statErr) {
		t.Fatalf("a workspace entry must not touch the user-level journal: %v", statErr)
	}

	// A bare skill is a valid target: a complaint may come before any tab exists.
	skillLevel := decodeBodyJSON[contracts.ApiJournalWriteResponse](t, post(map[string]any{
		"target": "picky", "text": "promptware never says how to open a review", "projectDir": project,
	}))
	if skillLevel.Entry.TaskID != "" || skillLevel.Entry.After != nil || skillLevel.Entry.Skill != "picky" {
		t.Fatalf("unexpected skill-level entry: %+v", skillLevel.Entry)
	}

	if resp := post(map[string]any{"target": "ghost-0000", "text": "x"}); resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("unknown target: status %d, want 400", resp.StatusCode)
	}
	if resp := post(map[string]any{"target": "picky", "text": " \n "}); resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("empty text: status %d, want 400", resp.StatusCode)
	}

	// The journal rides along with the skill's audit, and narrows to a task on request.
	auditURL := d.BaseURL() + "/__api/audit?scope=project&project=" + url.QueryEscape(proj.Slug) + "&skill=picky"
	audit := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, auditURL, "", auth, nil))
	if len(audit.Journal) != 2 || audit.Journal[0].TaskID != opened.TaskID || audit.Journal[1].TaskID != "" {
		t.Fatalf("expected both entries oldest-first in the skill audit, got %+v", audit.Journal)
	}
	if audit.Journal[0].Stale || audit.Journal[1].Stale {
		t.Fatal("entries written against the current build must not be stale")
	}
	other := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/audit?scope=project&project="+url.QueryEscape(proj.Slug)+"&skill=elsewhere", "", auth, nil))
	if len(other.Journal) != 0 {
		t.Fatalf("another skill's audit must not show these entries: %+v", other.Journal)
	}
	paged := decodeBodyJSON[contracts.ApiJournalResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/journal?target="+url.QueryEscape(opened.TaskID), "", auth, nil))
	if len(paged.Entries) != 1 || paged.File != journalFile {
		t.Fatalf("expected one entry for the task, got %+v", paged)
	}

	// A success resets the streak, so the next run of refusals invites again.
	if ok, actErr := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "ok", Gen: 0}); actErr != nil || !ok.OK {
		t.Fatalf("expected ok act, got %+v err=%v", ok, actErr)
	}

	// Rebuilding the skill ages every entry written against the old build. Nobody resolves anything.
	writeFile(t, filepath.Join(skillDir, "dist", "surface.js"), []byte(surface+"// rebuilt\n"))
	d.invalidateSkillRegistryCache()
	aged := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, auditURL, "", auth, nil))
	if len(aged.Journal) != 2 || !aged.Journal[0].Stale || !aged.Journal[1].Stale {
		t.Fatalf("expected both entries stale after a rebuild, got %+v", aged.Journal)
	}
}

func TestJournalIsSharedByWorktreesAndTakesPlainSkills(t *testing.T) {
	root := t.TempDir()
	repo, worktree := filepath.Join(root, "repo"), filepath.Join(root, "wt")
	writeFile(t, filepath.Join(repo, ".agents", "skills", "prose", "SKILL.md"), []byte("---\nname: prose\ndescription: Plain\n---\n# Prose\n"))
	git := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com"}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	git("init", "-q")
	git("add", ".")
	git("commit", "-qm", "init")
	git("worktree", "add", "-q", worktree)

	d, _ := startTestDaemon(t, Options{Home: t.TempDir(), Port: intPtr(0), DefaultProjectDir: repo, WatchSkills: boolPtr(false)})
	ctx := context.Background()

	// A skill without a surface is a valid target.
	res, err := d.WriteJournal(ctx, contracts.ApiJournalWriteRequest{
		Target: "prose", Text: "steps 2 and 5 disagree", ProjectDir: worktree, Session: "claude:abc",
	})
	if err != nil {
		t.Fatalf("WriteJournal: %v", err)
	}
	if res.Entry.Skill != "prose" || res.Entry.ProjectDir != worktree || res.Entry.Session != "claude:abc" {
		t.Fatalf("entry not stamped with its checkout and session: %+v", res.Entry)
	}
	if nested := journalProject(filepath.Join(worktree, ".agents", "skills")); nested != repo {
		t.Fatalf("a folder inside a worktree belongs to %q, want %q", nested, repo)
	}

	// The entry outlives the worktree it was written in.
	git("worktree", "remove", "--force", worktree)
	read, err := d.ReadJournal(ctx, "prose", repo)
	if err != nil || len(read.Entries) != 1 || read.Entries[0].Stale {
		t.Fatalf("the main checkout must see the worktree's entry: %+v err=%v", read, err)
	}
}
