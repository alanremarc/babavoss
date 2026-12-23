// Which origin a request is for: Studio, one baba, or neither.
package core

import (
	"regexp"
	"strings"
)

// HostRouteKind classifies a parsed HTTP Host header.
type HostRouteKind string

const (
	HostRouteStudio  HostRouteKind = "studio"
	HostRouteBaba    HostRouteKind = "baba"
	HostRouteInvalid HostRouteKind = "invalid"
)

// ParsedHostRoute is the result of parsing a Host header into studio, baba, or invalid.
type ParsedHostRoute struct {
	Kind   HostRouteKind
	Skill  string
	BabaID string
	Host   string
}

var trailingPortRe = regexp.MustCompile(`:\d+$`)

// ParseHostHeader parses an HTTP Host header into studio, <skill>.<babaId>.localhost baba, or invalid.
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
			babaID := parts[1]
			if slugRe.MatchString(skill) && slugRe.MatchString(babaID) {
				return ParsedHostRoute{
					Kind:   HostRouteBaba,
					Skill:  skill,
					BabaID: babaID,
				}
			}
		}
	}

	return ParsedHostRoute{
		Kind: HostRouteInvalid,
		Host: withoutPort,
	}
}
