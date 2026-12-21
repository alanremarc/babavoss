// Pure check of host calls against surface.json capability declarations, with doublestar path globbing and allowlists.
package core

import (
	"fmt"
	"net/url"
	"regexp"
	"slices"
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

// NormalizeWorkspacePath normalizes a workspace path into clean POSIX form.
func NormalizeWorkspacePath(input string) string {
	return NormalizePosixPath(input)
}

func resolvePattern(pattern, workspaceRoot string) string {
	cleanRoot := strings.TrimRight(NormalizePosixPath(workspaceRoot), "/")

	if pattern == "$WORKSPACE" {
		return cleanRoot
	}
	if strings.HasPrefix(pattern, "$WORKSPACE/") {
		return NormalizePosixPath(cleanRoot + "/" + strings.TrimPrefix(pattern, "$WORKSPACE/"))
	}
	if strings.HasPrefix(pattern, "/") {
		return NormalizePosixPath(pattern)
	}
	return NormalizePosixPath(cleanRoot + "/" + pattern)
}

// MatchesPathPattern checks whether candidatePath matches a workspace glob pattern.
func MatchesPathPattern(candidatePath, pattern, workspaceRoot string) bool {
	normalizedCandidate := strings.TrimRight(NormalizePosixPath(candidatePath), "/")
	if normalizedCandidate == "" {
		normalizedCandidate = "/"
	}
	resolvedPattern := strings.TrimRight(resolvePattern(pattern, workspaceRoot), "/")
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

func matchesAnyPath(candidatePath string, patterns []string, workspaceRoot string) bool {
	for _, pattern := range patterns {
		if MatchesPathPattern(candidatePath, pattern, workspaceRoot) {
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
			resolvedRaw = NormalizePosixPath(req.WorkspaceRoot + "/" + rawTarget)
		}
	} else {
		resolvedRaw = canonicalTarget
	}

	var resolvedCanonical string
	if strings.HasPrefix(canonicalTarget, "/") {
		resolvedCanonical = NormalizePosixPath(canonicalTarget)
	} else {
		resolvedCanonical = NormalizePosixPath(req.WorkspaceRoot + "/" + canonicalTarget)
	}

	if !matchesAnyPath(resolvedRaw, declaredScope.Paths, req.WorkspaceRoot) {
		return denyCapability(fmt.Sprintf(`path "%s" is outside declared %s scope`, resolvedRaw, req.Capability))
	}
	if !matchesAnyPath(resolvedCanonical, declaredScope.Paths, req.WorkspaceRoot) {
		return denyCapability(fmt.Sprintf(`canonical path "%s" escapes declared %s scope`, resolvedCanonical, req.Capability))
	}

	return contracts.CapabilityDecision{Allowed: true}
}

func checkExecScope(
	req contracts.CapabilityEvalRequest,
	declaredScope *contracts.ExecCapabilityScope,
) contracts.CapabilityDecision {
	cmd := strings.TrimSpace(req.Command)
	if cmd == "" || ShellMetaRe.MatchString(cmd) {
		return denyCapability(fmt.Sprintf(`invalid executable command "%s"`, cmd))
	}

	if !slices.Contains(declaredScope.Commands, cmd) {
		return denyCapability(fmt.Sprintf(`command "%s" is not declared in manifest host.exec allowlist`, cmd))
	}

	cwdToCheck := req.CanonicalCwd
	if cwdToCheck == "" {
		cwdToCheck = req.Cwd
	}

	if cwdToCheck != "" {
		if len(declaredScope.Cwd) > 0 && !matchesAnyPath(cwdToCheck, declaredScope.Cwd, req.WorkspaceRoot) {
			return denyCapability(fmt.Sprintf(`cwd "%s" is outside declared host.exec cwd scope`, cwdToCheck))
		}
	}

	return contracts.CapabilityDecision{Allowed: true}
}

func matchesHostPattern(hostname, hostWithPort, pattern string) bool {
	norm := strings.ToLower(strings.TrimSpace(pattern))

	if norm == hostname || norm == hostWithPort {
		return true
	}
	if strings.HasPrefix(norm, "*.") {
		suffix := norm[1:]
		return strings.HasSuffix(hostname, suffix) && len(hostname) > len(suffix)
	}
	return false
}

func matchesAnyHost(hostname, hostWithPort string, patterns []string) bool {
	for _, p := range patterns {
		if matchesHostPattern(hostname, hostWithPort, p) {
			return true
		}
	}
	return false
}

func checkNetScope(
	req contracts.CapabilityEvalRequest,
	declaredScope *contracts.NetCapabilityScope,
) contracts.CapabilityDecision {
	if req.NetURL == "" {
		return denyCapability("capability host.net requires a URL")
	}

	parsed, err := url.Parse(req.NetURL)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return denyCapability(fmt.Sprintf(`invalid URL "%s"`, req.NetURL))
	}

	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return denyCapability(fmt.Sprintf(`disallowed URL protocol "%s:"`, scheme))
	}

	hostname := strings.ToLower(parsed.Hostname())
	hostWithPort := strings.ToLower(parsed.Host)

	if !matchesAnyHost(hostname, hostWithPort, declaredScope.Hosts) {
		return denyCapability(fmt.Sprintf(`host "%s" is not in declared host.net allowlist`, hostWithPort))
	}

	return contracts.CapabilityDecision{Allowed: true}
}

// EvaluateCapability checks a host call against its surface.json declaration.
func EvaluateCapability(req contracts.CapabilityEvalRequest) contracts.CapabilityDecision {
	if !req.Declared.Has(req.Capability) {
		return denyCapability(fmt.Sprintf(`skill "%s" did not declare %s in surface.json`, req.Skill, req.Capability))
	}

	switch req.Capability {
	case contracts.CapFsRead, contracts.CapFsWrite, contracts.CapFsWatch:
		return checkFsScope(req, req.Declared.FsScope(req.Capability))
	case contracts.CapExec:
		return checkExecScope(req, req.Declared.Exec)
	default:
		return checkNetScope(req, req.Declared.Net)
	}
}
