// Unit tests for Salience GFM types, parser, analyzer, zoom grammar, and JSON schema parity.
package salience

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

const sampleSkillMD = `---
name: sample-craft
description: Design interactive surfaces with taste and zero drift.
---

# Sample Craft

> Every surface is a shared state machine rendered cleanly.

## Situations

- **Authoring a visual tool** -> [ui.md](references/ui.md)

## Design Discipline

> Keep every visual decision grounded in state.

- **Attend — explicit contracts:** single source of truth.
- **Mute — speculative abstractions:** extra wrappers blur ownership.
- ~~Disabling a button~~ -> **Omit its handle:** only offer legal actions.
- **Restraint > ornament:** every pixel earns its place.
  - **Reject:** chrome
  - **Prefer:** clarity

## Rules

- **Attend — robust clean code:** keep code clean and robust.
`

const sampleRefMD = `# UI Reference

> Theme tokens flow from Baba Studio into every skill task.

- **Attend — babavoss/styles.css tokens:** zero hardcoded hex.
- ~~Polling settings~~ -> **Subscribe to live appearance_push:** instant theme sync.
`

func TestParseAndAnalyzeSampleSkill(t *testing.T) {
	files := []PromptDoc{
		{File: "SKILL.md", Lines: CountLines(sampleSkillMD), Text: sampleSkillMD},
		{File: "references/ui.md", Lines: CountLines(sampleRefMD), Text: sampleRefMD},
	}

	parsed := ParseSkillDocs("sample-craft", "Sample Craft", files)

	if len(parsed.Framings) < 2 {
		t.Fatalf("expected >= 2 framings, got %d", len(parsed.Framings))
	}

	hasAttend, hasMute := false, false
	for _, c := range parsed.Cues {
		if c.Kind == CueAttend {
			hasAttend = true
		}
		if c.Kind == CueMute {
			hasMute = true
		}
	}
	if !hasAttend || !hasMute {
		t.Fatalf("expected both attend and mute cues, got attend=%v mute=%v", hasAttend, hasMute)
	}

	if len(parsed.Leaps) < 2 {
		t.Fatalf("expected >= 2 leaps, got %d", len(parsed.Leaps))
	}
	if len(parsed.Taste) != 1 {
		t.Fatalf("expected 1 taste axis, got %d", len(parsed.Taste))
	}
	taste := parsed.Taste[0]
	if taste.Winner != "Restraint" || taste.Loser != "ornament" || taste.Reject != "chrome" || taste.Prefer != "clarity" {
		t.Fatalf("unexpected taste axis: %+v", taste)
	}

	// Verify Design Discipline created a Situation and Rules (dead heading) did not.
	if len(parsed.Situations) != 1 || parsed.Situations[0].When != "Design Discipline" {
		t.Fatalf("expected single situation 'Design Discipline', got %+v", parsed.Situations)
	}

	// Verify reference framing picked up the gate trigger from SKILL.md.
	var refFraming *Framing
	for i := range parsed.Framings {
		if parsed.Framings[i].Gate == GateReference {
			refFraming = &parsed.Framings[i]
			break
		}
	}
	if refFraming == nil {
		t.Fatalf("expected reference framing, got %+v", parsed.Framings)
	}
	if refFraming.When != "Authoring a visual tool" {
		t.Fatalf("expected ref framing when=%q, got %q", "Authoring a visual tool", refFraming.When)
	}

	analyzed := AnalyzePromptSkill(AnalyzeSkillInput{
		Slug:    "sample-craft",
		Title:   "Sample Craft",
		Path:    "/tmp/sample-craft",
		Home:    false,
		HasBaba: true,
		Files:   files,
	})

	if !analyzed.Summary.HasBaba {
		t.Fatalf("expected hasBaba=true")
	}
	if analyzed.Summary.Counts.Attend < 2 {
		t.Fatalf("expected attend >= 2, got %d", analyzed.Summary.Counts.Attend)
	}
	if analyzed.Summary.Counts.Mute < 1 {
		t.Fatalf("expected mute >= 1, got %d", analyzed.Summary.Counts.Mute)
	}
	if analyzed.Summary.Counts.Leaps != len(parsed.Leaps) {
		t.Fatalf("expected leaps=%d, got %d", len(parsed.Leaps), analyzed.Summary.Counts.Leaps)
	}
	if analyzed.Summary.Counts.Taste != 1 {
		t.Fatalf("expected taste=1, got %d", analyzed.Summary.Counts.Taste)
	}
	if analyzed.Summary.Budget.RootLines != CountLines(sampleSkillMD) {
		t.Fatalf("expected rootLines=%d, got %d", CountLines(sampleSkillMD), analyzed.Summary.Budget.RootLines)
	}
	if analyzed.Summary.Budget.GatedLines != CountLines(sampleRefMD) {
		t.Fatalf("expected gatedLines=%d, got %d", CountLines(sampleRefMD), analyzed.Summary.Budget.GatedLines)
	}

	hasDiag := func(code DiagnosticCode) bool {
		for _, d := range analyzed.Detail.Diagnostics {
			if d.Code == code {
				return true
			}
		}
		return false
	}
	if !hasDiag(DiagDeadHeading) {
		t.Fatalf("expected dead-heading diagnostic, got %+v", analyzed.Detail.Diagnostics)
	}
	if !hasDiag(DiagCentroidWords) {
		t.Fatalf("expected centroid-words diagnostic, got %+v", analyzed.Detail.Diagnostics)
	}
	if !hasDiag(DiagKVLeakage) {
		t.Fatalf("expected kv-leakage diagnostic (2 always framings), got %+v", analyzed.Detail.Diagnostics)
	}
	if analyzed.Summary.Status != StatusWarn {
		t.Fatalf("expected status=warn, got %q", analyzed.Summary.Status)
	}
}

