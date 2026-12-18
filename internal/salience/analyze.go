// Pure Salience GFM promptware analyzer computing framing metrics, line budgets, diagnostics, and microscope views.
package salience

import (
	"fmt"
	"regexp"
	"strings"
)

const (
	// RootLineBudget is the maximum recommended line count for SKILL.md before root-bloat warns.
	RootLineBudget = 120
	// ApertureLimit is the maximum primitives per framing before aperture-overload warns.
	ApertureLimit = 14
)

var (
	centroidRE  = regexp.MustCompile(`(?i)\b(best practices|clean code|high quality|production[- ]ready|robust|scalable|seamless|thoughtful|world[- ]class)\b`)
	h2HeadingRE = regexp.MustCompile(`^##\s+(.+)$`)
	fenceMarkRE = regexp.MustCompile("^(```|~~~)")
)

// AnalyzeSkillInput holds the inputs needed to analyze a skill's promptware files.
type AnalyzeSkillInput struct {
	Slug    string
	Title   string
	Path    string
	Home    bool
	HasBaba bool
	Files   []PromptDoc
}

// AnalyzedSkill pairs the Level 1 workspace summary with the Level 2+ detail view.
type AnalyzedSkill struct {
	Summary SkillSummary    `json:"summary"`
	Detail  SkillDetailView `json:"detail"`
}

func findUnmappedHeadings(files []PromptDoc, mappedFiles map[string]bool) []UnmappedHeading {
	out := []UnmappedHeading{}
	for _, doc := range files {
		lines := strings.Split(strings.ReplaceAll(doc.Text, "\r\n", "\n"), "\n")
		inFence := false
		inFm := len(lines) > 0 && strings.TrimSpace(lines[0]) == "---"

		for i, raw := range lines {
			trimmed := strings.TrimSpace(raw)
			if inFm {
				if i > 0 && trimmed == "---" {
					inFm = false
				}
				continue
			}
			if fenceMarkRE.MatchString(trimmed) {
				inFence = !inFence
				continue
			}
			if inFence {
				continue
			}
			if m := h2HeadingRE.FindStringSubmatch(trimmed); m != nil && !mappedFiles[doc.File] {
				out = append(out, UnmappedHeading{
					Heading: strings.TrimSpace(m[1]),
					File:    doc.File,
					Line:    i + 1,
				})
			}
		}
	}
	return out
}

