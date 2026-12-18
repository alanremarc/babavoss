// Pure audit self-diagnostics analyzer over AuditEvent records.
package core

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// DefaultDiagnosticThresholds are the built-in self-diagnostic detection thresholds.
var DefaultDiagnosticThresholds = contracts.DiagnosticThresholds{
	MaxViewBytes:        8 * 1024,
	RefusalLoopCount:    3,
	ConflictChurnCount:  3,
	SlowViewMs:          250,
	SlowActMs:           500,
	SlowSyscallMs:       500,
	CapabilityDenyCount: 1,
}

// DiagnoseOptions configures thresholds and permission grants for AnalyzeAuditEvents.
type DiagnoseOptions struct {
	Thresholds  *contracts.DiagnosticThresholdsPatch
	Permissions *contracts.PermissionStoreData
}

func resolveThresholds(patch *contracts.DiagnosticThresholdsPatch) contracts.DiagnosticThresholds {
	t := DefaultDiagnosticThresholds
	if patch == nil {
		return t
	}
	if patch.MaxViewBytes != nil {
		t.MaxViewBytes = int(math.Round(*patch.MaxViewBytes))
	}
	if patch.RefusalLoopCount != nil {
		t.RefusalLoopCount = int(math.Round(*patch.RefusalLoopCount))
	}
	if patch.ConflictChurnCount != nil {
		t.ConflictChurnCount = int(math.Round(*patch.ConflictChurnCount))
	}
	if patch.SlowViewMs != nil {
		t.SlowViewMs = int(math.Round(*patch.SlowViewMs))
	}
	if patch.SlowActMs != nil {
		t.SlowActMs = int(math.Round(*patch.SlowActMs))
	}
	if patch.SlowSyscallMs != nil {
		t.SlowSyscallMs = int(math.Round(*patch.SlowSyscallMs))
	}
	if patch.CapabilityDenyCount != nil {
		t.CapabilityDenyCount = int(math.Round(*patch.CapabilityDenyCount))
	}
	return t
}

func intPtr(v int) *int {
	return &v
}