func TestZoomParsingAndTrails(t *testing.T) {
	cases := []struct {
		route string
		want  Zoom
		path  string
	}{
		{
			route: "/skills",
			want:  Zoom{Level: 1, Kind: ZoomKindWorkspace},
			path:  "/skills",
		},
		{
			route: "/",
			want:  Zoom{Level: 1, Kind: ZoomKindWorkspace},
			path:  "/skills",
		},
		{
			route: "/skills/surface",
			want:  Zoom{Level: 2, Kind: ZoomKindSkill, Slug: "surface"},
			path:  "/skills/surface",
		},
		{
			route: "/skills/surface/framings/f-1",
			want:  Zoom{Level: 3, Kind: ZoomKindFraming, Slug: "surface", Framing: "f-1"},
			path:  "/skills/surface/framings/f-1",
		},
		{
			route: "/skills/surface/leaps/l-2",
			want:  Zoom{Level: 4, Kind: ZoomKindPrimitive, Slug: "surface", Section: SectionLeap, ID: "l-2"},
			path:  "/skills/surface/leaps/l-2",
		},
		{
			route: "/skills/surface/cues/c-1",
			want:  Zoom{Level: 4, Kind: ZoomKindPrimitive, Slug: "surface", Section: SectionCue, ID: "c-1"},
			path:  "/skills/surface/cues/c-1",
		},
		{
			route: "/skills/surface/taste/t-1",
			want:  Zoom{Level: 4, Kind: ZoomKindPrimitive, Slug: "surface", Section: SectionTaste, ID: "t-1"},
			path:  "/skills/surface/taste/t-1",
		},
		{
			route: "/skills/surface/source/ui/14",
			want:  Zoom{Level: 5, Kind: ZoomKindSource, Slug: "surface", Doc: "ui", Line: 14},
			path:  "/skills/surface/source/ui/14",
		},
		{
			route: "/skills/surface/source/SKILL",
			want:  Zoom{Level: 5, Kind: ZoomKindSource, Slug: "surface", Doc: "SKILL"},
			path:  "/skills/surface/source/SKILL",
		},
		{
			route: "/skills/surface/rethink",
			want:  Zoom{Level: 3, Kind: ZoomKindRethink, Slug: "surface"},
			path:  "/skills/surface/rethink",
		},
	}

	for _, tc := range cases {
		got, ok := ParseZoom(tc.route)
		if !ok {
			t.Fatalf("ParseZoom(%q) returned ok=false", tc.route)
		}
		if got != tc.want {
			t.Fatalf("ParseZoom(%q) = %+v, want %+v", tc.route, got, tc.want)
		}
		if gotPath := PathOf(got); gotPath != tc.path {
			t.Fatalf("PathOf(%+v) = %q, want %q", got, gotPath, tc.path)
		}
	}

	invalidRoutes := []string{
		"/other",
		"/skills/s/unknown",
		"/skills/s/framings",
		"/skills/s/framings/f/extra",
		"/skills/s/leaps/l/extra",
		"/skills/s/source/ui/0",
		"/skills/s/source/ui/abc",
		"/skills/s/source/ui/10/extra",
	}
	for _, r := range invalidRoutes {
		if _, ok := ParseZoom(r); ok {
			t.Fatalf("ParseZoom(%q) unexpectedly succeeded", r)
		}
	}

	// Build ancestor trails against analyzed sample skill.
	files := []PromptDoc{
		{File: "SKILL.md", Lines: CountLines(sampleSkillMD), Text: sampleSkillMD},
		{File: "references/ui.md", Lines: CountLines(sampleRefMD), Text: sampleRefMD},
	}
	analyzed := AnalyzePromptSkill(AnalyzeSkillInput{
		Slug:    "sample-craft",
		Path:    "/tmp/sample-craft",
		Home:    false,
		HasBaba: false,
		Files:   files,
	})

	firstLeap := analyzed.Detail.Leaps[0]
	trail := TrailOf(
		Zoom{Level: 4, Kind: ZoomKindPrimitive, Slug: "sample-craft", Section: SectionLeap, ID: firstLeap.ID},
		&analyzed.Detail,
	)

	levels := make([]Level, len(trail))
	for i, step := range trail {
		levels[i] = step.Level
	}
	if !reflect.DeepEqual(levels, []Level{1, 2, 3, 4}) {
		t.Fatalf("expected trail levels [1 2 3 4], got %v", levels)
	}
	if PathOf(trail[0]) != "/skills" {
		t.Fatalf("expected trail[0]=/skills, got %q", PathOf(trail[0]))
	}
	if PathOf(trail[1]) != "/skills/sample-craft" {
		t.Fatalf("expected trail[1]=/skills/sample-craft, got %q", PathOf(trail[1]))
	}

	// Level 5 trail grounded at a primitive yields all 5 levels.
	srcTrail := TrailOf(
		Zoom{Level: 5, Kind: ZoomKindSource, Slug: "sample-craft", Doc: "SKILL", Line: firstLeap.Source.Line},
		&analyzed.Detail,
	)
	if len(srcTrail) != 5 {
		t.Fatalf("expected 5-level source trail, got %d: %+v", len(srcTrail), srcTrail)
	}

	// Level 5 trail grounded at a framing yields [1, 2, 3, 5].
	firstFraming := analyzed.Detail.Framings[0]
	framingSrcTrail := TrailOf(
		Zoom{Level: 5, Kind: ZoomKindSource, Slug: "sample-craft", Doc: "SKILL", Line: firstFraming.Source.Line},
		&analyzed.Detail,
	)
	if len(framingSrcTrail) != 4 || framingSrcTrail[2].Kind != ZoomKindFraming {
		t.Fatalf("expected framing-grounded source trail [1,2,3,5], got %+v", framingSrcTrail)
	}

	// Level 5 trail with nil skill yields [1, 2, 5].
	nilTrail := TrailOf(
		Zoom{Level: 5, Kind: ZoomKindSource, Slug: "sample-craft", Doc: "SKILL", Line: 1},
		nil,
	)
	if len(nilTrail) != 3 {
		t.Fatalf("expected 3-step trail without skill, got %+v", nilTrail)
	}
}

