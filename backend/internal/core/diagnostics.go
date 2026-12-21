// Pure audit self-diagnostics analyzer over AuditEvent records.
package core

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	// MaxSingleFactBytes is the size budget for a single fact on an agent route.
	MaxSingleFactBytes = 1024
	// MaxFactNestingDepth is the maximum recommended nesting depth for an agent route fact.
	MaxFactNestingDepth = 3
	// MinUnscopedRouteBytes ignores trivial empty views when checking identical facts across routes.
	MinUnscopedRouteBytes = 512
	// MinDiffAmpViewBytes is the minimum view size before diff amplification is evaluated.
	MinDiffAmpViewBytes = 1024
	// DiffAmpRatio flags acts whose diff exceeds this share of the full view.
	DiffAmpRatio = 0.75
	// MinRefusalReasonLen flags vague 422 refusal messages shorter than this threshold.
	MinRefusalReasonLen = 12
	// ReadStormCount is the threshold for repeated reads at the same gen or repeated --full reads.
	ReadStormCount = 3
	// MinEmptySummaryCount is the count of summary-less 200 acts on one handle before flagging.
	MinEmptySummaryCount = 2
	// MinNoisyGenChurnCount is the count of non-quiet empty-diff 200 acts on one handle before flagging.
	MinNoisyGenChurnCount = 2
)

// ViewQualityMetrics captures lightweight structural metrics of a ViewSnapshot without storing payloads.
type ViewQualityMetrics struct {
	MaxFactBytes        int
	MaxFactDepth        int
	FactsHash           string
	UndocumentedHandles int
}

// IsUIRoute reports whether route is a dedicated browser UI route excluded from agent-read lints.
func IsUIRoute(route string) bool {
	return route == "/ui" || strings.HasPrefix(route, "/ui/")
}

func valueNestingDepth(v any) int {
	if v == nil {
		return 0
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Slice, reflect.Array:
		maxChild := 0
		for i := range rv.Len() {
			if d := valueNestingDepth(rv.Index(i).Interface()); d > maxChild {
				maxChild = d
			}
		}
		return 1 + maxChild
	case reflect.Map:
		maxChild := 0
		iter := rv.MapRange()
		for iter.Next() {
			if d := valueNestingDepth(iter.Value().Interface()); d > maxChild {
				maxChild = d
			}
		}
		return 1 + maxChild
	default:
		return 0
	}
}