// AnalyzeAuditEvents inspects audit events and flags view bloat, refusal loops, conflict churn, slow paths, denied and unused grants.
func AnalyzeAuditEvents(events []contracts.AuditEvent, opts DiagnoseOptions) contracts.DiagnosticReport {
	thresholds := resolveThresholds(opts.Thresholds)

	byKind := map[contracts.AuditEventKind]int{
		contracts.AuditKindView:    0,
		contracts.AuditKindAct:     0,
		contracts.AuditKindSyscall: 0,
		contracts.AuditKindPage:    0,
	}

	type viewBloatEntry struct {
		skill string
		route string
		bytes int
		count int
	}
	type refusalEntry struct {
		skill      string
		handle     string
		count      int
		lastReason string
	}
	type slowPathEntry struct {
		skill  string
		target string
		maxMs  float64
		count  int
	}
	type deniedEntry struct {
		skill      string
		capability contracts.CapabilityName
		count      int
		lastReason string
	}

	maxViewByRoute := make(map[string]*viewBloatEntry)
	maxViewOrder := make([]string, 0)

	refusalsByHandle := make(map[string]*refusalEntry)
	refusalOrder := make([]string, 0)

	conflictsBySkill := make(map[string]int)
	conflictOrder := make([]string, 0)

	slowPaths := make(map[string]*slowPathEntry)
	slowOrder := make([]string, 0)

	deniedByCap := make(map[string]*deniedEntry)
	deniedOrder := make([]string, 0)

	usedCaps := make(map[string]struct{})
	observedSkills := make(map[string]struct{})

	for _, event := range events {
		byKind[event.Kind]++
		observedSkills[event.Skill] = struct{}{}

		switch event.Kind {
		case contracts.AuditKindView:
			if event.ViewBytes > thresholds.MaxViewBytes {
				key := event.Skill + "\x00" + event.Route
				existing, ok := maxViewByRoute[key]
				if !ok {
					maxViewOrder = append(maxViewOrder, key)
					maxViewByRoute[key] = &viewBloatEntry{
						skill: event.Skill,
						route: event.Route,
						bytes: event.ViewBytes,
						count: 1,
					}
				} else {
					if event.ViewBytes > existing.bytes {
						existing.bytes = event.ViewBytes
					}
					existing.count++
				}
			}

			if event.LatencyMs > float64(thresholds.SlowViewMs) {
				key := event.Skill + "\x00view:" + event.Route
				existing, ok := slowPaths[key]
				if !ok {
					slowOrder = append(slowOrder, key)
					slowPaths[key] = &slowPathEntry{
						skill:  event.Skill,
						target: "view " + event.Route,
						maxMs:  event.LatencyMs,
						count:  1,
					}
				} else {
					if event.LatencyMs > existing.maxMs {
						existing.maxMs = event.LatencyMs
					}
					existing.count++
				}
			}

		case contracts.AuditKindAct:
			if event.Status == 422 {
				key := event.Skill + "\x00" + event.Handle
				existing, ok := refusalsByHandle[key]
				if !ok {
					reason := event.Reason
					if reason == "" {
						reason = "refused"
					}
					refusalOrder = append(refusalOrder, key)
					refusalsByHandle[key] = &refusalEntry{
						skill:      event.Skill,
						handle:     event.Handle,
						count:      1,
						lastReason: reason,
					}
				} else {
					existing.count++
					if event.Reason != "" {
						existing.lastReason = event.Reason
					}
				}
			} else if event.Status == 409 {
				if _, ok := conflictsBySkill[event.Skill]; !ok {
					conflictOrder = append(conflictOrder, event.Skill)
				}
				conflictsBySkill[event.Skill]++
			}

			if event.LatencyMs > float64(thresholds.SlowActMs) {
				key := event.Skill + "\x00act:" + event.Handle
				existing, ok := slowPaths[key]
				if !ok {
					slowOrder = append(slowOrder, key)
					slowPaths[key] = &slowPathEntry{
						skill:  event.Skill,
						target: "act " + event.Handle,
						maxMs:  event.LatencyMs,
						count:  1,
					}
				} else {
					if event.LatencyMs > existing.maxMs {
						existing.maxMs = event.LatencyMs
					}
					existing.count++
				}
			}

		case contracts.AuditKindSyscall:
			if event.Decision == "allow" {
				usedCaps[event.Skill+"\x00"+string(event.Capability)] = struct{}{}
			} else {
				key := event.Skill + "\x00" + string(event.Capability)
				existing, ok := deniedByCap[key]
				if !ok {
					reason := event.Reason
					if reason == "" {
						reason = "denied"
					}
					deniedOrder = append(deniedOrder, key)
					deniedByCap[key] = &deniedEntry{
						skill:      event.Skill,
						capability: event.Capability,
						count:      1,
						lastReason: reason,
					}
				} else {
					existing.count++
					if event.Reason != "" {
						existing.lastReason = event.Reason
					}
				}
			}

			if event.LatencyMs > float64(thresholds.SlowSyscallMs) {
				key := event.Skill + "\x00syscall:" + string(event.Capability)
				existing, ok := slowPaths[key]
				if !ok {
					slowOrder = append(slowOrder, key)
					slowPaths[key] = &slowPathEntry{
						skill:  event.Skill,
						target: "syscall " + string(event.Capability),
						maxMs:  event.LatencyMs,
						count:  1,
					}
				} else {
					if event.LatencyMs > existing.maxMs {
						existing.maxMs = event.LatencyMs
					}
					existing.count++
				}
			}
		}
	}

	findings := make([]contracts.DiagnosticFinding, 0)

	for _, key := range maxViewOrder {
		item := maxViewByRoute[key]
		sev := contracts.SeverityWarn
		if item.bytes > thresholds.MaxViewBytes*2 {
			sev = contracts.SeverityError
		}
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticViewBloat,
			Severity: sev,
			Skill:    item.skill,
			Target:   item.route,
			Count:    intPtr(item.count),
			Metric:   floatPtr(float64(item.bytes)),
			Message:  fmt.Sprintf("route %s view peaked at %d bytes (budget %d bytes)", item.route, item.bytes, thresholds.MaxViewBytes),
		})
	}

	for _, key := range refusalOrder {
		item := refusalsByHandle[key]
		if item.count >= thresholds.RefusalLoopCount {
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticRefusalLoop,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.handle,
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf(`handle "%s" refused (422) %d times (last: %s)`, item.handle, item.count, item.lastReason),
			})
		}
	}

	for _, skill := range conflictOrder {
		count := conflictsBySkill[skill]
		if count >= thresholds.ConflictChurnCount {
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticConflictChurn,
				Severity: contracts.SeverityWarn,
				Skill:    skill,
				Count:    intPtr(count),
				Message:  fmt.Sprintf("%d optimistic concurrency conflicts (409) detected", count),
			})
		}
	}

	for _, key := range slowOrder {
		item := slowPaths[key]
		plural := "s"
		if item.count == 1 {
			plural = ""
		}
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticSlowPath,
			Severity: contracts.SeverityWarn,
			Skill:    item.skill,
			Target:   item.target,
			Count:    intPtr(item.count),
			Metric:   floatPtr(item.maxMs),
			Message:  fmt.Sprintf("%s peaked at %dms (%d slow call%s)", item.target, int(math.Round(item.maxMs)), item.count, plural),
		})
	}

	for _, key := range deniedOrder {
		item := deniedByCap[key]
		if item.count >= thresholds.CapabilityDenyCount {
			plural := "s"
			if item.count == 1 {
				plural = ""
			}
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticCapabilityDenied,
				Severity: contracts.SeverityError,
				Skill:    item.skill,
				Target:   string(item.capability),
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf("%s denied %d time%s (%s)", item.capability, item.count, plural, item.lastReason),
			})
		}
	}

	if opts.Permissions != nil {
		skills := make([]string, 0, len(opts.Permissions.Grants))
		for skill := range opts.Permissions.Grants {
			skills = append(skills, skill)
		}
		sort.Strings(skills)

		for _, skill := range skills {
			if _, seen := observedSkills[skill]; !seen {
				continue
			}
			grant := opts.Permissions.Grants[skill]
			for _, capName := range grant.Capabilities.DeclaredNames() {
				if _, used := usedCaps[skill+"\x00"+string(capName)]; !used {
					findings = append(findings, contracts.DiagnosticFinding{
						Kind:     contracts.DiagnosticUnusedCapability,
						Severity: contracts.SeverityInfo,
						Skill:    skill,
						Target:   string(capName),
						Message:  fmt.Sprintf("granted capability %s was never exercised in this session", capName),
					})
				}
			}
		}
	}

	return contracts.DiagnosticReport{
		TotalEvents: len(events),
		ByKind:      byKind,
		Findings:    findings,
	}
}

// FormatDiagnosticReport renders a DiagnosticReport as compact human/CLI text.
func FormatDiagnosticReport(report contracts.DiagnosticReport) string {
	lines := []string{
		fmt.Sprintf(
			"audit events: %d (view=%d, act=%d, syscall=%d, page=%d)",
			report.TotalEvents,
			report.ByKind[contracts.AuditKindView],
			report.ByKind[contracts.AuditKindAct],
			report.ByKind[contracts.AuditKindSyscall],
			report.ByKind[contracts.AuditKindPage],
		),
	}

	if len(report.Findings) == 0 {
		lines = append(lines, "health: clean (no issues flagged)")
		return strings.Join(lines, "\n")
	}

	lines = append(lines, fmt.Sprintf("findings (%d):", len(report.Findings)))
	for _, f := range report.Findings {
		lines = append(lines, fmt.Sprintf("  [%s] %s (%s): %s", f.Severity, f.Skill, f.Kind, f.Message))
	}

	return strings.Join(lines, "\n")
}
