// Pure audit-first capability policy evaluator with doublestar path globbing, allowlists, revocations, and optional SHA-256 grant guardrails.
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
	grantedScope *contracts.FsCapabilityScope,
) contracts.CapabilityDecision {
	if declaredScope == nil || grantedScope == nil {
		return denyCapability(fmt.Sprintf("capability %s is not declared and granted", req.Capability))
	}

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
	if !matchesAnyPath(resolvedCanonical, grantedScope.Paths, req.WorkspaceRoot) {
		return denyCapability(fmt.Sprintf(`canonical path "%s" is outside granted %s scope`, resolvedCanonical, req.Capability))
	}

	return contracts.CapabilityDecision{Allowed: true}
}

func checkExecScope(
	req contracts.CapabilityEvalRequest,
	declaredScope *contracts.ExecCapabilityScope,
	grantedScope *contracts.ExecCapabilityScope,
) contracts.CapabilityDecision {
	if declaredScope == nil || grantedScope == nil {
		return denyCapability("capability host.exec is not declared and granted")
	}

	cmd := strings.TrimSpace(req.Command)
	if cmd == "" || ShellMetaRe.MatchString(cmd) {
		return denyCapability(fmt.Sprintf(`invalid executable command "%s"`, cmd))
	}

	if !slices.Contains(declaredScope.Commands, cmd) {
		return denyCapability(fmt.Sprintf(`command "%s" is not declared in manifest host.exec allowlist`, cmd))
	}

	if !slices.Contains(grantedScope.Commands, cmd) {
		return denyCapability(fmt.Sprintf(`command "%s" is not granted in permissions host.exec allowlist`, cmd))
	}

	cwdToCheck := req.CanonicalCwd
	if cwdToCheck == "" {
		cwdToCheck = req.Cwd
	}

	if cwdToCheck != "" {
		if len(declaredScope.Cwd) > 0 && !matchesAnyPath(cwdToCheck, declaredScope.Cwd, req.WorkspaceRoot) {
			return denyCapability(fmt.Sprintf(`cwd "%s" is outside declared host.exec cwd scope`, cwdToCheck))
		}
		if len(grantedScope.Cwd) > 0 && !matchesAnyPath(cwdToCheck, grantedScope.Cwd, req.WorkspaceRoot) {
			return denyCapability(fmt.Sprintf(`cwd "%s" is outside granted host.exec cwd scope`, cwdToCheck))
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
	grantedScope *contracts.NetCapabilityScope,
) contracts.CapabilityDecision {
	if declaredScope == nil || grantedScope == nil {
		return denyCapability("capability host.net is not declared and granted")
	}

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

	if !matchesAnyHost(hostname, hostWithPort, grantedScope.Hosts) {
		return denyCapability(fmt.Sprintf(`host "%s" is not in granted host.net allowlist`, hostWithPort))
	}

	return contracts.CapabilityDecision{Allowed: true}
}

func shortHash(h string) string {
	if len(h) > 12 {
		return h[:12]
	}
	return h
}

// EvaluateCapability evaluates a host capability request against manifest declarations, revocations, and optional human grant guardrails.
func EvaluateCapability(req contracts.CapabilityEvalRequest, store contracts.PermissionStoreData) contracts.CapabilityDecision {
	if req.Declared == nil || !req.Declared.Has(req.Capability) {
		return denyCapability(fmt.Sprintf(`skill "%s" did not declare %s in surface.json`, req.Skill, req.Capability))
	}

	if req.RevokedLocally {
		return denyCapability(fmt.Sprintf(`skill "%s" is locally revoked (run: baba permit %s to re-enable)`, req.Skill, req.Skill))
	}

	mode := req.Guardrails
	if mode == "" {
		mode = contracts.GuardrailsAudit
	}

	requiresGrant := mode == contracts.GuardrailsStrict ||
		(mode == contracts.GuardrailsExecNet && (req.Capability == contracts.CapExec || req.Capability == contracts.CapNet))

	if !requiresGrant {
		switch req.Capability {
		case contracts.CapFsRead, contracts.CapFsWrite, contracts.CapFsWatch:
			scope := req.Declared.FsScope(req.Capability)
			return checkFsScope(req, scope, scope)
		case contracts.CapExec:
			return checkExecScope(req, req.Declared.Exec, req.Declared.Exec)
		default:
			return checkNetScope(req, req.Declared.Net, req.Declared.Net)
		}
	}

	grant, hasGrant := store.Grants[req.Skill]
	if !hasGrant {
		return denyCapability(fmt.Sprintf(`skill "%s" has no approved permission grant (run: baba permit %s)`, req.Skill, req.Skill))
	}

	if grant.Mode == contracts.SkillBundleDev && req.BundleMode == contracts.SkillBundlePacked {
		return denyCapability(fmt.Sprintf(`dev grant for "%s" cannot authorize packed dist/ bundle`, req.Skill))
	}

	if grant.Mode == contracts.SkillBundleDev &&
		grant.WorkspaceRoot != "" &&
		NormalizePosixPath(grant.WorkspaceRoot) != NormalizePosixPath(req.WorkspaceRoot) {
		return denyCapability(fmt.Sprintf(`dev grant for "%s" is scoped to a different workspace`, req.Skill))
	}

	if grant.BundleSha256 != req.BundleSha256 {
		return denyCapability(fmt.Sprintf(
			`bundleSha256 mismatch for "%s" (granted %s, actual %s); re-approve with baba permit %s`,
			req.Skill,
			shortHash(grant.BundleSha256),
			shortHash(req.BundleSha256),
			req.Skill,
		))
	}

	switch req.Capability {
	case contracts.CapFsRead, contracts.CapFsWrite, contracts.CapFsWatch:
		return checkFsScope(req, req.Declared.FsScope(req.Capability), grant.Capabilities.FsScope(req.Capability))
	case contracts.CapExec:
		return checkExecScope(req, req.Declared.Exec, grant.Capabilities.Exec)
	default:
		return checkNetScope(req, req.Declared.Net, grant.Capabilities.Net)
	}
}