func TestParserEdgeCases(t *testing.T) {
	// Test boundary blockquote, bold-prefixed framing, inline gates, multiline continuations,
	// code fences, synthesized ref framing without blockquote, and reverse-order sibling ref gate.
	skillMD := `---
name: "edge-craft"
description: 'Covers every parser construct.'
---

# Edge Craft

> **Chief Architect:** Every seam is explicit.
> Never hide I/O behind pure helpers.
> **Boundary:** Does not replace runtime tests.
> Always verify behavior.

- **Editing state** -> [b.md](references/b.md)
- **Debugging live** -> (coroutine) **Inspector:** attach read-only
  without mutating task state.
- **Reviewing PR** -> (member) **Critic:** check invariants
- **Opening UI** -> (surface) **Canvas:** render spatial view

` + "```markdown\n" + `
> Ignored framing inside fence.
- **Attend — ignored cue:** inside fence.
## Ignored Heading
` + "```\n" + `

## Editing Flow

- **Attend — clear signal:** first line
  second continuation line.
- **Mute — noisy reflex:** -- starts with dash
  more context.
- ~~Old habit~~ → **New habit:** first consequence
  continued consequence.
- **Clarity > cleverness:**
  - **Reject:** nested macros
    spanning two lines
  - **Prefer:** explicit structs
    with clear tags
- **Attend > not-a-taste:** guarded by tasteGuardRE
- **Unanchored > axis:**
`

	// references/a.md sorts BEFORE references/b.md, yet b.md gates a.md, and a.md has no framing blockquote.
	refAMD := `# Alpha Ref

- **Attend — sibling trigger:** loaded via b.md gate.
`
	refBMD := `# Beta Ref

> Beta stance from blockquote.

- **When alpha applies** -> [a.md](a.md)
`

	files := []PromptDoc{
		{File: "references/a.md", Lines: CountLines(refAMD), Text: refAMD},
		{File: "references/b.md", Lines: CountLines(refBMD), Text: refBMD},
		{File: "SKILL.md", Lines: CountLines(skillMD), Text: skillMD},
	}

	parsed := ParseSkillDocs("edge-craft", "Edge Craft", files)

	if parsed.Thesis != "Every seam is explicit. Never hide I/O behind pure helpers." {
		t.Fatalf("unexpected thesis: %q", parsed.Thesis)
	}
	if parsed.Boundary != "Does not replace runtime tests. Always verify behavior." {
		t.Fatalf("unexpected boundary: %q", parsed.Boundary)
	}

	// Verify framings: Chief Architect (always), Inspector (lens from coroutine), Critic (member),
	// Canvas (surface), Alpha Ref (synthesized reference from b.md), Beta Ref (reference from SKILL.md).
	byName := make(map[string]Framing)
	for _, f := range parsed.Framings {
		byName[f.Name] = f
	}
	if f, ok := byName["Chief Architect"]; !ok || f.Gate != GateAlways {
		t.Fatalf("missing or wrong Chief Architect framing: %+v", byName["Chief Architect"])
	}
	if f, ok := byName["Inspector"]; !ok || f.Gate != GateLens || !strings.Contains(f.Stance, "without mutating") {
		t.Fatalf("missing or wrong Inspector framing: %+v", byName["Inspector"])
	}
	if f, ok := byName["Critic"]; !ok || f.Gate != GateMember {
		t.Fatalf("missing or wrong Critic framing: %+v", byName["Critic"])
	}
	if f, ok := byName["Canvas"]; !ok || f.Gate != GateSurface {
		t.Fatalf("missing or wrong Canvas framing: %+v", byName["Canvas"])
	}
	if f, ok := byName["Alpha Ref"]; !ok || f.Gate != GateReference || f.When != "When alpha applies" || f.Stance != "" {
		t.Fatalf("missing or wrong synthesized Alpha Ref framing: %+v", byName["Alpha Ref"])
	}
	if f, ok := byName["Beta Ref"]; !ok || f.Gate != GateReference || f.When != "Editing state" {
		t.Fatalf("missing or wrong Beta Ref framing: %+v", byName["Beta Ref"])
	}

	// Verify cue continuations & fence skipping.
	if len(parsed.Cues) != 3 {
		t.Fatalf("expected 3 cues (2 in SKILL.md, 1 in a.md), got %d: %+v", len(parsed.Cues), parsed.Cues)
	}
	if parsed.Cues[0].Why != "first line second continuation line." {
		t.Fatalf("unexpected cue 0 why: %q", parsed.Cues[0].Why)
	}
	if parsed.Cues[1].Why != "starts with dash more context." {
		t.Fatalf("unexpected cue 1 why: %q", parsed.Cues[1].Why)
	}

	// Verify leap continuation.
	if len(parsed.Leaps) != 1 || parsed.Leaps[0].Consequence != "first consequence continued consequence." {
		t.Fatalf("unexpected leaps: %+v", parsed.Leaps)
	}

	// Verify taste axes: Clarity > cleverness (with Reject/Prefer continuations), Unanchored > axis, NOT Attend > not-a-taste.
	if len(parsed.Taste) != 2 {
		t.Fatalf("expected 2 taste axes, got %d: %+v", len(parsed.Taste), parsed.Taste)
	}
	if parsed.Taste[0].Reject != "nested macros spanning two lines" || parsed.Taste[0].Prefer != "explicit structs with clear tags" {
		t.Fatalf("unexpected taste 0: %+v", parsed.Taste[0])
	}

	// Verify unanchored-taste diagnostic fires on Unanchored > axis.
	analyzed := AnalyzePromptSkill(AnalyzeSkillInput{
		Slug:  "edge-craft",
		Path:  "skills/edge-craft",
		Files: files,
	})
	foundUnanchored := false
	for _, d := range analyzed.Detail.Diagnostics {
		if d.Code == DiagUnanchoredTaste {
			foundUnanchored = true
			break
		}
	}
	if !foundUnanchored {
		t.Fatalf("expected unanchored-taste diagnostic, got %+v", analyzed.Detail.Diagnostics)
	}
}

