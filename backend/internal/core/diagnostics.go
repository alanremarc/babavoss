// Pure analysis of audit events: what makes a baba hard to use for an agent.
package core

import (
	"fmt"
	"math"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	// maxSingleFactBytes is the size budget for a single fact on an agent route.
	maxSingleFactBytes = 1024
	// maxFactNestingDepth is the maximum recommended nesting depth for an agent route fact.
	maxFactNestingDepth = 3
	// minUnscopedRouteBytes ignores trivial empty views when checking identical facts across routes.
	minUnscopedRouteBytes = 512
	// minDiffAmpViewBytes is the minimum view size before diff amplification is evaluated.
	minDiffAmpViewBytes = 1024
	// diffAmpRatio flags acts whose diff exceeds this share of the full view.
	diffAmpRatio = 0.75
	// minRefusalReasonLen flags vague 422 refusal messages shorter than this threshold.
	minRefusalReasonLen = 12
	// readStormCount is the threshold for repeated reads at the same gen or repeated --full reads.
	readStormCount = 3
	// minEmptySummaryCount is the count of summary-less 200 acts on one action before flagging.
	minEmptySummaryCount = 2
	// minNoisyGenChurnCount is the count of non-quiet empty-diff 200 acts on one action before flagging.
	minNoisyGenChurnCount = 2
)

// defaultDiagnosticThresholds are the built-in self-diagnostic detection thresholds.
var defaultDiagnosticThresholds = contracts.DiagnosticThresholds{
	MaxViewBytes:        8 * 1024,
	RefusalLoopCount:    3,
	ConflictChurnCount:  3,
	SlowViewMs:          250,
	SlowActMs:           500,
	SlowCallMs:          500,
	UndeclaredPathCount: 1,
}

// DiagnoseOptions configures thresholds for AnalyzeAuditEvents.
type DiagnoseOptions struct {
	Thresholds *contracts.DiagnosticThresholdsPatch
}

func resolveThresholds(patch *contracts.DiagnosticThresholdsPatch) contracts.DiagnosticThresholds {
	t := defaultDiagnosticThresholds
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
	if patch.SlowCallMs != nil {
		t.SlowCallMs = int(math.Round(*patch.SlowCallMs))
	}
	if patch.UndeclaredPathCount != nil {
		t.UndeclaredPathCount = int(math.Round(*patch.UndeclaredPathCount))
	}
	return t
}

func intPtr(v int) *int {
	return &v
}

