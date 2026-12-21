package core

import (
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var (
	policyDeclared = &contracts.CapabilityDeclarations{
		FsRead:  &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/**"}},
		FsWrite: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/notes/**"}},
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

func TestEvaluateCapabilityExecAndNetNeedNoDeclaration(t *testing.T) {
	exec := func(command string) contracts.CapabilityDecision {
		return EvaluateCapability(contracts.CapabilityEvalRequest{Capability: contracts.CapExec, Command: command})
	}
	net := func(url string) contracts.CapabilityDecision {
		return EvaluateCapability(contracts.CapabilityEvalRequest{Capability: contracts.CapNet, NetURL: url})
	}
	if got := exec("git"); !got.Allowed {
		t.Fatalf("an undeclared command must run, got %+v", got)
	}
	if got := net("https://api.example.com/v1/items"); !got.Allowed {
		t.Fatalf("an undeclared host must be reachable, got %+v", got)
	}
	for name, got := range map[string]contracts.CapabilityDecision{
		"shell string": exec("git; ls"), "no command": exec(" "), "no url": net(""), "file url": net("file:///etc/passwd"),
	} {
		if got.Allowed || got.Code != contracts.E_INVALID_REQUEST {
			t.Fatalf("%s: got %+v, want E_INVALID_REQUEST", name, got)
		}
	}
}