func TestAnalyzerRootBloatApertureOverloadAndDraft(t *testing.T) {
	// Draft skill (no files).
	draft := AnalyzePromptSkill(AnalyzeSkillInput{
		Slug: "empty-draft",
		Path: "skills/empty-draft",
	})
	if !draft.Summary.Draft || draft.Summary.Status != StatusDraft || draft.Summary.Mapped {
		t.Fatalf("unexpected draft summary: %+v", draft.Summary)
	}

	// Root bloat (>120 lines) + aperture overload (>14 primitives).
	var b strings.Builder
	b.WriteString("# Bloated\n\n> Standing stance.\n\n")
	for i := 1; i <= 15; i++ {
		b.WriteString(fmt.Sprintf("- **Attend — signal %d:** reason %d.\n", i, i))
	}
	for i := 0; i < 110; i++ {
		b.WriteString("plain prose filler line\n")
	}
	bloatedText := b.String()

	analyzed := AnalyzePromptSkill(AnalyzeSkillInput{
		Slug: "bloated",
		Path: "skills/bloated",
		Files: []PromptDoc{
			{File: "SKILL.md", Lines: CountLines(bloatedText), Text: bloatedText},
		},
	})

	codes := make(map[DiagnosticCode]bool)
	for _, d := range analyzed.Detail.Diagnostics {
		codes[d.Code] = true
	}
	if !codes[DiagRootBloat] {
		t.Fatalf("expected root-bloat diagnostic")
	}
	if !codes[DiagApertureOverload] {
		t.Fatalf("expected aperture-overload diagnostic")
	}
	if !analyzed.Detail.Framings[0].Metrics.Overloaded {
		t.Fatalf("expected framing metrics overloaded=true")
	}

	// Unmapped plain prose skill records unmappedHeadings.
	plainMD := "# Plain\n\n## Overview\n\nJust regular prose.\n"
	plain := AnalyzePromptSkill(AnalyzeSkillInput{
		Slug: "plain",
		Path: "skills/plain",
		Files: []PromptDoc{
			{File: "SKILL.md", Lines: CountLines(plainMD), Text: plainMD},
		},
	})
	if plain.Summary.Mapped {
		t.Fatalf("expected plain skill mapped=false")
	}
	if len(plain.Detail.Budget.UnmappedHeadings) != 1 || plain.Detail.Budget.UnmappedHeadings[0].Heading != "Overview" {
		t.Fatalf("expected unmapped heading 'Overview', got %+v", plain.Detail.Budget.UnmappedHeadings)
	}
}

