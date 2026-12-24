// Tests for the promptware of a folder and of the person.
package skills

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func writeSkillFixture(t *testing.T, dir, skillMD string, refs map[string]string, withFirmware bool) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", dir, err)
	}
	if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte(skillMD), 0o644); err != nil {
		t.Fatalf("write SKILL.md: %v", err)
	}
	if len(refs) > 0 {
		refsDir := filepath.Join(dir, "references")
		if err := os.MkdirAll(refsDir, 0o755); err != nil {
			t.Fatalf("mkdir references: %v", err)
		}
		for name, body := range refs {
			if err := os.WriteFile(filepath.Join(refsDir, name), []byte(body), 0o644); err != nil {
				t.Fatalf("write ref %s: %v", name, err)
			}
		}
	}
	if withFirmware {
		putFile(t, FirmwareOf(dir), "")
	}
}

func TestPromptwareFolderPrecedenceAndScopes(t *testing.T) {
	tmpHome := t.TempDir()
	t.Setenv("HOME", tmpHome)

	folder := filepath.Join(t.TempDir(), "my-repo")
	extraUserHomeDir := filepath.Join(t.TempDir(), "extra-home-skills")
	promptware := NewPromptware(extraUserHomeDir, filepath.Join(tmpHome, ".agents", "skills"), filepath.Join(tmpHome, ".claude", "skills"))

	// 1. The folder's skills/shared wins over .agents/skills/shared and .claude/skills/shared and userHome, as it does in the registry.
	writeSkillFixture(t,
		filepath.Join(folder, "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Skills\n\n> Agents root stance.\n",
		map[string]string{"ui.md": "# UI\n\n> UI stance.\n"},
		true,
	)
	writeSkillFixture(t,
		filepath.Join(folder, ".claude", "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Claude\n\n> Claude root stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(folder, ".agents", "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Agents\n",
		nil,
		false,
	)

	// 2. The folder's .claude/skills/claude-only and skills/folder-only.
	writeSkillFixture(t,
		filepath.Join(folder, ".claude", "skills", "claude-only"),
		"# Claude Only\n\n> Standing claude stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(folder, "skills", "folder-only"),
		"---\nname: Custom Slug\n---\n# Folder Skill\n\n> Folder stance.\n",
		nil,
		true,
	)

	// 3. UserHome skills: extraUserHomeDir, ~/.agents/skills, ~/.claude/skills.
	writeSkillFixture(t,
		filepath.Join(extraUserHomeDir, "home-dup"),
		"# Extra UserHome Wins\n\n> Extra userHome stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(tmpHome, ".agents", "skills", "home-dup"),
		"# Agents UserHome Loses\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(tmpHome, ".agents", "skills", "home-agents"),
		"# UserHome Agents\n\n> UserHome agents stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(tmpHome, ".claude", "skills", "home-claude"),
		"# UserHome Claude\n\n> UserHome claude stance.\n",
		nil,
		false,
	)

	// ScopeAll includes the folder's skills sorted before userHome skills.
	wsAll := promptware.List(folder, contracts.ScopeAll)
	if wsAll.Title != "Skills" || wsAll.Folder != "my-repo" {
		t.Fatalf("unexpected ScopeAll header: title=%q folder=%q", wsAll.Title, wsAll.Folder)
	}
	if len(wsAll.Skills) != 6 {
		t.Fatalf("expected 6 unique skills in ScopeAll, got %d: %+v", len(wsAll.Skills), wsAll.Skills)
	}

	// Verify ordering: the folder's skills first (claude-only, custom-slug, shared), then userHome (home-agents, home-claude, home-dup).
	wantSlugs := []string{"claude-only", "custom-slug", "shared", "home-agents", "home-claude", "home-dup"}
	for i, want := range wantSlugs {
		if wsAll.Skills[i].Slug != want {
			t.Fatalf("wsAll.Skills[%d].Slug = %q, want %q", i, wsAll.Skills[i].Slug, want)
		}
	}

	// Verify precedence winner for "shared".
	sharedDetail := promptware.Detail(folder, "shared", contracts.ScopeAll)
	if sharedDetail == nil {
		t.Fatalf("expected shared detail")
	}
	if sharedDetail.Title != "Shared From Skills" || !sharedDetail.HasFirmware || sharedDetail.Path != "skills/shared" {
		t.Fatalf("unexpected shared detail: title=%q hasFirmware=%v path=%q", sharedDetail.Title, sharedDetail.HasFirmware, sharedDetail.Path)
	}
	if len(sharedDetail.Files) != 2 || sharedDetail.Files[0].File != "SKILL.md" || sharedDetail.Files[1].File != "references/ui.md" {
		t.Fatalf("unexpected shared files: %+v", sharedDetail.Files)
	}

	// Verify extraUserHomeDir precedence winner for "home-dup".
	homeDupDetail := promptware.Detail(folder, "home-dup", contracts.ScopePerson)
	if homeDupDetail == nil || homeDupDetail.Title != "Extra UserHome Wins" {
		t.Fatalf("expected Extra UserHome Wins for home-dup, got %+v", homeDupDetail)
	}

	// Verify ScopeFolder excludes userHome skills.
	wsProj := promptware.List(folder, contracts.ScopeFolder)
	if len(wsProj.Skills) != 3 {
		t.Fatalf("expected 3 skills of the folder, got %d", len(wsProj.Skills))
	}
	for _, s := range wsProj.Skills {
		if s.UserHome {
			t.Fatalf("ScopeFolder returned userHome skill: %+v", s)
		}
	}

	// Verify ScopePerson excludes the folder's skills and formats the user's own paths with ~.
	person := promptware.List(folder, contracts.ScopePerson)
	if person.Title != "Your skills" || person.Folder != "~" {
		t.Fatalf("unexpected ScopePerson header: title=%q folder=%q", person.Title, person.Folder)
	}
	if len(person.Skills) != 3 {
		t.Fatalf("expected 3 userHome skills, got %d", len(person.Skills))
	}
	for _, s := range person.Skills {
		if !s.UserHome {
			t.Fatalf("ScopePerson returned a skill outside the person's own folder: %+v", s)
		}
		if s.Slug == "home-agents" && !strings.HasPrefix(s.Path, "~/.agents/skills/") {
			t.Fatalf("expected ~ prefix on home-agents path, got %q", s.Path)
		}
	}

	// Missing slug returns nil.
	if missing := promptware.Detail(folder, "does-not-exist", contracts.ScopeAll); missing != nil {
		t.Fatalf("expected nil for missing skill, got %+v", missing)
	}
}

func TestReferenceDocsSecurityAndSymlinks(t *testing.T) {
	tmp := t.TempDir()
	skillDir := filepath.Join(tmp, "safe-skill")
	outsideFile := filepath.Join(tmp, "secret.md")

	if err := os.WriteFile(outsideFile, []byte("# Secret\n"), 0o644); err != nil {
		t.Fatalf("write outside file: %v", err)
	}
	writeSkillFixture(t, skillDir, "# Safe\n\n> Safe stance.\n", map[string]string{
		"b.md": "# B\n",
		"a.md": "# A\n",
	}, false)

	// Add a symlink inside references/ pointing outside the skill dir (must be rejected).
	escapeLink := filepath.Join(skillDir, "references", "escape.md")
	if err := os.Symlink(outsideFile, escapeLink); err != nil {
		t.Fatalf("symlink escape: %v", err)
	}

	// Add an oversized reference (> 256KB, must be rejected).
	bigContent := strings.Repeat("x", maxDocBytes+1)
	if err := os.WriteFile(filepath.Join(skillDir, "references", "huge.md"), []byte(bigContent), 0o644); err != nil {
		t.Fatalf("write huge.md: %v", err)
	}

	root, ok := resolveSkillDirRoot(skillDir)
	if !ok {
		t.Fatalf("expected %s to resolve", skillDir)
	}
	docs := readReferencePromptDocs(root)
	if len(docs) != 2 {
		t.Fatalf("expected 2 safe references (a.md, b.md), got %d: %+v", len(docs), docs)
	}
	if docs[0].File != "references/a.md" || docs[1].File != "references/b.md" {
		t.Fatalf("unexpected doc order: %+v", docs)
	}

	// Symlinked skill directory under the folder's .agents/skills/linked -> skillDir works.
	folder := filepath.Join(tmp, "folder")
	agentsSkills := filepath.Join(folder, ".agents", "skills")
	if err := os.MkdirAll(agentsSkills, 0o755); err != nil {
		t.Fatalf("mkdir agentsSkills: %v", err)
	}
	if err := os.Symlink(skillDir, filepath.Join(agentsSkills, "linked")); err != nil {
		t.Fatalf("symlink skill dir: %v", err)
	}

	scanned := NewPromptware().scan(folder, contracts.ScopeFolder)
	if _, ok := scanned["linked"]; !ok {
		t.Fatalf("expected symlinked skill 'linked' to be discovered, got %v", scanned)
	}
}

func TestEmptyFolderJSONParity(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	emptyFolder := t.TempDir()

	ws := NewPromptware().List(emptyFolder, contracts.ScopeAll)
	data, err := json.Marshal(ws)
	if err != nil {
		t.Fatalf("marshal empty SkillsView: %v", err)
	}
	var obj map[string]any
	if err := json.Unmarshal(data, &obj); err != nil {
		t.Fatalf("unmarshal empty SkillsView: %v", err)
	}
	skills, ok := obj["skills"].([]any)
	if !ok || len(skills) != 0 {
		t.Fatalf("expected skills: [], got %T (%v)", obj["skills"], obj["skills"])
	}
}

func TestBabavossDetailGlobalFallback(t *testing.T) {
	tmpHome := t.TempDir()
	t.Setenv("HOME", tmpHome)
	emptyFolder := t.TempDir()
	extraUserHomeDir := filepath.Join(t.TempDir(), "global-skills")
	promptware := NewPromptware(extraUserHomeDir)

	writeSkillFixture(t,
		filepath.Join(extraUserHomeDir, "babavoss"),
		"---\nname: babavoss\n---\n# Baba VOSS\n\n> Shell skill stance.\n",
		nil,
		false,
	)

	got := promptware.Detail(emptyFolder, "babavoss", contracts.ScopeFolder)
	if got == nil || got.Slug != "babavoss" {
		t.Fatalf("expected global babavoss fallback, got %+v", got)
	}

	if missing := promptware.Detail(emptyFolder, "nonexistent", contracts.ScopeFolder); missing != nil {
		t.Fatalf("expected nil for missing non-babavoss skill, got %+v", missing)
	}
}