// AnalyzePromptSkill parses and analyzes a skill's promptware files into summary and detail views.
func AnalyzePromptSkill(input AnalyzeSkillInput) AnalyzedSkill {
	title := strings.TrimSpace(input.Title)
	if title == "" {
		title = DisplayTitle(input.Slug)
	}

	parsed := ParseSkillDocs(input.Slug, title, input.Files)
	annotatedFiles := make([]PromptDoc, 0, len(input.Files))
	fileLinesByName := make(map[string]int, len(input.Files))
	foundRoot := false
	rootLines := 0
	gatedLines := 0

	for _, doc := range input.Files {
		ad := PromptDoc{
			File:  doc.File,
			Lines: doc.Lines,
			Text:  doc.Text,
		}
		if kinds, ok := parsed.FileKinds[doc.File]; ok {
			ad.Kinds = kinds
		}
		annotatedFiles = append(annotatedFiles, ad)
		if _, seen := fileLinesByName[doc.File]; !seen {
			fileLinesByName[doc.File] = doc.Lines
		}
		if doc.File == "SKILL.md" {
			if !foundRoot {
				foundRoot = true
				rootLines = doc.Lines
			}
		} else {
			gatedLines += doc.Lines
		}
	}

	mappedDocFiles := make(map[string]bool)
	for i := range parsed.Framings {
		if parsed.Framings[i].Source != nil && parsed.Framings[i].Source.File != "" {
			mappedDocFiles[parsed.Framings[i].Source.File] = true
		}
	}
	for i := range parsed.Cues {
		if parsed.Cues[i].Source != nil && parsed.Cues[i].Source.File != "" {
			mappedDocFiles[parsed.Cues[i].Source.File] = true
		}
	}
	for i := range parsed.Leaps {
		if parsed.Leaps[i].Source != nil && parsed.Leaps[i].Source.File != "" {
			mappedDocFiles[parsed.Leaps[i].Source.File] = true
		}
	}
	for i := range parsed.Taste {
		if parsed.Taste[i].Source != nil && parsed.Taste[i].Source.File != "" {
			mappedDocFiles[parsed.Taste[i].Source.File] = true
		}
	}

	unmappedHeadings := findUnmappedHeadings(annotatedFiles, mappedDocFiles)
	mappedAnchors := len(parsed.Framings) + len(parsed.Cues) + len(parsed.Leaps) + len(parsed.Taste)
	mapped := mappedAnchors > 0
	draft := len(annotatedFiles) == 0

	mappedView := Mapped{
		Slug:       input.Slug,
		Framings:   parsed.Framings,
		Situations: parsed.Situations,
		Cues:       parsed.Cues,
		Leaps:      parsed.Leaps,
		Taste:      parsed.Taste,
	}

	enrichedFramings := make([]Framing, 0, len(parsed.Framings))
	for _, framing := range parsed.Framings {
		attend := 0
		mute := 0
		cueCount := 0
		for i := range parsed.Cues {
			if FramingKey(mappedView, parsed.Cues[i].Framing) == framing.ID {
				cueCount++
				if parsed.Cues[i].Kind == CueAttend {
					attend++
				} else if parsed.Cues[i].Kind == CueMute {
					mute++
				}
			}
		}
		leapCount := 0
		for i := range parsed.Leaps {
			if FramingKey(mappedView, parsed.Leaps[i].Framing) == framing.ID {
				leapCount++
			}
		}
		tasteCount := 0
		for i := range parsed.Taste {
			if FramingKey(mappedView, parsed.Taste[i].Framing) == framing.ID {
				tasteCount++
			}
		}
		primitives := cueCount + leapCount + tasteCount
		fileLines := rootLines
		if framing.Source != nil && framing.Source.File != "" {
			fileLines = fileLinesByName[framing.Source.File]
		}

		f := framing
		f.Metrics = &FramingMetrics{
			Primitives:  primitives,
			Attend:      attend,
			Mute:        mute,
			Suppress:    mute,
			WindowLines: fileLines,
			Overloaded:  primitives > ApertureLimit,
		}
		enrichedFramings = append(enrichedFramings, f)
	}

	diagnostics := []Diagnostic{}

	if rootLines > RootLineBudget {
		diagnostics = append(diagnostics, Diagnostic{
			Code:     DiagRootBloat,
			Severity: SeverityWarn,
			Summary:  fmt.Sprintf("SKILL.md is %d lines (budget %d)", rootLines, RootLineBudget),
			Detail:   "Move situation-specific material behind references/*.md gates so standing context stays sharp.",
			File:     "SKILL.md",
			Line:     1,
		})
	}

	alwaysCount := 0
	for i := range enrichedFramings {
		if enrichedFramings[i].Gate == GateAlways {
			alwaysCount++
		}
	}
	if alwaysCount > 1 {
		diagnostics = append(diagnostics, Diagnostic{
			Code:     DiagKVLeakage,
			Severity: SeverityWarn,
			Summary:  fmt.Sprintf("%d standing framings loaded at once", alwaysCount),
			Detail:   "Keep one standing framing in SKILL.md and place other lenses behind explicit situation gates.",
			File:     "SKILL.md",
		})
	}

	for i := range enrichedFramings {
		framing := enrichedFramings[i]
		if framing.Metrics != nil && framing.Metrics.Overloaded {
			diag := Diagnostic{
				Code:     DiagApertureOverload,
				Severity: SeverityWarn,
				Summary:  fmt.Sprintf(`Framing "%s" holds %d primitives`, framing.Name, framing.Metrics.Primitives),
				Detail:   fmt.Sprintf("Split across finer situational gates so no active lens exceeds %d operators.", ApertureLimit),
			}
			if framing.Source != nil {
				diag.File = framing.Source.File
				diag.Line = framing.Source.Line
			}
			diagnostics = append(diagnostics, diag)
		}
	}

	for _, doc := range annotatedFiles {
		lines := strings.Split(strings.ReplaceAll(doc.Text, "\r\n", "\n"), "\n")
		inFence := false
		inFm := len(lines) > 0 && strings.TrimSpace(lines[0]) == "---"

		for i, raw := range lines {
			trimmed := strings.TrimSpace(raw)
			if inFm {
				if i > 0 && trimmed == "---" {
					inFm = false
				}
				continue
			}
			if fenceMarkRE.MatchString(trimmed) {
				inFence = !inFence
				continue
			}
			if inFence {
				continue
			}
			if m := h2HeadingRE.FindStringSubmatch(trimmed); m != nil {
				heading := strings.TrimSpace(m[1])
				if IsDeadHeading(heading) {
					diagnostics = append(diagnostics, Diagnostic{
						Code:     DiagDeadHeading,
						Severity: SeverityNote,
						Summary:  fmt.Sprintf(`Dead bucket heading "%s"`, heading),
						Detail:   "Rename the heading to a concrete domain situation instead of a syntax label.",
						File:     doc.File,
						Line:     i + 1,
					})
				}
			}
		}
	}

	for i := range parsed.Taste {
		axis := parsed.Taste[i]
		if axis.Reject == "" && axis.Prefer == "" {
			diag := Diagnostic{
				Code:     DiagUnanchoredTaste,
				Severity: SeverityNote,
				Summary:  fmt.Sprintf(`Taste axis "%s > %s" has no concrete Reject/Prefer pair`, axis.Winner, axis.Loser),
				Detail:   "Anchor the sacrifice with an explicit Reject and Prefer contrast.",
			}
			if axis.Source != nil {
				diag.File = axis.Source.File
				diag.Line = axis.Source.Line
			}
			diagnostics = append(diagnostics, diag)
		}
	}

	for _, doc := range annotatedFiles {
		lines := strings.Split(strings.ReplaceAll(doc.Text, "\r\n", "\n"), "\n")
		for i, line := range lines {
			if m := centroidRE.FindStringSubmatch(line); m != nil {
				diagnostics = append(diagnostics, Diagnostic{
					Code:     DiagCentroidWords,
					Severity: SeverityNote,
					Summary:  fmt.Sprintf(`Generic centroid phrase "%s" in %s:%d`, m[1], doc.File, i+1),
					Detail:   "Replace vague quality adjectives with an observable cue or concrete trade-off.",
					File:     doc.File,
					Line:     i + 1,
				})
				break
			}
		}
	}

	warnings := 0
	for i := range diagnostics {
		if diagnostics[i].Severity == SeverityWarn {
			warnings++
		}
	}

	status := StatusOK
	if draft {
		status = StatusDraft
	} else if warnings > 0 {
		status = StatusWarn
	}

	posture := ""
	gates := make([]GateKind, 0, len(enrichedFramings))
	for i := range enrichedFramings {
		gates = append(gates, enrichedFramings[i].Gate)
		if posture == "" && enrichedFramings[i].Gate == GateAlways {
			posture = enrichedFramings[i].Name
		}
	}

	totalAttend := 0
	totalMute := 0
	for i := range parsed.Cues {
		if parsed.Cues[i].Kind == CueAttend {
			totalAttend++
		} else if parsed.Cues[i].Kind == CueMute {
			totalMute++
		}
	}

	budget := SkillBudget{
		RootLines:        rootLines,
		GatedLines:       gatedLines,
		MappedAnchors:    mappedAnchors,
		UnmappedHeadings: unmappedHeadings,
	}

	summary := SkillSummary{
		At:      "/skills/" + input.Slug,
		Slug:    input.Slug,
		Title:   title,
		Path:    input.Path,
		Home:    input.Home,
		HasBaba: input.HasBaba,
		Thesis:  parsed.Thesis,
		Posture: posture,
		Gates:   gates,
		Mapped:  mapped,
		Draft:   draft,
		Status:  status,
		Counts: SkillCounts{
			Framings:   len(enrichedFramings),
			Attend:     totalAttend,
			Mute:       totalMute,
			Leaps:      len(parsed.Leaps),
			Taste:      len(parsed.Taste),
			OpenWinces: 0,
			Flagged:    0,
			Warnings:   warnings,
		},
		Budget: SkillSummaryBudget{
			RootLines:  rootLines,
			GatedLines: gatedLines,
		},
	}

	detail := SkillDetailView{
		At:          "/skills/" + input.Slug,
		Slug:        input.Slug,
		Title:       title,
		Path:        input.Path,
		HasBaba:     input.HasBaba,
		Thesis:      parsed.Thesis,
		Boundary:    parsed.Boundary,
		Mapped:      mapped,
		Draft:       draft,
		Status:      status,
		Budget:      budget,
		Framings:    enrichedFramings,
		Situations:  parsed.Situations,
		Cues:        parsed.Cues,
		Leaps:       parsed.Leaps,
		Taste:       parsed.Taste,
		Winces:      []Wince{},
		Diagnostics: diagnostics,
		Files:       annotatedFiles,
	}

	return AnalyzedSkill{
		Summary: summary,
		Detail:  detail,
	}
}