// InspectViewMetrics computes deterministic surface-output quality metrics from a ViewSnapshot.
func InspectViewMetrics(view contracts.ViewSnapshot) ViewQualityMetrics {
	var out ViewQualityMetrics
	if len(view.Facts) > 0 {
		for _, v := range view.Facts {
			if raw, err := json.Marshal(v); err == nil && len(raw) > out.MaxFactBytes {
				out.MaxFactBytes = len(raw)
			}
			if d := valueNestingDepth(v); d > out.MaxFactDepth {
				out.MaxFactDepth = d
			}
		}
		if raw, err := json.Marshal(view.Facts); err == nil && len(raw) > 0 {
			sum := sha256.Sum256(raw)
			out.FactsHash = hex.EncodeToString(sum[:6])
		}
	}
	for _, h := range view.Handles {
		if strings.TrimSpace(h.Description) == "" {
			out.UndocumentedHandles++
		}
	}
	return out
}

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
		contracts.AuditKindTask:    0,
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
	type unstructuredEntry struct {
		skill    string
		route    string
		maxBytes int
		maxDepth int
		count    int
	}
	type unscopedEntry struct {
		skill  string
		routeA string
		routeB string
		count  int
	}
	type diffAmpEntry struct {
		skill    string
		handle   string
		maxRatio float64
		maxBytes int
		count    int
	}
	type handleCountEntry struct {
		skill      string
		target     string
		count      int
		lastReason string
	}
	type routeGenKey struct {
		skill  string
		taskID string
		gen    int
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

	unstructuredByRoute := make(map[string]*unstructuredEntry)
	unstructuredOrder := make([]string, 0)

	// (skill, taskId, gen, factsHash) -> first non-UI route seen with that hash
	routeHashFirst := make(map[string]string)
	unscopedBySkill := make(map[string]*unscopedEntry)
	unscopedOrder := make([]string, 0)

	diffAmpByHandle := make(map[string]*diffAmpEntry)
	diffAmpOrder := make([]string, 0)

	offeredRefusedByHandle := make(map[string]*handleCountEntry)
	offeredRefusedOrder := make([]string, 0)

	undocByTarget := make(map[string]*handleCountEntry)
	undocOrder := make([]string, 0)

	vagueRefusalByHandle := make(map[string]*handleCountEntry)
	vagueRefusalOrder := make([]string, 0)

	emptySummaryByHandle := make(map[string]*handleCountEntry)
	emptySummaryOrder := make([]string, 0)

	noisyGenByHandle := make(map[string]*handleCountEntry)
	noisyGenOrder := make([]string, 0)

	viewsPerTaskGen := make(map[routeGenKey]int)
	fullReadsByRoute := make(map[string]*handleCountEntry)
	fullReadOrder := make([]string, 0)
	stormBySkill := make(map[string]*handleCountEntry)
	stormOrder := make([]string, 0)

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

			if event.Actor == contracts.AuditActorAgent && !IsUIRoute(event.Route) {
				if event.MaxFactBytes > MaxSingleFactBytes || event.MaxFactDepth > MaxFactNestingDepth {
					key := event.Skill + "\x00" + event.Route
					existing, ok := unstructuredByRoute[key]
					if !ok {
						unstructuredOrder = append(unstructuredOrder, key)
						unstructuredByRoute[key] = &unstructuredEntry{
							skill:    event.Skill,
							route:    event.Route,
							maxBytes: event.MaxFactBytes,
							maxDepth: event.MaxFactDepth,
							count:    1,
						}
					} else {
						if event.MaxFactBytes > existing.maxBytes {
							existing.maxBytes = event.MaxFactBytes
						}
						if event.MaxFactDepth > existing.maxDepth {
							existing.maxDepth = event.MaxFactDepth
						}
						existing.count++
					}
				}

				if event.FactsHash != "" && event.ViewBytes >= MinUnscopedRouteBytes {
					hKey := fmt.Sprintf("%s\x00%s\x00%d\x00%s", event.Skill, event.TaskID, event.Gen, event.FactsHash)
					if firstRoute, seen := routeHashFirst[hKey]; !seen {
						routeHashFirst[hKey] = event.Route
					} else if firstRoute != event.Route {
						existing, ok := unscopedBySkill[event.Skill]
						if !ok {
							unscopedOrder = append(unscopedOrder, event.Skill)
							unscopedBySkill[event.Skill] = &unscopedEntry{
								skill:  event.Skill,
								routeA: firstRoute,
								routeB: event.Route,
								count:  1,
							}
						} else {
							existing.count++
						}
					}
				}

				if event.UndocumentedHandles > 0 {
					key := event.Skill + "\x00" + event.Route
					existing, ok := undocByTarget[key]
					if !ok {
						undocOrder = append(undocOrder, key)
						undocByTarget[key] = &handleCountEntry{
							skill:      event.Skill,
							target:     event.Route,
							count:      event.UndocumentedHandles,
							lastReason: "missing handle description",
						}
					} else if event.UndocumentedHandles > existing.count {
						existing.count = event.UndocumentedHandles
					}
				}

				rgKey := routeGenKey{skill: event.Skill, taskID: event.TaskID, gen: event.Gen}
				viewsPerTaskGen[rgKey]++
				if viewsPerTaskGen[rgKey] == ReadStormCount {
					existing, ok := stormBySkill[event.Skill]
					if !ok {
						stormOrder = append(stormOrder, event.Skill)
						stormBySkill[event.Skill] = &handleCountEntry{
							skill:      event.Skill,
							target:     event.Route,
							count:      viewsPerTaskGen[rgKey],
							lastReason: fmt.Sprintf("gen %d read %d+ times without acting", event.Gen, ReadStormCount),
						}
					} else {
						existing.count++
					}
				} else if viewsPerTaskGen[rgKey] > ReadStormCount {
					if existing, ok := stormBySkill[event.Skill]; ok {
						if viewsPerTaskGen[rgKey] > existing.count {
							existing.count = viewsPerTaskGen[rgKey]
						}
					}
				}

				if event.FullRead {
					key := event.Skill + "\x00" + event.Route
					existing, ok := fullReadsByRoute[key]
					if !ok {
						fullReadOrder = append(fullReadOrder, key)
						fullReadsByRoute[key] = &handleCountEntry{
							skill:  event.Skill,
							target: event.Route,
							count:  1,
						}
					} else {
						existing.count++
					}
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

				if event.Actor == contracts.AuditActorAgent {
					if event.Offered != nil && *event.Offered {
						oExisting, ok := offeredRefusedByHandle[key]
						if !ok {
							offeredRefusedOrder = append(offeredRefusedOrder, key)
							offeredRefusedByHandle[key] = &handleCountEntry{
								skill:      event.Skill,
								target:     event.Handle,
								count:      1,
								lastReason: event.Reason,
							}
						} else {
							oExisting.count++
							if event.Reason != "" {
								oExisting.lastReason = event.Reason
							}
						}

						if event.HandleHasParams != nil && !*event.HandleHasParams {
							uKey := event.Skill + "\x00handle:" + event.Handle
							uExisting, ok := undocByTarget[uKey]
							if !ok {
								undocOrder = append(undocOrder, uKey)
								undocByTarget[uKey] = &handleCountEntry{
									skill:      event.Skill,
									target:     event.Handle,
									count:      1,
									lastReason: "offered handle refused without declared params schema",
								}
							} else {
								uExisting.count++
							}
						}
					}

					if len(strings.TrimSpace(event.Reason)) < MinRefusalReasonLen {
						vExisting, ok := vagueRefusalByHandle[key]
						if !ok {
							vagueRefusalOrder = append(vagueRefusalOrder, key)
							vagueRefusalByHandle[key] = &handleCountEntry{
								skill:      event.Skill,
								target:     event.Handle,
								count:      1,
								lastReason: strings.TrimSpace(event.Reason),
							}
						} else {
							vExisting.count++
						}
					}
				}
			} else if event.Status == 409 {
				if _, ok := conflictsBySkill[event.Skill]; !ok {
					conflictOrder = append(conflictOrder, event.Skill)
				}
				conflictsBySkill[event.Skill]++
			} else if event.Status == 200 && event.Actor == contracts.AuditActorAgent {
				key := event.Skill + "\x00" + event.Handle
				if event.EmptySummary {
					eExisting, ok := emptySummaryByHandle[key]
					if !ok {
						emptySummaryOrder = append(emptySummaryOrder, key)
						emptySummaryByHandle[key] = &handleCountEntry{
							skill:  event.Skill,
							target: event.Handle,
							count:  1,
						}
					} else {
						eExisting.count++
					}
				}

				if !event.Quiet && event.GenAfter > event.GenBefore && event.EmptyDiff {
					nExisting, ok := noisyGenByHandle[key]
					if !ok {
						noisyGenOrder = append(noisyGenOrder, key)
						noisyGenByHandle[key] = &handleCountEntry{
							skill:  event.Skill,
							target: event.Handle,
							count:  1,
						}
					} else {
						nExisting.count++
					}
				}

				if event.ViewBytes >= MinDiffAmpViewBytes && event.DiffBytes > 0 {
					ratio := float64(event.DiffBytes) / float64(event.ViewBytes)
					if ratio >= DiffAmpRatio {
						dExisting, ok := diffAmpByHandle[key]
						if !ok {
							diffAmpOrder = append(diffAmpOrder, key)
							diffAmpByHandle[key] = &diffAmpEntry{
								skill:    event.Skill,
								handle:   event.Handle,
								maxRatio: ratio,
								maxBytes: event.DiffBytes,
								count:    1,
							}
						} else {
							if ratio > dExisting.maxRatio {
								dExisting.maxRatio = ratio
							}
							if event.DiffBytes > dExisting.maxBytes {
								dExisting.maxBytes = event.DiffBytes
							}
							dExisting.count++
						}
					}
				}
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

	for _, key := range unstructuredOrder {
		item := unstructuredByRoute[key]
		parts := make([]string, 0, 2)
		var metric float64
		if item.maxBytes > MaxSingleFactBytes {
			parts = append(parts, fmt.Sprintf("single fact peaked at %d bytes", item.maxBytes))
			metric = float64(item.maxBytes)
		}
		if item.maxDepth > MaxFactNestingDepth {
			parts = append(parts, fmt.Sprintf("nesting depth %d", item.maxDepth))
			if metric == 0 {
				metric = float64(item.maxDepth)
			}
		}
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticUnstructuredFact,
			Severity: contracts.SeverityWarn,
			Skill:    item.skill,
			Target:   item.route,
			Count:    intPtr(item.count),
			Metric:   floatPtr(metric),
			Message:  fmt.Sprintf("route %s has oversized or deeply nested facts (%s)", item.route, strings.Join(parts, ", ")),
		})
	}

	for _, skill := range unscopedOrder {
		item := unscopedBySkill[skill]
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticUnscopedRoute,
			Severity: contracts.SeverityWarn,
			Skill:    item.skill,
			Target:   item.routeB,
			Count:    intPtr(item.count),
			Message:  fmt.Sprintf("routes %s and %s returned identical facts — scope reads per route", item.routeA, item.routeB),
		})
	}

	for _, key := range diffAmpOrder {
		item := diffAmpByHandle[key]
		if item.count >= 2 || item.maxBytes >= 2048 {
			pct := math.Round(item.maxRatio * 100)
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticDiffAmplification,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.handle,
				Count:    intPtr(item.count),
				Metric:   floatPtr(pct),
				Message:  fmt.Sprintf(`handle "%s" rewrote %.0f%% of the view in one diff (%d bytes) — split monolithic facts`, item.handle, pct, item.maxBytes),
			})
		}
	}

	for _, key := range offeredRefusedOrder {
		item := offeredRefusedByHandle[key]
		sev := contracts.SeverityWarn
		if item.count >= thresholds.RefusalLoopCount {
			sev = contracts.SeverityError
		}
		suffix := ""
		if item.lastReason != "" {
			suffix = fmt.Sprintf(" (last: %s)", item.lastReason)
		}
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticOfferedHandleRefused,
			Severity: sev,
			Skill:    item.skill,
			Target:   item.target,
			Count:    intPtr(item.count),
			Message:  fmt.Sprintf(`offered handle "%s" refused (422) %d time(s)%s — omit illegal handles or expose preconditions`, item.target, item.count, suffix),
		})
	}

	for _, key := range undocOrder {
		item := undocByTarget[key]
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticUndocumentedHandle,
			Severity: contracts.SeverityWarn,
			Skill:    item.skill,
			Target:   item.target,
			Count:    intPtr(item.count),
			Message:  fmt.Sprintf(`%s: %s`, item.target, item.lastReason),
		})
	}

	for _, key := range vagueRefusalOrder {
		item := vagueRefusalByHandle[key]
		shown := item.lastReason
		if shown == "" {
			shown = "(empty)"
		}
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticVagueAnswer,
			Severity: contracts.SeverityWarn,
			Skill:    item.skill,
			Target:   item.target,
			Count:    intPtr(item.count),
			Message:  fmt.Sprintf(`handle "%s" returned vague 422 reason %q — name missing fields or legal values`, item.target, shown),
		})
	}

	for _, key := range emptySummaryOrder {
		item := emptySummaryByHandle[key]
		if item.count >= MinEmptySummaryCount {
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticVagueAnswer,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.target,
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf(`handle "%s" succeeded %d times without a summary — return a concise one-line outcome`, item.target, item.count),
			})
		}
	}

	for _, key := range noisyGenOrder {
		item := noisyGenByHandle[key]
		if item.count >= MinNoisyGenChurnCount {
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticNoisyGenChurn,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.target,
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf(`handle "%s" advanced gen %d times with an empty view diff — mark quiet: true if ephemeral`, item.target, item.count),
			})
		}
	}

	for _, skill := range stormOrder {
		item := stormBySkill[skill]
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticReadStorm,
			Severity: contracts.SeverityWarn,
			Skill:    item.skill,
			Target:   item.target,
			Count:    intPtr(item.count),
			Message:  fmt.Sprintf("read storm on %s (%s)", item.target, item.lastReason),
		})
	}

	for _, key := range fullReadOrder {
		item := fullReadsByRoute[key]
		if item.count >= ReadStormCount {
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticReadStorm,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.target,
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf("route %s requested --full %d times — net-diff or facts may be missing context", item.target, item.count),
			})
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
			"audit events: %d (view=%d, act=%d, syscall=%d, task=%d)",
			report.TotalEvents,
			report.ByKind[contracts.AuditKindView],
			report.ByKind[contracts.AuditKindAct],
			report.ByKind[contracts.AuditKindSyscall],
			report.ByKind[contracts.AuditKindTask],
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
