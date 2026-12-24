// Tests for the check of a host call.
package core

import (
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var (
	policyDeclared = &contracts.DeclaredPaths{
		Read:  []string{"$BABA_FOLDER/**"},
		Write: []string{"$BABA_FOLDER/notes/**"},
	}
)

func TestMatchesPathPattern(t *testing.T) {
	if !matchesPathPattern("/work/notes/today.md", "$BABA_FOLDER/notes/**", "/work") {
		t.Fatalf("expected nested note path to match")
	}
	if !matchesPathPattern("/work/notes", "$BABA_FOLDER/notes/**", "/work") {
		t.Fatalf("expected directory root itself to match /** pattern")
	}
	if matchesPathPattern("/work/secret.env", "$BABA_FOLDER/notes/**", "/work") {
		t.Fatalf("expected secret.env outside notes/ not to match")
	}
	if !matchesPathPattern("/work/notes/2026/a.md", "$BABA_FOLDER/**/*.md", "/work") {
		t.Fatalf("expected doublestar **/*.md pattern to match")
	}
	if matchesPathPattern("/work/notes/2026/a.txt", "$BABA_FOLDER/**/*.md", "/work") {
		t.Fatalf("expected non-.md file not to match **/*.md")
	}
}

func TestCheckCallDeclaredOnly(t *testing.T) {
	undeclared := CheckCall(contracts.CallCheck{
		Tool:       "notes",
		Call:       contracts.CallFsWatch,
		Folder:     "/work",
		Declared:   policyDeclared,
		TargetPath: "/work/notes/a.md",
	})
	if undeclared.Allowed || undeclared.Code != contracts.E_NOT_DECLARED {
		t.Fatalf("expected a call without declared paths to be denied, got %+v", undeclared)
	}

	declared := CheckCall(contracts.CallCheck{
		Tool:       "other",
		Call:       contracts.CallFsRead,
		Folder:     "/work",
		Declared:   policyDeclared,
		TargetPath: "/work/README.md",
	})
	if !declared.Allowed {
		t.Fatalf("expected a declared path to be allowed, got %+v", declared)
	}

}

func TestCheckCallSymlinkEscapeAndTraversal(t *testing.T) {
	allowed := CheckCall(contracts.CallCheck{
		Tool:                "notes",
		Call:                contracts.CallFsWrite,
		Folder:              "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/item.md",
		CanonicalTargetPath: "/work/notes/item.md",
	})
	if !allowed.Allowed {
		t.Fatalf("expected valid fs.write allowed, got %+v", allowed)
	}

	symlinkEscape := CheckCall(contracts.CallCheck{
		Tool:                "notes",
		Call:                contracts.CallFsWrite,
		Folder:              "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/link.md",
		CanonicalTargetPath: "/etc/passwd",
	})
	if symlinkEscape.Allowed {
		t.Fatalf("expected symlink escape denied")
	}

	traversal := CheckCall(contracts.CallCheck{
		Tool:                "notes",
		Call:                contracts.CallFsWrite,
		Folder:              "/work",
		Declared:            policyDeclared,
		TargetPath:          "/work/notes/../../etc/hosts",
		CanonicalTargetPath: "/etc/hosts",
	})
	if traversal.Allowed {
		t.Fatalf("expected path traversal denied")
	}
}

func TestCheckCallExecAndNetNeedNoDeclaration(t *testing.T) {
	exec := func(command string) contracts.CallVerdict {
		return CheckCall(contracts.CallCheck{Call: contracts.CallExec, Command: command})
	}
	net := func(url string) contracts.CallVerdict {
		return CheckCall(contracts.CallCheck{Call: contracts.CallNet, NetURL: url})
	}
	if got := exec("git"); !got.Allowed {
		t.Fatalf("an undeclared command must run, got %+v", got)
	}
	if got := net("https://api.example.com/v1/items"); !got.Allowed {
		t.Fatalf("an undeclared host must be reachable, got %+v", got)
	}
	for name, got := range map[string]contracts.CallVerdict{
		"shell string": exec("git; ls"), "no command": exec(" "), "no url": net(""), "file url": net("file:///etc/passwd"),
	} {
		if got.Allowed || got.Code != contracts.E_INVALID_REQUEST {
			t.Fatalf("%s: got %+v, want E_INVALID_REQUEST", name, got)
		}
	}
}
