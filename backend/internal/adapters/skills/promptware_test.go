// Tests for the promptware of a home and of the person.
package skills

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func writeSkillFixture(t *testing.T, dir, skillMD string, refs map[string]string, withBlueprint bool) {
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
	if withBlueprint {
		if err := os.WriteFile(filepath.Join(dir, "blueprint.json"), []byte(`{"schemaVersion":1,"name":"test"}`), 0o644); err != nil {
			t.Fatalf("write blueprint.json: %v", err)
		}
	}
}

func TestPromptwareHomePrecedenceAndScopes(t *testing.T) {
	tmpHome := t.TempDir()
	t.Setenv("HOME", tmpHome)

	homeDir := filepath.Join(t.TempDir(), "my-repo")
	extraUserHomeDir := filepath.Join(t.TempDir(), "extra-home-skills")
	promptware := NewPromptware(extraUserHomeDir)

	// 1. Home skills/shared wins over .agents/skills/shared and .claude/skills/shared and userHome, as it does in the registry.
	writeSkillFixture(t,
		filepath.Join(homeDir, "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Skills\n\n> Agents root stance.\n",
		map[string]string{"ui.md": "# UI\n\n> UI stance.\n"},
		true,
	)
	writeSkillFixture(t,
		filepath.Join(homeDir, ".claude", "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Claude\n\n> Claude root stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(homeDir, ".agents", "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Agents\n",
		nil,
		false,
	)

	// 2. Home .claude/skills/claude-only and skills/home-only.
	writeSkillFixture(t,
		filepath.Join(homeDir, ".claude", "skills", "claude-only"),
		"# Claude Only\n\n> Standing claude stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(homeDir, "skills", "home-only"),
		"---\nname: Custom Slug\n---\n# Home Skill\n\n> Home stance.\n",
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

	// ScopeAll includes home skills sorted before userHome skills.
	wsAll := promptware.List(homeDir, contracts.ScopeAll)
	if wsAll.Title != "Skills" || wsAll.Home != "my-repo" {
		t.Fatalf("unexpected ScopeAll header: title=%q home=%q", wsAll.Title, wsAll.Home)
	}
	if len(wsAll.Skills) != 6 {
		t.Fatalf("expected 6 unique skills in ScopeAll, got %d: %+v", len(wsAll.Skills), wsAll.Skills)
	}

	// Verify ordering: home skills first (claude-only, custom-slug, shared), then userHome (home-agents, home-claude, home-dup).
	wantSlugs := []string{"claude-only", "custom-slug", "shared", "home-agents", "home-claude", "home-dup"}
	for i, want := range wantSlugs {
		if wsAll.Skills[i].Slug != want {
			t.Fatalf("wsAll.Skills[%d].Slug = %q, want %q", i, wsAll.Skills[i].Slug, want)
		}
	}

	// Verify precedence winner for "shared".
	sharedDetail := promptware.Detail(homeDir, "shared", contracts.ScopeAll)
	if sharedDetail == nil {
		t.Fatalf("expected shared detail")
	}
	if sharedDetail.Title != "Shared From Skills" || !sharedDetail.HasBlueprint || sharedDetail.Path != "skills/shared" {
		t.Fatalf("unexpected shared detail: title=%q hasBlueprint=%v path=%q", sharedDetail.Title, sharedDetail.HasBlueprint, sharedDetail.Path)
	}
	if len(sharedDetail.Files) != 2 || sharedDetail.Files[0].File != "SKILL.md" || sharedDetail.Files[1].File != "references/ui.md" {
		t.Fatalf("unexpected shared files: %+v", sharedDetail.Files)
	}

	// Verify extraUserHomeDir precedence winner for "home-dup".
	homeDupDetail := promptware.Detail(homeDir, "home-dup", contracts.ScopePerson)
	if homeDupDetail == nil || homeDupDetail.Title != "Extra UserHome Wins" {
		t.Fatalf("expected Extra UserHome Wins for home-dup, got %+v", homeDupDetail)
	}

	// Verify ScopeHome excludes userHome skills.
	wsProj := promptware.List(homeDir, contracts.ScopeHome)
	if len(wsProj.Skills) != 3 {
		t.Fatalf("expected 3 home skills, got %d", len(wsProj.Skills))
	}
	for _, s := range wsProj.Skills {
		if s.UserHome {
			t.Fatalf("ScopeHome returned userHome skill: %+v", s)
		}
	}

	// Verify ScopePerson excludes home skills and formats the user's own paths with ~.
	wsHome := promptware.List(homeDir, contracts.ScopePerson)
	if wsHome.Title != "Your skills" || wsHome.Home != "~" {
		t.Fatalf("unexpected ScopePerson header: title=%q home=%q", wsHome.Title, wsHome.Home)
	}
	if len(wsHome.Skills) != 3 {
		t.Fatalf("expected 3 userHome skills, got %d", len(wsHome.Skills))
	}
	for _, s := range wsHome.Skills {
		if !s.UserHome {
			t.Fatalf("ScopePerson returned a skill outside the person's own folder: %+v", s)
		}
		if s.Slug == "home-agents" && !strings.HasPrefix(s.Path, "~/.agents/skills/") {
			t.Fatalf("expected ~ prefix on home-agents path, got %q", s.Path)
		}
	}

	// Missing slug returns nil.
	if missing := promptware.Detail(homeDir, "does-not-exist", contracts.ScopeAll); missing != nil {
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

	// Symlinked skill directory under home/.agents/skills/linked -> skillDir works.
	homeDir := filepath.Join(tmp, "home")
	agentsSkills := filepath.Join(homeDir, ".agents", "skills")
	if err := os.MkdirAll(agentsSkills, 0o755); err != nil {
		t.Fatalf("mkdir agentsSkills: %v", err)
	}
	if err := os.Symlink(skillDir, filepath.Join(agentsSkills, "linked")); err != nil {
		t.Fatalf("symlink skill dir: %v", err)
	}

	scanned := NewPromptware().scan(homeDir, contracts.ScopeHome)
	if _, ok := scanned["linked"]; !ok {
		t.Fatalf("expected symlinked skill 'linked' to be discovered, got %v", scanned)
	}
}

func TestEmptyHomeJSONParity(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	emptyHome := t.TempDir()

	ws := NewPromptware().List(emptyHome, contracts.ScopeAll)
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
	emptyHome := t.TempDir()
	extraUserHomeDir := filepath.Join(t.TempDir(), "global-skills")
	promptware := NewPromptware(extraUserHomeDir)

	writeSkillFixture(t,
		filepath.Join(extraUserHomeDir, "babavoss"),
		"---\nname: babavoss\n---\n# Baba VOSS\n\n> Shell skill stance.\n",
		nil,
		false,
	)

	got := promptware.Detail(emptyHome, "babavoss", contracts.ScopeHome)
	if got == nil || got.Slug != "babavoss" {
		t.Fatalf("expected global babavoss fallback, got %+v", got)
	}

	if missing := promptware.Detail(emptyHome, "nonexistent", contracts.ScopeHome); missing != nil {
		t.Fatalf("expected nil for missing non-babavoss skill, got %+v", missing)
	}
}
