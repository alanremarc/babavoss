package core

import (
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var (
	policyDeclared = &contracts.CapabilityDeclarations{
		FsRead:  &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/**"}},
		FsWrite: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/notes/**"}},
		Exec:    &contracts.ExecCapabilityScope{Commands: []string{"git"}, Cwd: []string{"$WORKSPACE"}},
		Net:     &contracts.NetCapabilityScope{Hosts: []string{"api.github.com", "*.example.com"}},
	}
)

func TestNormalizeAndMatchesPathPattern(t *testing.T) {
	if got := NormalizeWorkspacePath("/work/a/../b/./c.txt"); got != "/work/b/c.txt" {
		t.Fatalf("NormalizeWorkspacePath = %q, want /work/b/c.txt", got)
	}
	if !MatchesPathPattern("/work/notes/today.md", "$WORKSPACE/notes/**", "/work") {
		t.Fatalf("expected nested note path to match")
	}
	if !MatchesPathPattern("/work/notes", "$WORKSPACE/notes/**", "/work") {
		t.Fatalf("expected directory root itself to match /** pattern")
	}
	if MatchesPathPattern("/work/secret.env", "$WORKSPACE/notes/**", "/work") {
		t.Fatalf("expected secret.env outside notes/ not to match")
	}
	if !MatchesPathPattern("/work/notes/2026/a.md", "$WORKSPACE/**/*.md", "/work") {
		t.Fatalf("expected doublestar **/*.md pattern to match")
	}
	if MatchesPathPattern("/work/notes/2026/a.txt", "$WORKSPACE/**/*.md", "/work") {
		t.Fatalf("expected non-.md file not to match **/*.md")
	}
}

func TestEvaluateCapabilityDeclaredOnly(t *testing.T) {
	undeclared := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapFsWatch,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		TargetPath:    "/work/notes/a.md",
	})
	if undeclared.Allowed || undeclared.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected undeclared capability denied, got %+v", undeclared)
	}

	declared := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "other",
		Capability:    contracts.CapFsRead,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		TargetPath:    "/work/README.md",
	})
	if !declared.Allowed {
		t.Fatalf("expected declared capability allowed, got %+v", declared)
	}

}

func TestEvaluateCapabilitySymlinkEscapeAndTraversal(t *testing.T) {
	allowed := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:               "notes",
		Capability:          contracts.CapFsWrite,
		WorkspaceRoot:       "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/item.md",
		CanonicalTargetPath: "/work/notes/item.md",
	})
	if !allowed.Allowed {
		t.Fatalf("expected valid fs.write allowed, got %+v", allowed)
	}

	symlinkEscape := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:               "notes",
		Capability:          contracts.CapFsWrite,
		WorkspaceRoot:       "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/link.md",
		CanonicalTargetPath: "/etc/passwd",
	})
	if symlinkEscape.Allowed {
		t.Fatalf("expected symlink escape denied")
	}

	traversal := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:               "notes",
		Capability:          contracts.CapFsWrite,
		WorkspaceRoot:       "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/../../etc/hosts",
		CanonicalTargetPath: "/etc/hosts",
	})
	if traversal.Allowed {
		t.Fatalf("expected path traversal denied")
	}
}

func TestEvaluateCapabilityExecAndNet(t *testing.T) {
	okExec := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapExec,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		Command:       "git",
		Cwd:           "/work",
		CanonicalCwd:  "/work",
	})
	if !okExec.Allowed {
		t.Fatalf("expected git exec allowed, got %+v", okExec)
	}

	shellMeta := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapExec,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		Command:       "git; rm -rf /",
	})
	if shellMeta.Allowed {
		t.Fatalf("expected shell metacharacter command denied")
	}

	okNet := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapNet,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		NetURL:        "https://sub.example.com/v1/items",
	})
	if !okNet.Allowed {
		t.Fatalf("expected *.example.com allowed, got %+v", okNet)
	}

	deniedNet := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapNet,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		NetURL:        "https://evil.org/exfil",
	})
	if deniedNet.Allowed {
		t.Fatalf("expected evil.org denied")
	}

	badProto := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapNet,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		NetURL:        "file:///etc/passwd",
	})
	if badProto.Allowed {
		t.Fatalf("expected file:// protocol denied")
	}
}
