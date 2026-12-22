// Pure check of host calls: file paths against their blueprint.json scope, and well-formed commands and URLs.
package core

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/bmatcuk/doublestar/v4"
)

// ShellMetaRe rejects shell metacharacters in host.exec command names.
var ShellMetaRe = regexp.MustCompile("[;&|`$<>()\\n\\r]")

// NormalizePosixPath resolves '.', '..', and backslashes into a clean POSIX path without I/O.
func NormalizePosixPath(input string) string {
	replaced := strings.ReplaceAll(input, "\\", "/")
	isAbsolute := strings.HasPrefix(replaced, "/")
	segments := strings.Split(replaced, "/")
	stack := make([]string, 0, len(segments))

	for _, segment := range segments {
		if segment == "" || segment == "." {
			continue
		}
		if segment == ".." {
			if len(stack) > 0 && stack[len(stack)-1] != ".." {
				stack = stack[:len(stack)-1]
			} else if !isAbsolute {
				stack = append(stack, "..")
			}
			continue
		}
		stack = append(stack, segment)
	}

	joined := strings.Join(stack, "/")
	if isAbsolute {
		return "/" + joined
	}
	return joined
}

func resolvePattern(pattern, homeRoot string) string {
	cleanRoot := strings.TrimRight(NormalizePosixPath(homeRoot), "/")

	// Manifests written before homes call the same folder $WORKSPACE.
	if rest, ok := strings.CutPrefix(pattern, "$WORKSPACE"); ok {
		pattern = "$BABA_HOME" + rest
	}
	if pattern == "$BABA_HOME" {
		return cleanRoot
	}
	if strings.HasPrefix(pattern, "$BABA_HOME/") {
		return NormalizePosixPath(cleanRoot + "/" + strings.TrimPrefix(pattern, "$BABA_HOME/"))
	}
	if strings.HasPrefix(pattern, "/") {
		return NormalizePosixPath(pattern)
	}
	return NormalizePosixPath(cleanRoot + "/" + pattern)
}

// MatchesPathPattern checks whether candidatePath matches a home glob pattern.
func MatchesPathPattern(candidatePath, pattern, homeRoot string) bool {
	normalizedCandidate := strings.TrimRight(NormalizePosixPath(candidatePath), "/")
	if normalizedCandidate == "" {
		normalizedCandidate = "/"
	}
	resolvedPattern := strings.TrimRight(resolvePattern(pattern, homeRoot), "/")
	if resolvedPattern == "" {
		resolvedPattern = "/"
	}

	if !strings.ContainsAny(resolvedPattern, "*?") {
		if resolvedPattern == "/" {
			return strings.HasPrefix(normalizedCandidate, "/")
		}
		return normalizedCandidate == resolvedPattern || strings.HasPrefix(normalizedCandidate, resolvedPattern+"/")
	}

	if strings.HasSuffix(resolvedPattern, "/**") {
		rootPrefix := resolvedPattern[:len(resolvedPattern)-3]
		if rootPrefix == "" {
			return strings.HasPrefix(normalizedCandidate, "/")
		}
		if normalizedCandidate == rootPrefix || strings.HasPrefix(normalizedCandidate, rootPrefix+"/") {
			return true
		}
	}

	matched, err := doublestar.Match(resolvedPattern, normalizedCandidate)
	return err == nil && matched
}

func matchesAnyPath(candidatePath string, patterns []string, homeRoot string) bool {
	for _, pattern := range patterns {
		if MatchesPathPattern(candidatePath, pattern, homeRoot) {
			return true
		}
	}
	return false
}

func denyCapability(reason string) contracts.CapabilityDecision {
	return contracts.CapabilityDecision{
		Allowed: false,
		Code:    contracts.E_CAPABILITY_DENIED,
		Reason:  reason,
	}
}

func checkFsScope(
	req contracts.CapabilityEvalRequest,
	declaredScope *contracts.FsCapabilityScope,
) contracts.CapabilityDecision {
	rawTarget := req.TargetPath
	canonicalTarget := req.CanonicalTargetPath
	if canonicalTarget == "" {
		canonicalTarget = rawTarget
	}

	if canonicalTarget == "" {
		return denyCapability(fmt.Sprintf("capability %s requires a target path", req.Capability))
	}

	var resolvedRaw string
	if rawTarget != "" {
		if strings.HasPrefix(rawTarget, "/") {
			resolvedRaw = NormalizePosixPath(rawTarget)
		} else {
			resolvedRaw = NormalizePosixPath(req.HomeRoot + "/" + rawTarget)
		}
	} else {
		resolvedRaw = canonicalTarget
	}

	var resolvedCanonical string
	if strings.HasPrefix(canonicalTarget, "/") {
		resolvedCanonical = NormalizePosixPath(canonicalTarget)
	} else {
		resolvedCanonical = NormalizePosixPath(req.HomeRoot + "/" + canonicalTarget)
	}

	if !matchesAnyPath(resolvedRaw, declaredScope.Paths, req.HomeRoot) {
		return denyCapability(fmt.Sprintf(`path "%s" is outside declared %s scope`, resolvedRaw, req.Capability))
	}
	if !matchesAnyPath(resolvedCanonical, declaredScope.Paths, req.HomeRoot) {
		return denyCapability(fmt.Sprintf(`canonical path "%s" escapes declared %s scope`, resolvedCanonical, req.Capability))
	}

	return contracts.CapabilityDecision{Allowed: true}
}

func checkExec(command string) contracts.CapabilityDecision {
	cmd := strings.TrimSpace(command)
	if cmd == "" || ShellMetaRe.MatchString(cmd) {
		return contracts.CapabilityDecision{
			Code:   contracts.E_INVALID_REQUEST,
			Reason: fmt.Sprintf(`invalid executable command "%s": name one executable and pass the rest as args`, cmd),
		}
	}
	return contracts.CapabilityDecision{Allowed: true}
}

func checkNet(rawURL string) contracts.CapabilityDecision {
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return contracts.CapabilityDecision{
			Code:   contracts.E_INVALID_REQUEST,
			Reason: fmt.Sprintf(`invalid URL "%s": host.net takes an absolute http or https URL`, rawURL),
		}
	}
	return contracts.CapabilityDecision{Allowed: true}
}

// EvaluateCapability checks that a host call is well formed and that a file path stays inside its blueprint.json scope.
func EvaluateCapability(req contracts.CapabilityEvalRequest) contracts.CapabilityDecision {
	switch req.Capability {
	case contracts.CapExec:
		return checkExec(req.Command)
	case contracts.CapNet:
		return checkNet(req.NetURL)
	case contracts.CapBlueprintRead, contracts.CapBlueprintWrite, contracts.CapBlueprintWatch:
		return contracts.CapabilityDecision{Allowed: true} // one fixed file per skill and home, so there is nothing to declare
	}
	scope := req.Declared.FsScope(req.Capability)
	if scope == nil {
		return denyCapability(fmt.Sprintf(`skill "%s" did not declare %s in blueprint.json`, req.Skill, req.Capability))
	}
	return checkFsScope(req, scope)
}