func TestZoomHelpersScopeSituationsFlaggedSnap(t *testing.T) {
	skill := Mapped{
		Slug: "demo",
		Framings: []Framing{
			{ID: "f1", Name: "Core", Gate: GateAlways, Flagged: true, Source: &SourceAnchor{File: "SKILL.md", Line: 5}},
		},
		Situations: []Situation{
			{ID: "s1", Framing: "f1", When: "Booting", Source: &SourceAnchor{File: "SKILL.md", Line: 8}},
		},
		Cues: []Cue{
			{ID: "m1", Kind: CueMute, Framing: "f1", Situation: "Booting", Signal: "mute-sig", Source: &SourceAnchor{File: "SKILL.md", Line: 10}},
			{ID: "a1", Kind: CueAttend, Framing: "f1", Situation: "Booting", Signal: "attend-sig", Flagged: true, Source: &SourceAnchor{File: "SKILL.md", Line: 11}},
			{ID: "u1", Kind: CueAttend, Framing: "missing-framing", Signal: "unscoped-sig"},
		},
		Leaps: []Leap{
			{ID: "l1", Framing: "f1", Situation: "Booting", Naive: "old", Leap: "new", Source: &SourceAnchor{File: "SKILL.md", Line: 12}},
		},
		Taste: []TasteAxis{
			{ID: "t1", Framing: "f1", Situation: "Booting", Winner: "A", Loser: "B", Source: &SourceAnchor{File: "SKILL.md", Line: 13}},
		},
	}

	sc, ok := ScopeOf(skill, "f1")
	if !ok {
		t.Fatalf("expected ScopeOf f1")
	}
	seq := SequenceOf(*sc)
	if len(seq) != 4 {
		t.Fatalf("expected 4 primitives in sequence, got %d", len(seq))
	}
	// Within a situation: attend -> mute -> leap -> taste.
	gotKinds := []string{KindOf(seq[0]), KindOf(seq[1]), KindOf(seq[2]), KindOf(seq[3])}
	if !reflect.DeepEqual(gotKinds, []string{"attend", "mute", "leap", "taste"}) {
		t.Fatalf("expected operator order [attend mute leap taste], got %v", gotKinds)
	}

	// Unscoped scope holds u1.
	usc, ok := ScopeOf(skill, Unscoped)
	if !ok || len(usc.Cues) != 1 || usc.Cues[0].ID != "u1" {
		t.Fatalf("expected unscoped cue u1, got %+v", usc)
	}

	// GroundedAt resolves cue, framing, situation.
	gCue, ok := GroundedAt(skill, "SKILL.md", 11)
	if !ok || gCue.Kind != "primitive" || gCue.Section != SectionCue || gCue.ID != "a1" {
		t.Fatalf("unexpected GroundedAt line 11: %+v", gCue)
	}
	if GroundedPath("demo", *gCue) != "/skills/demo/cues/a1" {
		t.Fatalf("unexpected GroundedPath: %q", GroundedPath("demo", *gCue))
	}
	gSit, ok := GroundedAt(skill, "SKILL.md", 8)
	if !ok || gSit.Kind != "framing" || gSit.ID != "f1" {
		t.Fatalf("unexpected GroundedAt situation line 8: %+v", gSit)
	}

	// FlaggedOf lists flagged framing and flagged cue.
	flagged := FlaggedOf(skill)
	if len(flagged) != 2 || flagged[0].Section != "framing" || flagged[1].Section != "cue" {
		t.Fatalf("unexpected FlaggedOf: %+v", flagged)
	}

	// SnapLevel: direct hit, nearest target, and tie-breaking matching TS zoom.ts.
	step1, step3, step5 := 1, 3, 5
	targets := []*int{&step1, nil, &step3, nil, &step5}
	if got := SnapLevel(2, 1, targets); got != 3 {
		t.Fatalf("SnapLevel(2, 1) = %d, want 3", got)
	}
	if got := SnapLevel(2, 3, targets); got != 3 {
		t.Fatalf("SnapLevel(2, 3) = %d, want 3", got)
	}
	if got := SnapLevel(3, 1, targets); got != 3 {
		t.Fatalf("SnapLevel(3, 1) = %d, want 3 (direct hit)", got)
	}
	sparse := []*int{&step1, nil, nil, nil, &step5}
	if got := SnapLevel(2, 5, sparse); got != 1 {
		t.Fatalf("SnapLevel(2, 5, sparse) = %d, want 1 (nearest)", got)
	}
	if got := SnapLevel(4, 1, sparse); got != 5 {
		t.Fatalf("SnapLevel(4, 1, sparse) = %d, want 5 (nearest)", got)
	}

	// DocKey edge cases.
	if DocKey("SKILL.md") != "SKILL" {
		t.Fatalf("unexpected DocKey(SKILL.md): %q", DocKey("SKILL.md"))
	}
	if DocKey("references/SKILL.md") != "references-SKILL" {
		t.Fatalf("unexpected DocKey(references/SKILL.md): %q", DocKey("references/SKILL.md"))
	}
	if DocKey("references/my guide.md") != "my-guide" {
		t.Fatalf("unexpected DocKey(references/my guide.md): %q", DocKey("references/my guide.md"))
	}
}

