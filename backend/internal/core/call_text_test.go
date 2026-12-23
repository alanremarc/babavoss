// Tests for readable call targets without credentials.
package core

import (
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestCallTargets(t *testing.T) {
	labelled := contracts.CallLabel{Label: "Post", Kind: contracts.CallKindSend}
	sensitive := contracts.CallLabel{Label: "Post", Sensitive: true}
	none := contracts.CallLabel{}

	for name, pair := range map[string][2]string{
		"labelled exec":        {ExecTarget("glab", []string{"mr", "note", "42", "-m", "hi"}, labelled), "glab mr note 42 -m hi"},
		"unlabelled exec":      {ExecTarget("glab", []string{"mr", "note", "42", "-m", "hi"}, none), "glab mr note …"},
		"sensitive exec":       {ExecTarget("glab", []string{"mr", "note"}, sensitive), "glab (arguments hidden)"},
		"labelled net":         {NetTarget("post", "https://x.io/a?page=2", labelled), "POST https://x.io/a?page=2"},
		"unlabelled net":       {NetTarget("", "https://x.io/a?page=2", none), "GET https://x.io/a"},
		"sensitive net":        {NetTarget("GET", "https://x.io/a?page=2", sensitive), "GET https://x.io/a"},
		"sensitive path":       {PathTarget("/home/me/diary.md", sensitive), "(path hidden)"},
		"token flag":           {ExecTarget("cli", []string{"--token", "abc123", "go"}, labelled), "cli --token ••• go"},
		"token flag inline":    {ExecTarget("cli", []string{"--api-key=abc123"}, labelled), "cli --api-key=•••"},
		"header argument":      {ExecTarget("curl", []string{"-H", "X-Any: abc123", "u"}, labelled), "curl -H ••• u"},
		"credential in a url":  {NetTarget("GET", "https://me:pw@x.io/a?token=abc123&page=2", labelled), "GET https://x.io/a?token=•••&page=2"},
		"flag without a value": {ExecTarget("cli", []string{"--token", "--json"}, labelled), "cli --token --json"},
	} {
		if pair[0] != pair[1] {
			t.Errorf("%s: got %q, want %q", name, pair[0], pair[1])
		}
	}

	long := ExecTarget("echo", []string{strings.Repeat("a", 5000)}, labelled)
	if n := len([]rune(long)); n > maxCallTargetRunes || !strings.HasSuffix(long, "…") {
		t.Fatalf("expected a truncated target, got %d runes", n)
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
	if got := CallFailureReason("login failed for password=hunter2", contracts.CallLabel{}); strings.Contains(got, "hunter2") {
		t.Errorf("reason leaks a credential: %q", got)
	}
}
