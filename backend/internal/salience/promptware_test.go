// Unit tests for the promptware filesystem scanner (project/home scopes, precedence, symlinks, and JSON parity).
package salience

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeSkillFixture(t *testing.T, dir, skillMD string, refs map[string]string, withBaba bool) {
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
	if withBaba {
		if err := os.WriteFile(filepath.Join(dir, "surface.json"), []byte(`{"schemaVersion":1,"name":"test"}`), 0o644); err != nil {
			t.Fatalf("write surface.json: %v", err)
		}
	}
}

func TestPromptwareWorkspacePrecedenceAndScopes(t *testing.T) {
	tmpHome := t.TempDir()
	t.Setenv("HOME", tmpHome)

	projectDir := filepath.Join(t.TempDir(), "my-repo")
	extraHomeDir := filepath.Join(t.TempDir(), "extra-home-skills")

	// 1. Project .agents/skills/shared wins over .claude/skills/shared and skills/shared and home.
	writeSkillFixture(t,
		filepath.Join(projectDir, ".agents", "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Agents\n\n> Agents root stance.\n",
		map[string]string{"ui.md": "# UI\n\n> UI stance.\n"},
		true,
	)
	writeSkillFixture(t,
		filepath.Join(projectDir, ".claude", "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Claude\n\n> Claude root stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(projectDir, "skills", "shared"),
		"---\nname: shared\n---\n# Shared From Skills\n",
		nil,
		false,
	)

	// 2. Project .claude/skills/claude-only and skills/proj-only.
	writeSkillFixture(t,
		filepath.Join(projectDir, ".claude", "skills", "claude-only"),
		"# Claude Only\n\n> Standing claude stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(projectDir, "skills", "proj-only"),
		"---\nname: Custom Slug\n---\n# Project Skill\n\n> Project stance.\n",
		nil,
		true,
	)

	// 3. Home skills: extraHomeDir, ~/.agents/skills, ~/.claude/skills.
	writeSkillFixture(t,
		filepath.Join(extraHomeDir, "home-dup"),
		"# Extra Home Wins\n\n> Extra home stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(tmpHome, ".agents", "skills", "home-dup"),
		"# Agents Home Loses\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(tmpHome, ".agents", "skills", "home-agents"),
		"# Home Agents\n\n> Home agents stance.\n",
		nil,
		false,
	)
	writeSkillFixture(t,
		filepath.Join(tmpHome, ".claude", "skills", "home-claude"),
		"# Home Claude\n\n> Home claude stance.\n",
		nil,
		false,
	)

	// ScopeAll includes project skills sorted before home skills.
	wsAll := ListPromptwareWorkspace(projectDir, extraHomeDir, ScopeAll)
	if wsAll.Title != "Skills" || wsAll.Project != "my-repo" {
		t.Fatalf("unexpected ScopeAll header: title=%q project=%q", wsAll.Title, wsAll.Project)
	}
	if len(wsAll.Skills) != 6 {
		t.Fatalf("expected 6 unique skills in ScopeAll, got %d: %+v", len(wsAll.Skills), wsAll.Skills)
	}

	// Verify ordering: project skills first (claude-only, custom-slug, shared), then home (home-agents, home-claude, home-dup).
	wantSlugs := []string{"claude-only", "custom-slug", "shared", "home-agents", "home-claude", "home-dup"}
	for i, want := range wantSlugs {
		if wsAll.Skills[i].Slug != want {
			t.Fatalf("wsAll.Skills[%d].Slug = %q, want %q", i, wsAll.Skills[i].Slug, want)
		}
	}

	// Verify precedence winner for "shared".
	sharedDetail := GetPromptwareSkillDetail(projectDir, "shared", extraHomeDir, ScopeAll)
	if sharedDetail == nil {
		t.Fatalf("expected shared detail")
	}
	if sharedDetail.Title != "Shared From Agents" || !sharedDetail.HasBaba || sharedDetail.Path != ".agents/skills/shared" {
		t.Fatalf("unexpected shared detail: title=%q hasBaba=%v path=%q", sharedDetail.Title, sharedDetail.HasBaba, sharedDetail.Path)
	}
	if len(sharedDetail.Files) != 2 || sharedDetail.Files[0].File != "SKILL.md" || sharedDetail.Files[1].File != "references/ui.md" {
		t.Fatalf("unexpected shared files: %+v", sharedDetail.Files)
	}

	// Verify extraHomeDir precedence winner for "home-dup".
	homeDupDetail := GetPromptwareSkillDetail(projectDir, "home-dup", extraHomeDir, ScopeHome)
	if homeDupDetail == nil || homeDupDetail.Title != "Extra Home Wins" {
		t.Fatalf("expected Extra Home Wins for home-dup, got %+v", homeDupDetail)
	}

	// Verify ScopeProject excludes home skills.
	wsProj := ListPromptwareWorkspace(projectDir, extraHomeDir, ScopeProject)
	if len(wsProj.Skills) != 3 {
		t.Fatalf("expected 3 project skills, got %d", len(wsProj.Skills))
	}
	for _, s := range wsProj.Skills {
		if s.Home {
			t.Fatalf("ScopeProject returned home skill: %+v", s)
		}
	}

	// Verify ScopeHome excludes project skills and formats home paths with ~.
	wsHome := ListPromptwareWorkspace(projectDir, extraHomeDir, ScopeHome)
	if wsHome.Title != "User skills" || wsHome.Project != "~" {
		t.Fatalf("unexpected ScopeHome header: title=%q project=%q", wsHome.Title, wsHome.Project)
	}
	if len(wsHome.Skills) != 3 {
		t.Fatalf("expected 3 home skills, got %d", len(wsHome.Skills))
	}
	for _, s := range wsHome.Skills {
		if !s.Home {
			t.Fatalf("ScopeHome returned non-home skill: %+v", s)
		}
		if s.Slug == "home-agents" && !strings.HasPrefix(s.Path, "~/.agents/skills/") {
			t.Fatalf("expected ~ prefix on home-agents path, got %q", s.Path)
		}
	}

	// Missing slug returns nil.
	if missing := GetPromptwareSkillDetail(projectDir, "does-not-exist", extraHomeDir, ScopeAll); missing != nil {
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

	// Symlinked skill directory under project/.agents/skills/linked -> skillDir works.
	projectDir := filepath.Join(tmp, "proj")
	agentsSkills := filepath.Join(projectDir, ".agents", "skills")
	if err := os.MkdirAll(agentsSkills, 0o755); err != nil {
		t.Fatalf("mkdir agentsSkills: %v", err)
	}
	if err := os.Symlink(skillDir, filepath.Join(agentsSkills, "linked")); err != nil {
		t.Fatalf("symlink skill dir: %v", err)
	}

	scanned := ScanPromptwareSkills(projectDir, "", ScopeProject)
	if _, ok := scanned["linked"]; !ok {
		t.Fatalf("expected symlinked skill 'linked' to be discovered, got %v", scanned)
	}
}

func TestEmptyWorkspaceJSONParity(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	emptyProject := t.TempDir()

	ws := ListPromptwareWorkspace(emptyProject, "", ScopeAll)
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
	emptyProject := t.TempDir()
	extraHomeDir := filepath.Join(t.TempDir(), "global-skills")

	writeSkillFixture(t,
		filepath.Join(extraHomeDir, "babavoss"),
		"---\nname: babavoss\n---\n# Baba VOSS\n\n> Shell skill stance.\n",
		nil,
		false,
	)

	got := GetPromptwareSkillDetail(emptyProject, "babavoss", extraHomeDir, ScopeProject)
	if got == nil || got.Slug != "babavoss" {
		t.Fatalf("expected global babavoss fallback, got %+v", got)
	}

	if missing := GetPromptwareSkillDetail(emptyProject, "nonexistent", extraHomeDir, ScopeProject); missing != nil {
		t.Fatalf("expected nil for missing non-babavoss skill, got %+v", missing)
	}
}
