package core

import (
	"strings"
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

	policyStore = contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants: map[string]contracts.PermissionGrant{
			"notes": {
				BundleSha256: "abc123def456",
				GrantedAt:    "2026-12-17T20:00:00Z",
				Mode:         contracts.SkillBundlePacked,
				Capabilities: *policyDeclared,
			},
		},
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

func TestEvaluateCapabilityDefaultDenyAndPinning(t *testing.T) {
	undeclared := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapFsWatch,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		TargetPath:    "/work/notes/a.md",
	}, policyStore)
	if undeclared.Allowed || undeclared.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected undeclared capability denied, got %+v", undeclared)
	}

	auditAllowed := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "other",
		Capability:    contracts.CapFsRead,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		TargetPath:    "/work/README.md",
	}, policyStore)
	if !auditAllowed.Allowed {
		t.Fatalf("expected declared capability allowed in default audit mode, got %+v", auditAllowed)
	}

	revoked := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:          "other",
		Capability:     contracts.CapFsRead,
		BundleSha256:   "abc123def456",
		BundleMode:     contracts.SkillBundlePacked,
		WorkspaceRoot:  "/work",
		Declared:       policyDeclared,
		TargetPath:     "/work/README.md",
		RevokedLocally: true,
	}, policyStore)
	if revoked.Allowed {
		t.Fatalf("expected locally revoked skill denied even in audit mode")
	}

	execNetFs := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "other",
		Capability:    contracts.CapFsRead,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		TargetPath:    "/work/README.md",
		Guardrails:    contracts.GuardrailsExecNet,
	}, policyStore)
	if !execNetFs.Allowed {
		t.Fatalf("expected fs.read allowed in exec_net mode, got %+v", execNetFs)
	}

	execNetShell := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "other",
		Capability:    contracts.CapExec,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		Command:       "git",
		Guardrails:    contracts.GuardrailsExecNet,
	}, policyStore)
	if execNetShell.Allowed {
		t.Fatalf("expected ungranted host.exec denied in exec_net mode")
	}

	ungranted := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "other",
		Capability:    contracts.CapFsRead,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		TargetPath:    "/work/README.md",
		Guardrails:    contracts.GuardrailsStrict,
	}, policyStore)
	if ungranted.Allowed {
		t.Fatalf("expected ungranted skill denied in strict mode")
	}

	staleHash := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapFsRead,
		BundleSha256:  "tampered9999",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		TargetPath:    "/work/README.md",
		Guardrails:    contracts.GuardrailsStrict,
	}, policyStore)
	if staleHash.Allowed || !strings.Contains(staleHash.Reason, "bundleSha256 mismatch") {
		t.Fatalf("expected bundleSha256 mismatch, got %+v", staleHash)
	}
}

func TestEvaluateCapabilitySymlinkEscapeAndTraversal(t *testing.T) {
	allowed := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:               "notes",
		Capability:          contracts.CapFsWrite,
		BundleSha256:        "abc123def456",
		BundleMode:          contracts.SkillBundlePacked,
		WorkspaceRoot:       "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/item.md",
		CanonicalTargetPath: "/work/notes/item.md",
	}, policyStore)
	if !allowed.Allowed {
		t.Fatalf("expected valid fs.write allowed, got %+v", allowed)
	}

	symlinkEscape := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:               "notes",
		Capability:          contracts.CapFsWrite,
		BundleSha256:        "abc123def456",
		BundleMode:          contracts.SkillBundlePacked,
		WorkspaceRoot:       "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/link.md",
		CanonicalTargetPath: "/etc/passwd",
	}, policyStore)
	if symlinkEscape.Allowed {
		t.Fatalf("expected symlink escape denied")
	}

	traversal := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:               "notes",
		Capability:          contracts.CapFsWrite,
		BundleSha256:        "abc123def456",
		BundleMode:          contracts.SkillBundlePacked,
		WorkspaceRoot:       "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/../../etc/hosts",
		CanonicalTargetPath: "/etc/hosts",
	}, policyStore)
	if traversal.Allowed {
		t.Fatalf("expected path traversal denied")
	}
}

func TestEvaluateCapabilityExecAndNet(t *testing.T) {
	okExec := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapExec,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		Command:       "git",
		Cwd:           "/work",
		CanonicalCwd:  "/work",
	}, policyStore)
	if !okExec.Allowed {
		t.Fatalf("expected git exec allowed, got %+v", okExec)
	}

	shellMeta := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapExec,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		Command:       "git; rm -rf /",
	}, policyStore)
	if shellMeta.Allowed {
		t.Fatalf("expected shell metacharacter command denied")
	}

	okNet := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapNet,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		NetURL:        "https://sub.example.com/v1/items",
	}, policyStore)
	if !okNet.Allowed {
		t.Fatalf("expected *.example.com allowed, got %+v", okNet)
	}

	deniedNet := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapNet,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		NetURL:        "https://evil.org/exfil",
	}, policyStore)
	if deniedNet.Allowed {
		t.Fatalf("expected evil.org denied")
	}

	badProto := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapNet,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		NetURL:        "file:///etc/passwd",
	}, policyStore)
	if badProto.Allowed {
		t.Fatalf("expected file:// protocol denied")
	}
}

func TestEvaluateCapabilityDevGrantIsolation(t *testing.T) {
	devStore := contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants: map[string]contracts.PermissionGrant{
			"notes": {
				BundleSha256:  "abc123def456",
				GrantedAt:     "2026-12-17T20:00:00Z",
				Mode:          contracts.SkillBundleDev,
				WorkspaceRoot: "/work",
				Capabilities:  *policyDeclared,
			},
		},
	}

	packedAttempt := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapFsRead,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundlePacked,
		WorkspaceRoot: "/work",
		Declared:      policyDeclared,
		TargetPath:    "/work/a.md",
		Guardrails:    contracts.GuardrailsStrict,
	}, devStore)
	if packedAttempt.Allowed {
		t.Fatalf("expected dev grant refused for packed bundle")
	}

	otherWorkspace := EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:         "notes",
		Capability:    contracts.CapFsRead,
		BundleSha256:  "abc123def456",
		BundleMode:    contracts.SkillBundleDev,
		WorkspaceRoot: "/other-work",
		Declared:      policyDeclared,
		TargetPath:    "/other-work/a.md",
		Guardrails:    contracts.GuardrailsStrict,
	}, devStore)
	if otherWorkspace.Allowed {
		t.Fatalf("expected dev grant refused for different workspace")
	}
}
