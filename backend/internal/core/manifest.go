// Pure check of blueprint.json, the manifest of a skill with a blueprint.
package core

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ManifestValidationResult is the outcome of validating a raw blueprint.json document.
type ManifestValidationResult struct {
	OK       bool
	Manifest *contracts.BlueprintManifest
	Errors   []string
}

func asMap(value any) (map[string]any, bool) {
	m, ok := value.(map[string]any)
	return m, ok && m != nil
}

func asStringSlice(value any) ([]string, bool) {
	switch v := value.(type) {
	case []string:
		out := make([]string, len(v))
		for i, item := range v {
			if len(item) == 0 {
				return nil, false
			}
			out[i] = item
		}
		return out, true
	case []any:
		out := make([]string, len(v))
		for i, item := range v {
			s, ok := item.(string)
			if !ok || len(s) == 0 {
				return nil, false
			}
			out[i] = s
		}
		return out, true
	default:
		return nil, false
	}
}

func isSchemaVersionOne(value any) bool {
	switch v := value.(type) {
	case int:
		return v == 1
	case int64:
		return v == 1
	case float64:
		return !math.IsNaN(v) && v == 1
	case json.Number:
		n, err := v.Int64()
		return err == nil && n == 1
	default:
		return false
	}
}

// declaredPaths reads the "paths" key: the globs a blueprint may read, write, and watch.
func declaredPaths(raw any, errors *[]string) *contracts.DeclaredPaths {
	rawMap, ok := asMap(raw)
	if !ok {
		*errors = append(*errors, "paths must be an object")
		return nil
	}

	keys := make([]string, 0, len(rawMap))
	for k := range rawMap {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	out := &contracts.DeclaredPaths{}
	fields := map[string]*[]string{"read": &out.Read, "write": &out.Write, "watch": &out.Watch}
	for _, key := range keys {
		field, known := fields[key]
		if !known {
			*errors = append(*errors, fmt.Sprintf("paths has no key %q: it takes read, write, and watch", key))
			continue
		}
		globs, ok := asStringSlice(rawMap[key])
		if !ok || len(globs) == 0 {
			*errors = append(*errors, fmt.Sprintf("paths.%s must be a non-empty array of path globs", key))
			continue
		}
		*field = globs
	}

	return out
}

// validateManifest validates a decoded JSON value as a BlueprintManifest.
func validateManifest(raw any) ManifestValidationResult {
	obj, ok := asMap(raw)
	if !ok {
		return ManifestValidationResult{
			OK:     false,
			Errors: []string{"manifest must be a JSON object"},
		}
	}

	var errors []string

	if !isSchemaVersionOne(obj["schemaVersion"]) {
		errors = append(errors, "schemaVersion must be 1")
	}

	name, _ := obj["name"].(string)
	if !slugRe.MatchString(name) {
		errors = append(errors, "name must be a lowercase slug matching /^[a-z0-9][a-z0-9-]{0,62}$/")
	}

	version, versionOk := obj["version"].(string)
	if !versionOk || strings.TrimSpace(version) == "" {
		errors = append(errors, "version must be a non-empty string")
	}

	description, descOk := obj["description"].(string)
	if !descOk || strings.TrimSpace(description) == "" {
		errors = append(errors, "description must be a non-empty string")
	}

	entry, entryOk := obj["entry"].(string)
	if !entryOk || strings.TrimSpace(entry) == "" {
		errors = append(errors, "entry must be a non-empty string")
	}

	var uiVal string
	if uiRaw, hasUI := obj["ui"]; hasUI {
		s, ok := uiRaw.(string)
		if !ok || strings.TrimSpace(s) == "" {
			errors = append(errors, "ui must be a non-empty string when provided")
		} else {
			uiVal = s
		}
	}

	var settingsVal bool
	if settingsRaw, hasSettings := obj["settings"]; hasSettings {
		b, ok := settingsRaw.(bool)
		if !ok {
			errors = append(errors, "settings must be a boolean when provided")
		} else {
			settingsVal = b
		}
	}

	dist, distOk := obj["dist"].(string)
	if !distOk || strings.TrimSpace(dist) == "" {
		errors = append(errors, "dist must be a non-empty string")
	}

	var coopCoepVal *bool
	if ccRaw, hasCC := obj["coopCoep"]; hasCC {
		b, ok := ccRaw.(bool)
		if !ok {
			errors = append(errors, "coopCoep must be a boolean when provided")
		} else {
			coopCoepVal = &b
		}
	}

	var paths *contracts.DeclaredPaths
	if raw, declared := obj["paths"]; declared {
		paths = declaredPaths(raw, &errors)
	}

	if len(errors) > 0 {
		return ManifestValidationResult{OK: false, Errors: errors}
	}

	manifest := &contracts.BlueprintManifest{
		SchemaVersion: 1,
		Name:          name,
		Version:       version,
		Description:   description,
		Entry:         entry,
		UI:            uiVal,
		Settings:      settingsVal,
		Dist:          dist,
		CoopCoep:      coopCoepVal,
		Paths:         paths,
	}

	return ManifestValidationResult{OK: true, Manifest: manifest}
}

// ValidateManifestJSON unmarshals raw JSON bytes and validates them as a BlueprintManifest.
func ValidateManifestJSON(data []byte) ManifestValidationResult {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return ManifestValidationResult{
			OK:     false,
			Errors: []string{"manifest must be valid JSON: " + err.Error()},
		}
	}
	return validateManifest(raw)
}
