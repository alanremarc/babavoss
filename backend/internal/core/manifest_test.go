// Tests for reading blueprint.json.
package core

import (
	"slices"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestValidateManifest(t *testing.T) {
	valid := validateManifest(map[string]any{
		"schemaVersion": 1,
		"name":          "notes",
		"version":       "0.1.0",
		"description":   "Stateful notes",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
		"coopCoep":      true,
		"paths":         map[string]any{"write": []any{"$BABA_HOME/notes/**"}},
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
	if got := valid.Manifest.Paths.For(contracts.CallFsWrite); !slices.Equal(got, []string{"$BABA_HOME/notes/**"}) {
		t.Fatalf("paths to write = %v", got)
	}
	if got := valid.Manifest.Paths.For(contracts.CallFsRead); got != nil {
		t.Fatalf("paths to read = %v, want none", got)
	}

	invalid := validateManifest(map[string]any{
		"schemaVersion": 2,
		"name":          "Bad_Name",
		"version":       "",
		"description":   "",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
		"paths":         map[string]any{"host.exec": []any{"git"}, "read": []any{}},
	})
	if invalid.OK {
		t.Fatalf("expected invalid manifest to fail")
	}
	if len(invalid.Errors) != 6 {
		t.Fatalf("expected 6 errors, got %d: %v", len(invalid.Errors), invalid.Errors)
	}

	nonObj := validateManifest([]any{"not", "an", "object"})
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
		"paths": { "read": ["$BABA_HOME/**"] }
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
	if len(res.Manifest.Paths.Read) != 1 {
		t.Fatalf("expected one path to read")
	}
}
