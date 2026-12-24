// Tests for declared paths, declared calls, and call targets without secrets.
package domain

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestCheckDeclaredPath(t *testing.T) {
	paths := &DeclaredPaths{
		Read:  []string{"notes/**", "docs", "**/*.md", "{a,b}/x.json", "./src/*.go"},
		Write: []string{"."},
	}
	for _, good := range []string{
		"notes", "notes/today.txt", "notes/2026/a.txt", "docs", "docs/deep/a.txt", "top.md", "x/y/z.md", "a/x.json", "b/x.json",
		"./notes/a", "notes/../docs/a", "src/main.go",
	} {
		if err := CheckDeclaredPath(paths, CallFsRead, good); err != nil {
			t.Errorf("%q: %v", good, err)
		}
	}
	for _, bad := range []string{
		"", ".", "secret.env", "docs2/a", "c/x.json", "src/deep/main.go", "..", "../top.md", "notes/../../top.md", "/etc/top.md",
		"/notes/a", `notes\a`, `..\top.md`, "notes/a\x00.md",
	} {
		if err := CheckDeclaredPath(paths, CallFsRead, bad); !errors.Is(err, ErrNotDeclared) {
			t.Errorf("%q must not be declared, got %v", bad, err)
		}
	}

	if err := CheckDeclaredPath(paths, CallFsWrite, "any/file"); err != nil {
		t.Errorf(`"." covers the whole workdir: %v`, err)
	}
	if err := CheckDeclaredPath(paths, CallFsWrite, "../file"); !errors.Is(err, ErrNotDeclared) {
		t.Errorf(`"." must not lead out of the workdir: %v`, err)
	}
	for name, err := range map[string]error{
		"no watch globs": CheckDeclaredPath(paths, CallFsWatch, "notes/a"),
		"nothing at all": CheckDeclaredPath(nil, CallFsRead, "notes/a"),
		"escaping glob":  CheckDeclaredPath(&DeclaredPaths{Read: []string{"../**", "/**"}}, CallFsRead, "../a"),
		"not a fs call":  CheckDeclaredPath(paths, CallExec, "notes/a"),
	} {
		if !errors.Is(err, ErrNotDeclared) {
			t.Errorf("%s: got %v", name, err)
		}
	}
}

func TestMatchCallDecl(t *testing.T) {
	decls := []HostCallDecl{{Call: CallNet, Label: "Post"}, {Call: CallExec, Label: "Post", Sensitive: true}}
	if decl, unnamed := MatchCallDecl(decls, CallExec, "Post"); unnamed || decl != &decls[1] {
		t.Fatalf("got %+v, %v", decl, unnamed)
	}
	for _, c := range []struct {
		call  HostCallName
		label string
	}{{CallExec, "Other"}, {CallFsRead, "Post"}, {CallExec, ""}} {
		if decl, unnamed := MatchCallDecl(decls, c.call, c.label); !unnamed || decl != nil {
			t.Errorf("%+v must be unnamed, got %+v", c, decl)
		}
	}
}

func TestSummarizeCallTarget(t *testing.T) {
	for _, c := range []struct {
		name      string
		call      HostCallName
		params    string
		sensitive bool
		want      string
	}{
		{"path", CallFsRead, `{"path":"notes/a.md"}`, false, "notes/a.md"},
		{"sensitive path", CallFsWrite, `{"path":"/home/me/diary.md","content":"x"}`, true, "(path hidden)"},
		{"exec", CallExec, `{"command":"glab","args":["mr","note","42","-m","hi"]}`, false, "glab mr note 42 -m hi"},
		{"sensitive exec", CallExec, `{"command":"glab","args":["mr"]}`, true, "glab (arguments hidden)"},
		{"sensitive exec alone", CallExec, `{"command":"glab"}`, true, "glab"},
		{"sensitive exec in one string", CallExec, `{"command":"curl -u me:pw"}`, true, "curl (arguments hidden)"},
		{"token flag", CallExec, `{"command":"cli","args":["--token","abc123","go"]}`, false, "cli --token ••• go"},
		{"inline flag with spaces", CallExec, `{"command":"cli","args":["--password=a b c"]}`, false, "cli --password=•••"},
		{"header", CallExec, `{"command":"curl","args":["-H","X-Any: abc123","u"]}`, false, "curl -H ••• u"},
		{"flag without a value", CallExec, `{"command":"cli","args":["--token","--json"]}`, false, "cli --token --json"},
		{"net", CallNet, `{"url":"https://x.io/a?page=2#top","method":"post"}`, false, "POST https://x.io/a?page=2"},
		{"sensitive net", CallNet, `{"url":"https://me:pw@x.io/a?page=2#top"}`, true, "GET https://x.io/a"},
		{"credentials in a url", CallNet, `{"url":"https://me:pw@x.io/a?token=abc123&page=2"}`, false, "GET https://x.io/a?token=•••&page=2"},
		{"sensitive bad url", CallNet, `{"url":"https://me:pw@%zz?q=1"}`, true, "GET (URL hidden)"},
		{"bad params", CallNet, `{"url":5`, false, "(unreadable parameters)"},
		{"unknown call", "host.gpu", `{"secret":1}`, false, ""},
	} {
		if got := SummarizeCallTarget(c.call, json.RawMessage(c.params), c.sensitive); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}

	long := SummarizeCallTarget(CallFsRead, json.RawMessage(`{"path":"`+strings.Repeat("é", 5000)+`"}`), false)
	if n := len([]rune(long)); n != maxCallTargetRunes || !strings.HasSuffix(long, "…") {
		t.Fatalf("expected a cut target, got %d characters", n)
	}
}

func TestSummarizeCallFailure(t *testing.T) {
	if got := SummarizeCallFailure("open /home/me/diary.md: denied", true); got != "details hidden" {
		t.Errorf("got %q", got)
	}
	if got := SummarizeCallFailure("login\nfailed for password=hunter2", false); got != "login failed for password=•••" {
		t.Errorf("got %q", got)
	}
}

func TestRedactCredentials(t *testing.T) {
	for _, secret := range []string{
		"ghp_abcdefghijklmnop1234", "glpat-abcdefghij1234", "sk-abcdefghijklmnop1234", "AKIAABCDEFGHIJKLMNOP",
		"eyJhbGciOiJI.eyJzdWIiOiIx.SflKxwRJSM", "Bearer abcdefgh12345",
	} {
		if got := redactCredentials("before " + secret + " after"); strings.Contains(got, secret) || !strings.HasSuffix(got, " after") {
			t.Errorf("%q was not hidden: %q", secret, got)
		}
	}
	for _, plain := range []string{"git commit -m tokenizer", "src/passwords.md", "gh pr view 42"} {
		if got := redactCredentials(plain); got != plain {
			t.Errorf("%q must stay readable, got %q", plain, got)
		}
	}
}