func TestJSONParityNoNullArraysAndExactFields(t *testing.T) {
	// Empty draft skill must serialize all slice fields as [] and never null.
	draft := AnalyzePromptSkill(AnalyzeSkillInput{
		Slug: "json-check",
		Path: "skills/json-check",
	})

	detailBytes, err := json.Marshal(draft.Detail)
	if err != nil {
		t.Fatalf("marshal detail failed: %v", err)
	}
	var detailMap map[string]any
	if err := json.Unmarshal(detailBytes, &detailMap); err != nil {
		t.Fatalf("unmarshal detail failed: %v", err)
	}

	requiredArrays := []string{"framings", "situations", "cues", "leaps", "taste", "winces", "diagnostics", "files"}
	for _, key := range requiredArrays {
		val, exists := detailMap[key]
		if !exists {
			t.Fatalf("missing required key %q in SkillDetailView JSON", key)
		}
		if _, isSlice := val.([]any); !isSlice {
			t.Fatalf("expected %q to serialize as JSON array [], got %T (%v)", key, val, val)
		}
	}

	budgetMap := detailMap["budget"].(map[string]any)
	if _, isSlice := budgetMap["unmappedHeadings"].([]any); !isSlice {
		t.Fatalf("expected budget.unmappedHeadings to serialize as JSON array []")
	}

	summaryBytes, err := json.Marshal(draft.Summary)
	if err != nil {
		t.Fatalf("marshal summary failed: %v", err)
	}
	var summaryMap map[string]any
	if err := json.Unmarshal(summaryBytes, &summaryMap); err != nil {
		t.Fatalf("unmarshal summary failed: %v", err)
	}
	if _, isSlice := summaryMap["gates"].([]any); !isSlice {
		t.Fatalf("expected summary.gates to serialize as JSON array []")
	}
	// Verify required booleans/numbers are never omitted even when zero/false.
	for _, k := range []string{"home", "hasBaba", "mapped", "draft", "thesis", "posture"} {
		if _, ok := summaryMap[k]; !ok {
			t.Fatalf("missing required summary key %q", k)
		}
	}
	countsMap := summaryMap["counts"].(map[string]any)
	for _, k := range []string{"framings", "attend", "mute", "leaps", "taste", "openWinces", "flagged", "warnings"} {
		if _, ok := countsMap[k]; !ok {
			t.Fatalf("missing required counts key %q", k)
		}
	}

	// Verify optional fields are omitted when absent on Cue, Framing, Diagnostic.
	cueBytes, _ := json.Marshal(Cue{ID: "c1", Kind: CueAttend, Framing: "f1", Signal: "sig", Why: "why"})
	var cueMap map[string]any
	_ = json.Unmarshal(cueBytes, &cueMap)
	if _, exists := cueMap["situation"]; exists {
		t.Fatalf("expected empty situation to be omitted")
	}
	if _, exists := cueMap["source"]; exists {
		t.Fatalf("expected nil source to be omitted")
	}
	if _, exists := cueMap["flagged"]; !exists {
		t.Fatalf("expected flagged=false to be present")
	}
}

func TestHelpers(t *testing.T) {
	if CountLines("") != 0 {
		t.Fatalf("CountLines('') != 0")
	}
	if CountLines("a\nb\n") != 2 {
		t.Fatalf("CountLines('a\\nb\\n') != 2")
	}
	if CountLines("a\r\nb\r\nc") != 3 {
		t.Fatalf("CountLines CRLF != 3")
	}
	if DisplayTitle("my_cool-skill") != "My Cool Skill" {
		t.Fatalf("DisplayTitle mismatch: %q", DisplayTitle("my_cool-skill"))
	}
	if ToSlug("  My Cool_Skill!  ") != "my-cool-skill" {
		t.Fatalf("ToSlug mismatch: %q", ToSlug("  My Cool_Skill!  "))
	}
	fm := ParseFrontmatter("---\nname: \"alpha\"\ndescription: 'beta'\n---\n# Alpha\n")
	if fm.Name != "alpha" || fm.Description != "beta" {
		t.Fatalf("ParseFrontmatter mismatch: %+v", fm)
	}
	if !IsDeadHeading("Salience Cues & Rules") {
		t.Fatalf("expected dead heading")
	}
	if IsDeadHeading("Design Discipline") {
		t.Fatalf("expected non-dead heading")
	}
}
