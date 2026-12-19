// Package core implements Layer 1 pure domain logic with zero filesystem or network I/O.
package core

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ManifestValidationResult is the outcome of validating a raw surface.json document.
type ManifestValidationResult struct {
	OK       bool                       `json:"ok"`
	Manifest *contracts.SurfaceManifest `json:"manifest,omitempty"`
	Errors   []string                   `json:"errors,omitempty"`
}

// HostRouteKind classifies a parsed HTTP Host header.
type HostRouteKind string

const (
	HostRouteStudio  HostRouteKind = "studio"
	HostRouteTask    HostRouteKind = "task"
	HostRouteInvalid HostRouteKind = "invalid"
)

// ParsedHostRoute is the result of parsing a Host header into studio, task, or invalid.
type ParsedHostRoute struct {
	Kind   HostRouteKind `json:"kind"`
	Skill  string        `json:"skill,omitempty"`
	TaskID string        `json:"taskId,omitempty"`
	Host   string        `json:"host,omitempty"`
}

var (
	slugRe         = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,62}$`)
	trailingPortRe = regexp.MustCompile(`:\d+$`)
)

// IsValidSlug reports whether value is a valid lowercase skill or taskId slug.
func IsValidSlug(value string) bool {
	return slugRe.MatchString(value)
}

// SingletonTaskID derives the deterministic singleton taskId for a (projectDir, skill) pair.
func SingletonTaskID(projectDir, skill string) string {
	cleanDir := strings.TrimSpace(projectDir)
	if len(cleanDir) > 1 {
		cleanDir = strings.TrimRight(cleanDir, "/")
		if cleanDir == "" {
			cleanDir = "/"
		}
	}
	sum := sha256.Sum256([]byte(cleanDir))
	hash8 := hex.EncodeToString(sum[:4])

	base := strings.ToLower(strings.TrimSpace(skill))
	if len(base) > 54 {
		base = base[:54]
	}
	base = strings.TrimRight(base, "-")
	if base == "" || !IsValidSlug(base) {
		base = "p"
	}

	return base + "-" + hash8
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

func validateCapabilities(raw any, present bool, errors *[]string) *contracts.CapabilityDeclarations {
	if !present {
		return nil
	}
	rawMap, ok := asMap(raw)
	if !ok {
		*errors = append(*errors, "capabilities must be an object")
		return nil
	}

	keys := make([]string, 0, len(rawMap))
	for k := range rawMap {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	out := &contracts.CapabilityDeclarations{}

	for _, key := range keys {
		scopeRaw := rawMap[key]
		if !contracts.IsValidCapabilityName(key) {
			*errors = append(*errors, fmt.Sprintf("unknown capability: %s", key))
			continue
		}
		capName := contracts.CapabilityName(key)
		scope, ok := asMap(scopeRaw)
		if !ok {
			*errors = append(*errors, fmt.Sprintf("capability %s scope must be an object", capName))
			continue
		}

		switch capName {
		case contracts.CapFsRead, contracts.CapFsWrite, contracts.CapFsWatch:
			paths, ok := asStringSlice(scope["paths"])
			if !ok || len(paths) == 0 {
				*errors = append(*errors, fmt.Sprintf("capability %s requires a non-empty paths array", capName))
				continue
			}
			fsScope := &contracts.FsCapabilityScope{Paths: paths}
			switch capName {
			case contracts.CapFsRead:
				out.FsRead = fsScope
			case contracts.CapFsWrite:
				out.FsWrite = fsScope
			case contracts.CapFsWatch:
				out.FsWatch = fsScope
			}
		case contracts.CapExec:
			commands, ok := asStringSlice(scope["commands"])
			if !ok || len(commands) == 0 {
				*errors = append(*errors, "capability host.exec requires a non-empty commands array")
				continue
			}
			execScope := &contracts.ExecCapabilityScope{Commands: commands}
			if cwdRaw, hasCwd := scope["cwd"]; hasCwd {
				cwd, ok := asStringSlice(cwdRaw)
				if !ok {
					*errors = append(*errors, "capability host.exec cwd must be an array of non-empty strings")
					continue
				}
				execScope.Cwd = cwd
			}
			out.Exec = execScope
		case contracts.CapNet:
			hosts, ok := asStringSlice(scope["hosts"])
			if !ok || len(hosts) == 0 {
				*errors = append(*errors, "capability host.net requires a non-empty hosts array")
				continue
			}
			out.Net = &contracts.NetCapabilityScope{Hosts: hosts}
		}
	}

	return out
}

// ValidateManifest validates a decoded JSON value as a SurfaceManifest.
func ValidateManifest(raw any) ManifestValidationResult {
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

	var iconVal string
	if iconRaw, hasIcon := obj["icon"]; hasIcon {
		s, ok := iconRaw.(string)
		if !ok || strings.TrimSpace(s) == "" {
			errors = append(errors, "icon must be a non-empty string when provided")
		} else {
			iconVal = strings.TrimSpace(s)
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

	capsRaw, hasCaps := obj["capabilities"]
	capabilities := validateCapabilities(capsRaw, hasCaps, &errors)

	if len(errors) > 0 {
		return ManifestValidationResult{OK: false, Errors: errors}
	}

	manifest := &contracts.SurfaceManifest{
		SchemaVersion: 1,
		Name:          name,
		Version:       version,
		Description:   description,
		Icon:          iconVal,
		Entry:         entry,
		UI:            uiVal,
		Settings:      settingsVal,
		Dist:          dist,
		CoopCoep:      coopCoepVal,
		Capabilities:  capabilities,
	}

	return ManifestValidationResult{OK: true, Manifest: manifest}
}

// ValidateManifestJSON unmarshals raw JSON bytes and validates them as a SurfaceManifest.
func ValidateManifestJSON(data []byte) ManifestValidationResult {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return ManifestValidationResult{
			OK:     false,
			Errors: []string{"manifest must be valid JSON: " + err.Error()},
		}
	}
	return ValidateManifest(raw)
}

// ParseHostHeader parses an HTTP Host header into studio, <skill>.<taskId>.localhost task, or invalid.
func ParseHostHeader(hostHeader string) ParsedHostRoute {
	if hostHeader == "" {
		return ParsedHostRoute{Kind: HostRouteStudio}
	}

	withoutPort := trailingPortRe.ReplaceAllString(strings.ToLower(strings.TrimSpace(hostHeader)), "")

	if withoutPort == "localhost" || withoutPort == "127.0.0.1" || withoutPort == "[::1]" {
		return ParsedHostRoute{Kind: HostRouteStudio}
	}

	const suffix = ".localhost"
	if strings.HasSuffix(withoutPort, suffix) {
		prefix := withoutPort[:len(withoutPort)-len(suffix)]
		parts := strings.Split(prefix, ".")
		if len(parts) == 2 {
			skill := parts[0]
			taskID := parts[1]
			if slugRe.MatchString(skill) && slugRe.MatchString(taskID) {
				return ParsedHostRoute{
					Kind:   HostRouteTask,
					Skill:  skill,
					TaskID: taskID,
				}
			}
		}
	}

	return ParsedHostRoute{
		Kind: HostRouteInvalid,
		Host: withoutPort,
	}
}