// AnalyzeAuditEvents inspects audit events and flags view bloat, refusal loops, conflict churn, slow paths, undeclared paths, and unnamed calls.
func AnalyzeAuditEvents(events []contracts.AuditEvent, opts DiagnoseOptions) contracts.DiagnosticReport {
	thresholds := resolveThresholds(opts.Thresholds)

	byKind := map[contracts.AuditEventKind]int{
		contracts.AuditKindView: 0,
		contracts.AuditKindAct:  0,
		contracts.AuditKindCall: 0,
		contracts.AuditKindBaba: 0,
	}

	type viewBloatEntry struct {
		skill string
		route string
		bytes int
		count int
	}
	type refusalEntry struct {
		skill      string
		action     string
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
		call       contracts.HostCallName
		count      int
		lastReason string
	}
	type unnamedEntry struct {
		skill string
		call  contracts.HostCallName
		label string
		count int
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
		action   string
		maxRatio float64
		maxBytes int
		count    int
	}
	type actionCountEntry struct {
		skill      string
		target     string
		count      int
		lastReason string
	}
	type routeGenKey struct {
		skill  string
		babaID string
		gen    int
	}

	maxViewByRoute := make(map[string]*viewBloatEntry)
	maxViewOrder := make([]string, 0)

	refusalsByAction := make(map[string]*refusalEntry)
	refusalOrder := make([]string, 0)

	conflictsBySkill := make(map[string]int)
	conflictOrder := make([]string, 0)

	slowPaths := make(map[string]*slowPathEntry)
	slowOrder := make([]string, 0)

	deniedByCall := make(map[string]*deniedEntry)
	deniedOrder := make([]string, 0)

	unnamedByCall := make(map[string]*unnamedEntry)
	unnamedOrder := make([]string, 0)

	unstructuredByRoute := make(map[string]*unstructuredEntry)
	unstructuredOrder := make([]string, 0)

	// (skill, babaId, gen, factsHash) -> first non-UI route seen with that hash
	routeHashFirst := make(map[string]string)
	unscopedBySkill := make(map[string]*unscopedEntry)
	unscopedOrder := make([]string, 0)

	diffAmpByAction := make(map[string]*diffAmpEntry)
	diffAmpOrder := make([]string, 0)

	offeredRefusedByAction := make(map[string]*actionCountEntry)
	offeredRefusedOrder := make([]string, 0)

	undocByTarget := make(map[string]*actionCountEntry)
	undocOrder := make([]string, 0)

	vagueRefusalByAction := make(map[string]*actionCountEntry)
	vagueRefusalOrder := make([]string, 0)

	emptySummaryByAction := make(map[string]*actionCountEntry)
	emptySummaryOrder := make([]string, 0)

	noisyGenByAction := make(map[string]*actionCountEntry)
	noisyGenOrder := make([]string, 0)

	viewsPerBabaGen := make(map[routeGenKey]int)
	fullReadsByRoute := make(map[string]*actionCountEntry)
	fullReadOrder := make([]string, 0)
	stormBySkill := make(map[string]*actionCountEntry)
	stormOrder := make([]string, 0)

	for _, event := range events {
		byKind[event.Kind]++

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

			if event.Actor == contracts.AuditActorAgent && !isUIRoute(event.Route) {
				if event.MaxFactBytes > maxSingleFactBytes || event.MaxFactDepth > maxFactNestingDepth {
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

				if event.FactsHash != "" && event.ViewBytes >= minUnscopedRouteBytes {
					hKey := fmt.Sprintf("%s\x00%s\x00%d\x00%s", event.Skill, event.BabaID, event.Gen, event.FactsHash)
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

				if event.UndocumentedActions > 0 {
					key := event.Skill + "\x00" + event.Route
					existing, ok := undocByTarget[key]
					if !ok {
						undocOrder = append(undocOrder, key)
						undocByTarget[key] = &actionCountEntry{
							skill:      event.Skill,
							target:     event.Route,
							count:      event.UndocumentedActions,
							lastReason: "missing action description",
						}
					} else if event.UndocumentedActions > existing.count {
						existing.count = event.UndocumentedActions
					}
				}

				rgKey := routeGenKey{skill: event.Skill, babaID: event.BabaID, gen: event.Gen}
				viewsPerBabaGen[rgKey]++
				if viewsPerBabaGen[rgKey] == readStormCount {
					existing, ok := stormBySkill[event.Skill]
					if !ok {
						stormOrder = append(stormOrder, event.Skill)
						stormBySkill[event.Skill] = &actionCountEntry{
							skill:      event.Skill,
							target:     event.Route,
							count:      viewsPerBabaGen[rgKey],
							lastReason: fmt.Sprintf("gen %d read %d+ times without acting", event.Gen, readStormCount),
						}
					} else {
						existing.count++
					}
				} else if viewsPerBabaGen[rgKey] > readStormCount {
					if existing, ok := stormBySkill[event.Skill]; ok {
						if viewsPerBabaGen[rgKey] > existing.count {
							existing.count = viewsPerBabaGen[rgKey]
						}
					}
				}

				if event.FullRead {
					key := event.Skill + "\x00" + event.Route
					existing, ok := fullReadsByRoute[key]
					if !ok {
						fullReadOrder = append(fullReadOrder, key)
						fullReadsByRoute[key] = &actionCountEntry{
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
				key := event.Skill + "\x00" + event.Action
				existing, ok := refusalsByAction[key]
				if !ok {
					reason := event.Reason
					if reason == "" {
						reason = "refused"
					}
					refusalOrder = append(refusalOrder, key)
					refusalsByAction[key] = &refusalEntry{
						skill:      event.Skill,
						action:     event.Action,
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
						oExisting, ok := offeredRefusedByAction[key]
						if !ok {
							offeredRefusedOrder = append(offeredRefusedOrder, key)
							offeredRefusedByAction[key] = &actionCountEntry{
								skill:      event.Skill,
								target:     event.Action,
								count:      1,
								lastReason: event.Reason,
							}
						} else {
							oExisting.count++
							if event.Reason != "" {
								oExisting.lastReason = event.Reason
							}
						}

						if event.ActionHasParams != nil && !*event.ActionHasParams {
							uKey := event.Skill + "\x00action:" + event.Action
							uExisting, ok := undocByTarget[uKey]
							if !ok {
								undocOrder = append(undocOrder, uKey)
								undocByTarget[uKey] = &actionCountEntry{
									skill:      event.Skill,
									target:     event.Action,
									count:      1,
									lastReason: "offered action refused without declared params schema",
								}
							} else {
								uExisting.count++
							}
						}
					}

					if len(strings.TrimSpace(event.Reason)) < minRefusalReasonLen {
						vExisting, ok := vagueRefusalByAction[key]
						if !ok {
							vagueRefusalOrder = append(vagueRefusalOrder, key)
							vagueRefusalByAction[key] = &actionCountEntry{
								skill:      event.Skill,
								target:     event.Action,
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
				key := event.Skill + "\x00" + event.Action
				if event.EmptySummary {
					eExisting, ok := emptySummaryByAction[key]
					if !ok {
						emptySummaryOrder = append(emptySummaryOrder, key)
						emptySummaryByAction[key] = &actionCountEntry{
							skill:  event.Skill,
							target: event.Action,
							count:  1,
						}
					} else {
						eExisting.count++
					}
				}

				if !event.Quiet && event.GenAfter > event.GenBefore && event.EmptyDiff {
					nExisting, ok := noisyGenByAction[key]
					if !ok {
						noisyGenOrder = append(noisyGenOrder, key)
						noisyGenByAction[key] = &actionCountEntry{
							skill:  event.Skill,
							target: event.Action,
							count:  1,
						}
					} else {
						nExisting.count++
					}
				}

				if event.ViewBytes >= minDiffAmpViewBytes && event.DiffBytes > 0 {
					ratio := float64(event.DiffBytes) / float64(event.ViewBytes)
					if ratio >= diffAmpRatio {
						dExisting, ok := diffAmpByAction[key]
						if !ok {
							diffAmpOrder = append(diffAmpOrder, key)
							diffAmpByAction[key] = &diffAmpEntry{
								skill:    event.Skill,
								action:   event.Action,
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
				key := event.Skill + "\x00act:" + event.Action
				existing, ok := slowPaths[key]
				if !ok {
					slowOrder = append(slowOrder, key)
					slowPaths[key] = &slowPathEntry{
						skill:  event.Skill,
						target: "act " + event.Action,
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

		case contracts.AuditKindCall:
			if event.Code == contracts.E_NOT_DECLARED {
				key := event.Skill + "\x00" + string(event.Call)
				existing, ok := deniedByCall[key]
				if !ok {
					reason := event.Reason
					if reason == "" {
						reason = "denied"
					}
					deniedOrder = append(deniedOrder, key)
					deniedByCall[key] = &deniedEntry{
						skill:      event.Skill,
						call:       event.Call,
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

			if event.Unnamed {
				key := event.Skill + "\x00" + string(event.Call) + "\x00" + event.Label
				existing, ok := unnamedByCall[key]
				if !ok {
					unnamedOrder = append(unnamedOrder, key)
					unnamedByCall[key] = &unnamedEntry{skill: event.Skill, call: event.Call, label: event.Label, count: 1}
				} else {
					existing.count++
				}
			}

			if event.LatencyMs > float64(thresholds.SlowCallMs) {
				key := event.Skill + "\x00call:" + string(event.Call)
				existing, ok := slowPaths[key]
				if !ok {
					slowOrder = append(slowOrder, key)
					slowPaths[key] = &slowPathEntry{
						skill:  event.Skill,
						target: "call " + string(event.Call),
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
		item := refusalsByAction[key]
		if item.count >= thresholds.RefusalLoopCount {
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticRefusalLoop,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.action,
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf(`action "%s" refused (422) %d times (last: %s)`, item.action, item.count, item.lastReason),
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
		item := deniedByCall[key]
		if item.count >= thresholds.UndeclaredPathCount {
			plural := "s"
			if item.count == 1 {
				plural = ""
			}
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticUndeclaredPath,
				Severity: contracts.SeverityError,
				Skill:    item.skill,
				Target:   string(item.call),
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf("%s denied %d time%s (%s)", item.call, item.count, plural, item.lastReason),
			})
		}
	}

	for _, key := range unnamedOrder {
		item := unnamedByCall[key]
		plural, carried := "s", "without a label"
		if item.count == 1 {
			plural = ""
		}
		if item.label != "" {
			carried = fmt.Sprintf("labelled %q", item.label)
		}
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticUnnamedCall,
			Severity: contracts.SeverityWarn,
			Skill:    item.skill,
			Target:   string(item.call),
			Count:    intPtr(item.count),
			Message:  fmt.Sprintf("%s %s was made %d time%s, and the firmware does not name it — add it to about.calls", item.call, carried, item.count, plural),
		})
	}

	for _, key := range unstructuredOrder {
		item := unstructuredByRoute[key]
		parts := make([]string, 0, 2)
		var metric float64
		if item.maxBytes > maxSingleFactBytes {
			parts = append(parts, fmt.Sprintf("single fact peaked at %d bytes", item.maxBytes))
			metric = float64(item.maxBytes)
		}
		if item.maxDepth > maxFactNestingDepth {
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
		item := diffAmpByAction[key]
		if item.count >= 2 || item.maxBytes >= 2048 {
			pct := math.Round(item.maxRatio * 100)
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticDiffAmplification,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.action,
				Count:    intPtr(item.count),
				Metric:   floatPtr(pct),
				Message:  fmt.Sprintf(`action "%s" rewrote %.0f%% of the view in one diff (%d bytes) — split monolithic facts`, item.action, pct, item.maxBytes),
			})
		}
	}

	for _, key := range offeredRefusedOrder {
		item := offeredRefusedByAction[key]
		sev := contracts.SeverityWarn
		if item.count >= thresholds.RefusalLoopCount {
			sev = contracts.SeverityError
		}
		suffix := ""
		if item.lastReason != "" {
			suffix = fmt.Sprintf(" (last: %s)", item.lastReason)
		}
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticOfferedActionRefused,
			Severity: sev,
			Skill:    item.skill,
			Target:   item.target,
			Count:    intPtr(item.count),
			Message:  fmt.Sprintf(`offered action "%s" refused (422) %d time(s)%s — omit illegal actions or expose preconditions`, item.target, item.count, suffix),
		})
	}

	for _, key := range undocOrder {
		item := undocByTarget[key]
		findings = append(findings, contracts.DiagnosticFinding{
			Kind:     contracts.DiagnosticUndocumentedAction,
			Severity: contracts.SeverityWarn,
			Skill:    item.skill,
			Target:   item.target,
			Count:    intPtr(item.count),
			Message:  fmt.Sprintf(`%s: %s`, item.target, item.lastReason),
		})
	}

	for _, key := range vagueRefusalOrder {
		item := vagueRefusalByAction[key]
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
			Message:  fmt.Sprintf(`action "%s" returned vague 422 reason %q — name missing fields or legal values`, item.target, shown),
		})
	}

	for _, key := range emptySummaryOrder {
		item := emptySummaryByAction[key]
		if item.count >= minEmptySummaryCount {
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticVagueAnswer,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.target,
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf(`action "%s" succeeded %d times without a summary — return a concise one-line outcome`, item.target, item.count),
			})
		}
	}

	for _, key := range noisyGenOrder {
		item := noisyGenByAction[key]
		if item.count >= minNoisyGenChurnCount {
			findings = append(findings, contracts.DiagnosticFinding{
				Kind:     contracts.DiagnosticNoisyGenChurn,
				Severity: contracts.SeverityWarn,
				Skill:    item.skill,
				Target:   item.target,
				Count:    intPtr(item.count),
				Message:  fmt.Sprintf(`action "%s" advanced gen %d times with an empty view diff — mark quiet: true if ephemeral`, item.target, item.count),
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
		if item.count >= readStormCount {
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
