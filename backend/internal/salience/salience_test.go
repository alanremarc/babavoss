// Unit tests for Salience GFM types, parser, analyzer, zoom grammar, and JSON schema parity.
package salience

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

const sampleSkillMD = `---
name: sample-craft
description: Design interactive programs with taste and zero drift.
---

# Sample Craft

> Every program is a shared state machine rendered cleanly.

## Situations

- **Authoring a visual tool** -> [ui.md](references/ui.md)

## Design Discipline

> Keep every visual decision grounded in state.

- **Attend — explicit contracts:** single source of truth.
- **Mute — speculative abstractions:** extra wrappers blur ownership.
- ~~Disabling a button~~ -> **Omit its action:** only offer legal actions.
- **Restraint > ornament:** every pixel earns its place.
  - **Reject:** chrome
  - **Prefer:** clarity

## Rules

- **Attend — robust clean code:** keep code clean and robust.
`

const sampleRefMD = `# UI Reference

> Theme tokens flow from Baba Studio into every skill baba.

- **Attend — babavoss/styles.css tokens:** zero hardcoded hex.
- ~~Polling settings~~ -> **Subscribe to live appearance_push:** instant theme sync.
`

func TestParseAndAnalyzeSampleSkill(t *testing.T) {
	files := []PromptDoc{
		{File: "SKILL.md", Lines: CountLines(sampleSkillMD), Text: sampleSkillMD},
		{File: "references/ui.md", Lines: CountLines(sampleRefMD), Text: sampleRefMD},
	}

	parsed := parseSkillDocs("sample-craft", "Sample Craft", files)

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
		Slug:         "sample-craft",
		Title:        "Sample Craft",
		Path:         "/tmp/sample-craft",
		UserHome:     false,
		HasBlueprint: true,
		Files:        files,
	})

	if !analyzed.Summary.HasBlueprint {
		t.Fatalf("expected hasBlueprint=true")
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
  without mutating baba state.
- **Reviewing PR** -> (member) **Critic:** check invariants
- **Opening UI** -> (program) **Canvas:** render spatial view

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

	parsed := parseSkillDocs("edge-craft", "Edge Craft", files)

	if parsed.Thesis != "Every seam is explicit. Never hide I/O behind pure helpers." {
		t.Fatalf("unexpected thesis: %q", parsed.Thesis)
	}
	if parsed.Boundary != "Does not replace runtime tests. Always verify behavior." {
		t.Fatalf("unexpected boundary: %q", parsed.Boundary)
	}

	// Verify framings: Chief Architect (always), Inspector (lens from coroutine), Critic (member),
	// Canvas (program), Alpha Ref (synthesized reference from b.md), Beta Ref (reference from SKILL.md).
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
	if f, ok := byName["Canvas"]; !ok || f.Gate != GateProgram {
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

	requiredArrays := []string{"framings", "situations", "cues", "leaps", "taste", "diagnostics", "files"}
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
	for _, k := range []string{"userHome", "hasBlueprint", "mapped", "draft", "thesis", "posture"} {
		if _, ok := summaryMap[k]; !ok {
			t.Fatalf("missing required summary key %q", k)
		}
	}
	countsMap := summaryMap["counts"].(map[string]any)
	for _, k := range []string{"framings", "attend", "mute", "leaps", "taste", "flagged", "warnings"} {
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
	if !isDeadHeading("Salience Cues & Rules") {
		t.Fatalf("expected dead heading")
	}
	if isDeadHeading("Design Discipline") {
		t.Fatalf("expected non-dead heading")
	}
}
