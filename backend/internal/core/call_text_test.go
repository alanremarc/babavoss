// Tests for readable call targets without credentials.
package core

import (
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestCallTargets(t *testing.T) {
	named := contracts.NamedCall{Label: "Post", Kind: contracts.CallKindSend}
	sensitive := contracts.NamedCall{Label: "Post", Sensitive: true}
	none := contracts.NamedCall{}

	for name, pair := range map[string][2]string{
		"named exec":           {ExecTarget("glab", []string{"mr", "note", "42", "-m", "hi"}, named), "glab mr note 42 -m hi"},
		"unnamed exec":         {ExecTarget("glab", []string{"mr", "note", "42", "-m", "hi"}, none), "glab mr note …"},
		"sensitive exec":       {ExecTarget("glab", []string{"mr", "note"}, sensitive), "glab (arguments hidden)"},
		"named net":            {NetTarget("post", "https://x.io/a?page=2", named), "POST https://x.io/a?page=2"},
		"unnamed net":          {NetTarget("", "https://x.io/a?page=2", none), "GET https://x.io/a"},
		"sensitive net":        {NetTarget("GET", "https://x.io/a?page=2", sensitive), "GET https://x.io/a"},
		"sensitive path":       {PathTarget("/home/me/diary.md", sensitive), "(path hidden)"},
		"token flag":           {ExecTarget("cli", []string{"--token", "abc123", "go"}, named), "cli --token ••• go"},
		"token flag inline":    {ExecTarget("cli", []string{"--api-key=abc123"}, named), "cli --api-key=•••"},
		"header argument":      {ExecTarget("curl", []string{"-H", "X-Any: abc123", "u"}, named), "curl -H ••• u"},
		"credential in a url":  {NetTarget("GET", "https://me:pw@x.io/a?token=abc123&page=2", named), "GET https://x.io/a?token=•••&page=2"},
		"flag without a value": {ExecTarget("cli", []string{"--token", "--json"}, named), "cli --token --json"},
	} {
		if pair[0] != pair[1] {
			t.Errorf("%s: got %q, want %q", name, pair[0], pair[1])
		}
	}

	long := ExecTarget("echo", []string{strings.Repeat("a", 5000)}, named)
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
	if got := CallFailureReason("login failed for password=hunter2", contracts.NamedCall{}); strings.Contains(got, "hunter2") {
		t.Errorf("reason leaks a credential: %q", got)
	}
}
