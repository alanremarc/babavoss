package core

import "testing"

func TestValidateManifest(t *testing.T) {
	valid := ValidateManifest(map[string]any{
		"schemaVersion": 1,
		"name":          "notes",
		"version":       "0.1.0",
		"description":   "Stateful notes",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
		"coopCoep":      true,
		"capabilities": map[string]any{
			"host.fs.write": map[string]any{"paths": []any{"$BABA_HOME/notes/**"}},
			"host.exec":     map[string]any{"commands": []any{"git"}, "cwd": []any{"$BABA_HOME"}},
			"host.net":      map[string]any{"hosts": []any{"api.github.com"}},
		},
	})
	if !valid.OK {
		t.Fatalf("expected valid manifest, got errors: %v", valid.Errors)
	}
	if valid.Manifest == nil {
		t.Fatalf("expected non-nil manifest")
	}
	if valid.Manifest.CoopCoep == nil || !*valid.Manifest.CoopCoep {
		t.Fatalf("expected coopCoep=true")
	}
	if valid.Manifest.Capabilities == nil || valid.Manifest.Capabilities.FsWrite == nil {
		t.Fatalf("expected host.fs.write capability")
	}
	if len(valid.Manifest.Capabilities.FsWrite.Paths) != 1 || valid.Manifest.Capabilities.FsWrite.Paths[0] != "$BABA_HOME/notes/**" {
		t.Fatalf("unexpected FsWrite paths: %v", valid.Manifest.Capabilities.FsWrite.Paths)
	}

	invalid := ValidateManifest(map[string]any{
		"schemaVersion": 2,
		"name":          "Bad_Name",
		"version":       "",
		"description":   "",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
		"capabilities": map[string]any{
			"host.magic": map[string]any{},
		},
	})
	if invalid.OK {
		t.Fatalf("expected invalid manifest to fail")
	}
	if len(invalid.Errors) < 4 {
		t.Fatalf("expected at least 4 errors, got %d: %v", len(invalid.Errors), invalid.Errors)
	}

	nonObj := ValidateManifest([]any{"not", "an", "object"})
	if nonObj.OK || len(nonObj.Errors) != 1 {
		t.Fatalf("expected non-object rejection, got %+v", nonObj)
	}
}

func TestValidateManifestJSON(t *testing.T) {
	raw := []byte(`{
		"schemaVersion": 1,
		"name": "board",
		"version": "1.0.0",
		"description": "Kanban board",
		"entry": "./blueprint.ts",
		"ui": "./ui/app.tsx",
		"settings": true,
		"dist": "./dist",
		"capabilities": {
			"host.fs.read": { "paths": ["$BABA_HOME/**"] }
		}
	}`)
	res := ValidateManifestJSON(raw)
	if !res.OK || res.Manifest == nil {
		t.Fatalf("expected valid JSON manifest, got %+v", res)
	}
	if res.Manifest.UI != "./ui/app.tsx" {
		t.Fatalf("expected ui './ui/app.tsx', got %q", res.Manifest.UI)
	}
	if !res.Manifest.Settings {
		t.Fatalf("expected settings=true")
	}
	badSettings := ValidateManifestJSON([]byte(`{
		"schemaVersion": 1,
		"name": "board",
		"version": "1.0.0",
		"description": "Kanban board",
		"entry": "./blueprint.ts",
		"settings": "yes",
		"dist": "./dist"
	}`))
	if badSettings.OK {
		t.Fatalf("expected non-boolean settings field to fail validation")
	}
	if res.Manifest.Capabilities.FsRead == nil {
		t.Fatalf("expected host.fs.read capability")
	}
}

func TestParseHostHeaderAndSlug(t *testing.T) {
	if !IsValidSlug("p-a1b2") || IsValidSlug("Bad_Slug") || IsValidSlug("-lead") {
		t.Fatalf("unexpected IsValidSlug behavior")
	}

	cases := []struct {
		header string
		want   ParsedHostRoute
	}{
		{"", ParsedHostRoute{Kind: HostRouteStudio}},
		{"localhost:7777", ParsedHostRoute{Kind: HostRouteStudio}},
		{"127.0.0.1:7777", ParsedHostRoute{Kind: HostRouteStudio}},
		{"[::1]:7777", ParsedHostRoute{Kind: HostRouteStudio}},
		{"board.p-a1b2.localhost:7777", ParsedHostRoute{Kind: HostRouteBaba, Skill: "board", BabaID: "p-a1b2"}},
		{"BOARD.P-A1B2.LOCALHOST:7777", ParsedHostRoute{Kind: HostRouteBaba, Skill: "board", BabaID: "p-a1b2"}},
		{"a.b.c.localhost:7777", ParsedHostRoute{Kind: HostRouteInvalid, Host: "a.b.c.localhost"}},
		{"example.com:80", ParsedHostRoute{Kind: HostRouteInvalid, Host: "example.com"}},
	}

	for _, tc := range cases {
		got := ParseHostHeader(tc.header)
		if got != tc.want {
			t.Errorf("ParseHostHeader(%q) = %+v, want %+v", tc.header, got, tc.want)
		}
	}
}
