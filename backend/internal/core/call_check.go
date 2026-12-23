// Pure check of host calls: file paths against what blueprint.json declares, and well-formed commands and URLs.
package core

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"github.com/bmatcuk/doublestar/v4"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// shellMetaRe rejects shell metacharacters in host.exec command names.
var shellMetaRe = regexp.MustCompile("[;&|`$<>()\\n\\r]")

// normalizePosixPath resolves '.', '..', and backslashes into a clean POSIX path without I/O.
func normalizePosixPath(input string) string {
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

func resolvePattern(pattern, homeDir string) string {
	cleanRoot := strings.TrimRight(normalizePosixPath(homeDir), "/")

	if pattern == "$BABA_HOME" {
		return cleanRoot
	}
	if strings.HasPrefix(pattern, "$BABA_HOME/") {
		return normalizePosixPath(cleanRoot + "/" + strings.TrimPrefix(pattern, "$BABA_HOME/"))
	}
	if strings.HasPrefix(pattern, "/") {
		return normalizePosixPath(pattern)
	}
	return normalizePosixPath(cleanRoot + "/" + pattern)
}

// matchesPathPattern checks whether candidatePath matches a home glob pattern.
func matchesPathPattern(candidatePath, pattern, homeDir string) bool {
	normalizedCandidate := strings.TrimRight(normalizePosixPath(candidatePath), "/")
	if normalizedCandidate == "" {
		normalizedCandidate = "/"
	}
	resolvedPattern := strings.TrimRight(resolvePattern(pattern, homeDir), "/")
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

func matchesAnyPath(candidatePath string, patterns []string, homeDir string) bool {
	for _, pattern := range patterns {
		if matchesPathPattern(candidatePath, pattern, homeDir) {
			return true
		}
	}
	return false
}

func notDeclared(reason string) contracts.CallVerdict {
	return contracts.CallVerdict{
		Allowed: false,
		Code:    contracts.E_NOT_DECLARED,
		Reason:  reason,
	}
}

func checkPath(
	req contracts.CallCheck,
	globs []string,
) contracts.CallVerdict {
	rawTarget := req.TargetPath
	canonicalTarget := req.CanonicalTargetPath
	if canonicalTarget == "" {
		canonicalTarget = rawTarget
	}

	if canonicalTarget == "" {
		return notDeclared(fmt.Sprintf("%s requires a target path", req.Call))
	}

	var resolvedRaw string
	if rawTarget != "" {
		if strings.HasPrefix(rawTarget, "/") {
			resolvedRaw = normalizePosixPath(rawTarget)
		} else {
			resolvedRaw = normalizePosixPath(req.HomeDir + "/" + rawTarget)
		}
	} else {
		resolvedRaw = canonicalTarget
	}

	var resolvedCanonical string
	if strings.HasPrefix(canonicalTarget, "/") {
		resolvedCanonical = normalizePosixPath(canonicalTarget)
	} else {
		resolvedCanonical = normalizePosixPath(req.HomeDir + "/" + canonicalTarget)
	}

	if !matchesAnyPath(resolvedRaw, globs, req.HomeDir) {
		return notDeclared(fmt.Sprintf(`path "%s" is outside the paths declared for %s`, resolvedRaw, req.Call))
	}
	if !matchesAnyPath(resolvedCanonical, globs, req.HomeDir) {
		return notDeclared(fmt.Sprintf(`canonical path "%s" escapes the paths declared for %s`, resolvedCanonical, req.Call))
	}

	return contracts.CallVerdict{Allowed: true}
}

func checkExec(command string) contracts.CallVerdict {
	cmd := strings.TrimSpace(command)
	if cmd == "" || shellMetaRe.MatchString(cmd) {
		return contracts.CallVerdict{
			Code:   contracts.E_INVALID_REQUEST,
			Reason: fmt.Sprintf(`invalid executable command "%s": name one executable and pass the rest as args`, cmd),
		}
	}
	return contracts.CallVerdict{Allowed: true}
}

func checkNet(rawURL string) contracts.CallVerdict {
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return contracts.CallVerdict{
			Code:   contracts.E_INVALID_REQUEST,
			Reason: fmt.Sprintf(`invalid URL "%s": host.net takes an absolute http or https URL`, rawURL),
		}
	}
	return contracts.CallVerdict{Allowed: true}
}

// CheckCall checks that a host call is well formed and that a file path stays inside what blueprint.json declares.
func CheckCall(req contracts.CallCheck) contracts.CallVerdict {
	switch req.Call {
	case contracts.CallExec:
		return checkExec(req.Command)
	case contracts.CallNet:
		return checkNet(req.NetURL)
	case contracts.CallBlueprintRead, contracts.CallBlueprintWrite, contracts.CallBlueprintWatch:
		return contracts.CallVerdict{Allowed: true} // one fixed file per skill and home, so there is nothing to declare
	}
	globs := req.Declared.For(req.Call)
	if len(globs) == 0 {
		return notDeclared(fmt.Sprintf(`skill "%s" declares no paths for %s in blueprint.json`, req.Skill, req.Call))
	}
	return checkPath(req, globs)
}
