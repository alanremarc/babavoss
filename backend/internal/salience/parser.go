// Deterministic Salience GFM parser extracting framings, gates, cues, leaps, taste axes, boundaries, and per-line kinds.
package salience

import (
	"fmt"
	"regexp"
	"sort"
	"strings"
)

// ParsedSkill holds all deterministic Salience GFM structures parsed from a skill's markdown docs.
type ParsedSkill struct {
	Thesis     string                      `json:"thesis"`
	Boundary   string                      `json:"boundary"`
	Framings   []Framing                   `json:"framings"`
	Situations []Situation                 `json:"situations"`
	Cues       []Cue                       `json:"cues"`
	Leaps      []Leap                      `json:"leaps"`
	Taste      []TasteAxis                 `json:"taste"`
	LineKinds  map[string]map[int]LineKind `json:"lineKinds"`
	FileKinds  map[string][]LineKind       `json:"fileKinds"`
}

// SalientLineKinds is the set of line classifications representing Salience GFM primitives.
var SalientLineKinds = map[LineKind]bool{
	LineKindFraming:  true,
	LineKindGate:     true,
	LineKindAttend:   true,
	LineKindMute:     true,
	LineKindLeap:     true,
	LineKindTaste:    true,
	LineKindBoundary: true,
}

// IsSalientLineKind reports whether a line kind is one of the salient GFM primitives.
func IsSalientLineKind(k LineKind) bool {
	return SalientLineKinds[k]
}

var (
	boundaryBulletRE  = regexp.MustCompile(`(?i)^\s*[-*]\s+\*\*Boundary:?\*\*\s*:?\s*(.+)$`)
	boundaryQuoteRE   = regexp.MustCompile(`(?i)^\s*>\s*\*\*Boundary:?\*\*\s*:?\s*(.+)$`)
	refGateRE         = regexp.MustCompile(`^\s*[-*]\s+\*\*(.+?):?\*\*\s*(?:→|->)\s*(?:[^\[\n]*)\[([^\]]+)\]\(((?:\./)?(?:references/)?[a-zA-Z0-9._-]+\.md)\)(.*)$`)
	inlineGateRE      = regexp.MustCompile(`^\s*[-*]\s+\*\*(.+?):?\*\*\s*(?:→|->)\s*\((lens|coroutine|member|surface)\)\s*(?:\*\*(.+?):?\*\*\s*:?\s*)?(.+)$`)
	blockquoteRE      = regexp.MustCompile(`^\s*>\s?(.*)$`)
	boldPrefixRE      = regexp.MustCompile(`(?s)^\*\*(.+?):?\*\*\s*:?\s*(.+)$`)
	cueRE             = regexp.MustCompile(`(?i)^\s?[-*]\s+\*\*(Attend|Mute)\s*(?:—|--|-|:)\s*(.+?):?\*\*\s*:?\s*(.*)$`)
	leapRE            = regexp.MustCompile(`^\s?[-*]\s+~~(.+?)~~\s*(?:→|->)\s*\*\*(.+?):?\*\*\s*:?\s*(.*)$`)
	tasteRE           = regexp.MustCompile(`^\s?[-*]\s+\*\*([^>*\n]+?)\s+>\s+([^:*\n]+?):?\*\*\s*:?\s*(.*)$`)
	tasteSubRE        = regexp.MustCompile(`(?i)^(?:\s{2,}|\t)[-*]\s+\*\*(Reject|Prefer):?\*\*\s*:?\s*(.+)$`)
	tasteGuardRE      = regexp.MustCompile(`(?i)^(?:attend|mute|boundary)\b`)
	headingRE         = regexp.MustCompile(`^(#{1,6})\s+(.+)$`)
	h1RE              = regexp.MustCompile(`^#\s+(.+)$`)
	fenceOpenRE       = regexp.MustCompile("^\\s*(`{3,}|~{3,})")
	plainContIndentRE = regexp.MustCompile(`^(?: {2,}|\t)`)
	plainContBlockRE  = regexp.MustCompile("^(?:[-*+]\\s|\\d+\\.\\s|#{1,6}\\s|>|```|~~~|\\|)")
	trailingHashesRE  = regexp.MustCompile(`\s+#+\s*$`)
	whyDashPrefixRE   = regexp.MustCompile(`^(?:—|--)\s*`)
	mdMarkupRE        = regexp.MustCompile("[`*_~]")
	deadHeadingSepRE  = regexp.MustCompile(`(?i)(?:\s+|&|/|\+|,|-|—|:|\band\b|\bor\b|\bin\b|\bof\b|\bfor\b)+`)
	deadHeadingTokRE  = regexp.MustCompile(`(?i)^(?:salience|field|map|cues?|signals?|winces?|detectors?|attend|mute|leaps?|judgements?|judgments?|taste|axes|pairs?|sacrifices?|primitives?|operators?|standing|invariants?|rules?|guidelines?|notes?|principles?|heuristics?)$`)
)

// IsDeadHeading reports whether an H2 heading merely repeats syntax/operator bucket labels
// instead of naming a concrete domain situation.
func IsDeadHeading(heading string) bool {
	stripped := mdMarkupRE.ReplaceAllString(heading, "")
	rawWords := deadHeadingSepRE.Split(stripped, -1)
	words := make([]string, 0, len(rawWords))
	for _, w := range rawWords {
		w = strings.TrimSpace(w)
		if w != "" {
			words = append(words, w)
		}
	}
	if len(words) == 0 {
		return false
	}
	for _, w := range words {
		if !deadHeadingTokRE.MatchString(w) {
			return false
		}
	}
	return true
}

// NextID generates a deterministic unique kebab-case identifier within a section.
func NextID(base string, used map[string]bool, fallback string) string {
	stem := ToSlug(base)
	if stem == "" {
		stem = fallback
	}
	candidate := stem
	n := 2
	for used[candidate] {
		candidate = fmt.Sprintf("%s-%d", stem, n)
		n++
	}
	used[candidate] = true
	return candidate
}

func clean(value string) string {
	return strings.Join(strings.Fields(value), " ")
}

func stripColon(value string) string {
	return strings.TrimSpace(strings.TrimSuffix(clean(value), ":"))
}

func cleanHeading(value string) string {
	s := trailingHashesRE.ReplaceAllString(value, "")
	s = strings.ReplaceAll(s, "`", "")
	return clean(s)
}

func cleanWhy(first string, continuations []string) string {
	head := whyDashPrefixRE.ReplaceAllString(clean(first), "")
	parts := make([]string, 0, 1+len(continuations))
	if head != "" {
		parts = append(parts, head)
	}
	for _, c := range continuations {
		if cleaned := clean(c); cleaned != "" {
			parts = append(parts, cleaned)
		}
	}
	return strings.Join(parts, " ")
}

func splitLines(text string) []string {
	if text == "" {
		return []string{}
	}
	normalized := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	if normalized[len(normalized)-1] == "" {
		return normalized[:len(normalized)-1]
	}
	return normalized
}

func frontmatterEndIndex(lines []string) int {
	if len(lines) < 2 || strings.TrimSpace(lines[0]) != "---" {
		return -1
	}
	for i := 1; i < len(lines); i++ {
		if strings.TrimSpace(lines[i]) == "---" {
			return i
		}
	}
	return -1
}

func isFenceClose(line string, fenceChar byte, fenceLen int) bool {
	trimmed := strings.TrimSpace(line)
	if len(trimmed) < fenceLen {
		return false
	}
	for i := 0; i < len(trimmed); i++ {
		if trimmed[i] != fenceChar {
			return false
		}
	}
	return true
}

func isPlainContinuation(line string) bool {
	if !plainContIndentRE.MatchString(line) {
		return false
	}
	trimmed := strings.TrimSpace(line)
	if trimmed == "" {
		return false
	}
	if plainContBlockRE.MatchString(trimmed) {
		return false
	}
	return true
}

func stemFromFile(file, fallbackTitle, slug string) string {
	if file == "SKILL.md" {
		if t := strings.TrimSpace(fallbackTitle); t != "" {
			return t
		}
		return DisplayTitle(slug)
	}
	parts := strings.Split(file, "/")
	base := parts[len(parts)-1]
	stem := base
	if len(stem) >= 3 && strings.EqualFold(stem[len(stem)-3:], ".md") {
		stem = stem[:len(stem)-3]
	}
	return DisplayTitle(stem)
}

type refDocInspection struct {
	hasFramingBlockquote bool
	firstH1              string
	firstH1Line          int
}

func inspectRefDoc(lines []string) refDocInspection {
	fmEnd := frontmatterEndIndex(lines)
	var fenceChar byte
	fenceLen := 0
	var out refDocInspection

	for i := 0; i < len(lines); i++ {
		if i <= fmEnd {
			continue
		}
		raw := lines[i]
		trimmed := strings.TrimSpace(raw)

		if fenceChar != 0 {
			if isFenceClose(raw, fenceChar, fenceLen) {
				fenceChar = 0
				fenceLen = 0
			}
			continue
		}

		if fenceOpen := fenceOpenRE.FindStringSubmatch(raw); fenceOpen != nil {
			fenceChar = fenceOpen[1][0]
			fenceLen = len(fenceOpen[1])
			continue
		}

		if out.firstH1 == "" {
			if heading := h1RE.FindStringSubmatch(trimmed); heading != nil {
				out.firstH1 = cleanHeading(heading[1])
				out.firstH1Line = i + 1
			}
		}

		if !out.hasFramingBlockquote && blockquoteRE.MatchString(raw) {
			if boundaryQuoteRE.MatchString(raw) {
				for i+1 < len(lines) {
					nextRaw := lines[i+1]
					nextQuote := blockquoteRE.FindStringSubmatch(nextRaw)
					if nextQuote == nil || boundaryQuoteRE.MatchString(nextRaw) {
						break
					}
					nextText := clean(nextQuote[1])
					if nextText == "" || boldPrefixRE.MatchString(nextText) {
						break
					}
					i++
				}
				continue
			}

			qMatch := blockquoteRE.FindStringSubmatch(raw)
			if qMatch != nil && clean(qMatch[1]) != "" {
				out.hasFramingBlockquote = true
			}
		}
	}

	return out
}

type refGateMatch struct {
	trigger string
	refPath string
}

func refGate(raw, file string) *refGateMatch {
	match := refGateRE.FindStringSubmatch(raw)
	if match == nil {
		return nil
	}
	link := strings.TrimPrefix(match[3], "./")
	var refPath string
	if strings.HasPrefix(link, "references/") {
		refPath = link
	} else if strings.HasPrefix(file, "references/") {
		refPath = "references/" + link
	}
	if refPath == "" || refPath == file {
		return nil
	}
	return &refGateMatch{
		trigger: stripColon(match[1]),
		refPath: refPath,
	}
}

func collectGates(ordered []PromptDoc) (map[string]string, map[string]SourceAnchor) {
	refTriggers := make(map[string]string)
	refGateSource := make(map[string]SourceAnchor)

	for _, doc := range ordered {
		lines := splitLines(doc.Text)
		fmEnd := frontmatterEndIndex(lines)
		var fenceChar byte
		fenceLen := 0

		for i := fmEnd + 1; i < len(lines); i++ {
			raw := lines[i]
			if fenceChar != 0 {
				if isFenceClose(raw, fenceChar, fenceLen) {
					fenceChar = 0
					fenceLen = 0
				}
				continue
			}
			if fenceOpen := fenceOpenRE.FindStringSubmatch(raw); fenceOpen != nil {
				fenceChar = fenceOpen[1][0]
				fenceLen = len(fenceOpen[1])
				continue
			}
			gate := refGate(raw, doc.File)
			if gate == nil {
				continue
			}
			if _, exists := refTriggers[gate.refPath]; exists {
				continue
			}
			refTriggers[gate.refPath] = gate.trigger
			refGateSource[gate.refPath] = SourceAnchor{
				File:  doc.File,
				Line:  i + 1,
				Quote: strings.TrimSpace(raw),
			}
		}
	}

	return refTriggers, refGateSource
}

// ParseSkillDocs deterministically parses Salience GFM primitives and per-line kinds from a skill's markdown docs.
func ParseSkillDocs(slug, fallbackTitle string, files []PromptDoc) ParsedSkill {
	ordered := make([]PromptDoc, len(files))
	copy(ordered, files)
	sort.SliceStable(ordered, func(i, j int) bool {
		a, b := ordered[i].File, ordered[j].File
		if a == "SKILL.md" && b != "SKILL.md" {
			return true
		}
		if b == "SKILL.md" && a != "SKILL.md" {
			return false
		}
		return compareNames(a, b) < 0
	})

	thesis := ""
	boundary := ""
	framings := []Framing{}
	situations := []Situation{}
	cues := []Cue{}
	leaps := []Leap{}
	taste := []TasteAxis{}
	usedFramingIDs := make(map[string]bool)
	usedSituationIDs := make(map[string]bool)
	usedCueIDs := make(map[string]bool)
	usedLeapIDs := make(map[string]bool)
	usedTasteIDs := make(map[string]bool)
	situationBySection := make(map[string]Situation)
	refTriggers, refGateSource := collectGates(ordered)
	lineKinds := make(map[string]map[int]LineKind, len(ordered))
	fileKinds := make(map[string][]LineKind, len(ordered))

	for _, doc := range ordered {
		lines := splitLines(doc.Text)
		kinds := make([]LineKind, len(lines))
		for idx := range kinds {
			kinds[idx] = LineKindMechanics
		}
		fmEnd := frontmatterEndIndex(lines)
		isRoot := doc.File == "SKILL.md"
		var fenceChar byte
		fenceLen := 0
		activeFramingID := ""
		nearestHeading := ""
		currentH2 := ""
		currentH2Line := 0
		currentH2Quote := ""
		seenRootBlockquote := false

		activeSituation := func() string {
			if currentH2 == "" || IsDeadHeading(currentH2) {
				return ""
			}
			sectionKey := fmt.Sprintf("%s::%s::%d", doc.File, activeFramingID, currentH2Line)
			if _, exists := situationBySection[sectionKey]; !exists {
				id := NextID(currentH2, usedSituationIDs, fmt.Sprintf("situation-%d", len(situations)+1))
				entry := Situation{
					ID:      id,
					Framing: activeFramingID,
					When:    currentH2,
					Source: &SourceAnchor{
						File:  doc.File,
						Line:  currentH2Line,
						Quote: currentH2Quote,
					},
				}
				situations = append(situations, entry)
				situationBySection[sectionKey] = entry
			}
			return currentH2
		}

		// If SKILL.md gated this reference file but the ref has no framing blockquote, synthesize one before scanning its items.
		if !isRoot {
			if trigger, hasTrigger := refTriggers[doc.File]; hasTrigger {
				inspected := inspectRefDoc(lines)
				if !inspected.hasFramingBlockquote {
					name := inspected.firstH1
					if name == "" {
						name = stemFromFile(doc.File, fallbackTitle, slug)
					}
					id := NextID(name, usedFramingIDs, fmt.Sprintf("framing-%d", len(framings)+1))
					var source *SourceAnchor
					if gateSrc, ok := refGateSource[doc.File]; ok {
						srcCopy := gateSrc
						source = &srcCopy
					} else {
						source = &SourceAnchor{File: doc.File, Line: inspected.firstH1Line}
					}
					framings = append(framings, Framing{
						ID:      id,
						Name:    name,
						When:    trigger,
						Stance:  "",
						Gate:    GateReference,
						File:    doc.File,
						Source:  source,
						Flagged: false,
					})
					activeFramingID = id
				}
			}
		}

		for i := 0; i < len(lines); i++ {
			raw := lines[i]
			trimmed := strings.TrimSpace(raw)
			lineNo := i + 1

			if i <= fmEnd {
				kinds[i] = LineKindMeta
				continue
			}

			if fenceChar != 0 {
				if trimmed != "" {
					kinds[i] = LineKindMechanics
				} else {
					kinds[i] = LineKindEmpty
				}
				if isFenceClose(raw, fenceChar, fenceLen) {
					fenceChar = 0
					fenceLen = 0
				}
				continue
			}

			if fenceOpen := fenceOpenRE.FindStringSubmatch(raw); fenceOpen != nil {
				fenceChar = fenceOpen[1][0]
				fenceLen = len(fenceOpen[1])
				kinds[i] = LineKindMechanics
				continue
			}

			if trimmed == "" {
				kinds[i] = LineKindEmpty
				continue
			}

			if headingMatch := headingRE.FindStringSubmatch(trimmed); headingMatch != nil {
				level := len(headingMatch[1])
				headingText := cleanHeading(headingMatch[2])
				nearestHeading = headingText
				if level == 1 {
					currentH2 = ""
					currentH2Line = 0
					currentH2Quote = ""
				} else if level == 2 {
					currentH2 = headingText
					currentH2Line = lineNo
					currentH2Quote = trimmed
				}
				kinds[i] = LineKindHeading
				continue
			}

			// 1a. Boundary blockquote.
			if boundaryQuote := boundaryQuoteRE.FindStringSubmatch(raw); boundaryQuote != nil {
				parts := []string{clean(boundaryQuote[1])}
				kinds[i] = LineKindBoundary
				for i+1 < len(lines) {
					nextRaw := lines[i+1]
					nextQuote := blockquoteRE.FindStringSubmatch(nextRaw)
					if nextQuote == nil || boundaryQuoteRE.MatchString(nextRaw) {
						break
					}
					nextText := clean(nextQuote[1])
					if nextText == "" || boldPrefixRE.MatchString(nextText) {
						break
					}
					parts = append(parts, nextText)
					i++
					kinds[i] = LineKindBoundary
				}
				if boundary == "" {
					boundary = clean(strings.Join(parts, " "))
				}
				continue
			}

			// 3. Framing blockquote (consecutive > lines excluding > **Boundary:**).
			if quoteStart := blockquoteRE.FindStringSubmatch(raw); quoteStart != nil {
				quoteIndices := []int{i}
				quoteParts := []string{}
				if firstPart := clean(quoteStart[1]); firstPart != "" {
					quoteParts = append(quoteParts, firstPart)
				}
				for i+1 < len(lines) {
					nextRaw := lines[i+1]
					if boundaryQuoteRE.MatchString(nextRaw) {
						break
					}
					nextQuote := blockquoteRE.FindStringSubmatch(nextRaw)
					if nextQuote == nil {
						break
					}
					i++
					quoteIndices = append(quoteIndices, i)
					if nextText := clean(nextQuote[1]); nextText != "" {
						quoteParts = append(quoteParts, nextText)
					}
				}

				merged := clean(strings.Join(quoteParts, " "))
				if merged == "" {
					for _, idx := range quoteIndices {
						kinds[idx] = LineKindEmpty
					}
					continue
				}

				for _, idx := range quoteIndices {
					kinds[idx] = LineKindFraming
				}

				var name, stance string
				if boldPrefix := boldPrefixRE.FindStringSubmatch(merged); boldPrefix != nil {
					name = stripColon(boldPrefix[1])
					stance = clean(boldPrefix[2])
				} else {
					name = nearestHeading
					if name == "" {
						name = stemFromFile(doc.File, fallbackTitle, slug)
					}
					stance = merged
				}

				gate := GateReference
				if isRoot {
					gate = GateAlways
				}
				isFirstRoot := isRoot && !seenRootBlockquote
				var when string
				if isRoot {
					if currentH2 != "" {
						when = currentH2
					} else if isFirstRoot {
						when = "Always active when skill loads"
					}
				} else {
					when = refTriggers[doc.File]
				}

				id := NextID(name, usedFramingIDs, fmt.Sprintf("framing-%d", len(framings)+1))
				framings = append(framings, Framing{
					ID:     id,
					Name:   name,
					When:   when,
					Stance: stance,
					Gate:   gate,
					Source: &SourceAnchor{
						File:  doc.File,
						Line:  lineNo,
						Quote: trimmed,
					},
					Flagged: false,
				})
				activeFramingID = id
				if isFirstRoot {
					seenRootBlockquote = true
					thesis = stance
				}
				continue
			}

			// 1b. Boundary bullet.
			if boundaryBullet := boundaryBulletRE.FindStringSubmatch(raw); boundaryBullet != nil {
				parts := []string{clean(boundaryBullet[1])}
				kinds[i] = LineKindBoundary
				for i+1 < len(lines) && isPlainContinuation(lines[i+1]) {
					i++
					parts = append(parts, clean(lines[i]))
					kinds[i] = LineKindBoundary
				}
				if boundary == "" {
					boundary = clean(strings.Join(parts, " "))
				}
				continue
			}

			// 2a. Reference Gate dispatch bullet.
			if refGate(raw, doc.File) != nil {
				kinds[i] = LineKindGate
				continue
			}

			// 2b. Inline Role / State Gate bullet (lens, coroutine, member, or surface).
			if inlineGate := inlineGateRE.FindStringSubmatch(raw); inlineGate != nil {
				when := stripColon(inlineGate[1])
				rawGate := strings.ToLower(inlineGate[2])
				var gate GateKind
				if rawGate == "coroutine" {
					gate = GateLens
				} else {
					gate = GateKind(rawGate)
				}
				name := stripColon(inlineGate[3])
				if name == "" {
					name = stripColon(inlineGate[1])
				}
				parts := []string{clean(inlineGate[4])}
				kinds[i] = LineKindGate
				for i+1 < len(lines) && isPlainContinuation(lines[i+1]) {
					i++
					parts = append(parts, clean(lines[i]))
					kinds[i] = LineKindGate
				}
				id := NextID(name, usedFramingIDs, fmt.Sprintf("framing-%d", len(framings)+1))
				framings = append(framings, Framing{
					ID:     id,
					Name:   name,
					When:   when,
					Stance: clean(strings.Join(parts, " ")),
					Gate:   gate,
					Source: &SourceAnchor{
						File:  doc.File,
						Line:  lineNo,
						Quote: trimmed,
					},
					Flagged: false,
				})
				continue
			}

			// 4. Salience Cue bullet (Attend — / Mute —).
			if cueMatch := cueRE.FindStringSubmatch(raw); cueMatch != nil {
				kind := CueKind(strings.ToLower(cueMatch[1]))
				signal := stripColon(cueMatch[2])
				continuations := []string{}
				kinds[i] = LineKind(kind)
				for i+1 < len(lines) && isPlainContinuation(lines[i+1]) {
					i++
					continuations = append(continuations, lines[i])
					kinds[i] = LineKind(kind)
				}
				why := cleanWhy(cueMatch[3], continuations)
				id := NextID(signal, usedCueIDs, fmt.Sprintf("%s-%d", kind, len(cues)+1))
				situation := activeSituation()
				cues = append(cues, Cue{
					ID:        id,
					Kind:      kind,
					Framing:   activeFramingID,
					Situation: situation,
					Signal:    signal,
					Why:       why,
					Source: &SourceAnchor{
						File:  doc.File,
						Line:  lineNo,
						Quote: trimmed,
					},
					Flagged: false,
				})
				continue
			}

			// 5. Leap in Judgement bullet (~~Naive~~ → **Leap:** Consequence).
			if leapMatch := leapRE.FindStringSubmatch(raw); leapMatch != nil {
				naive := clean(leapMatch[1])
				leapText := stripColon(leapMatch[2])
				continuations := []string{}
				kinds[i] = LineKindLeap
				for i+1 < len(lines) && isPlainContinuation(lines[i+1]) {
					i++
					continuations = append(continuations, lines[i])
					kinds[i] = LineKindLeap
				}
				consequence := cleanWhy(leapMatch[3], continuations)
				id := NextID(leapText, usedLeapIDs, fmt.Sprintf("leap-%d", len(leaps)+1))
				situation := activeSituation()
				leaps = append(leaps, Leap{
					ID:          id,
					Framing:     activeFramingID,
					Situation:   situation,
					Naive:       naive,
					Leap:        leapText,
					Consequence: consequence,
					Source: &SourceAnchor{
						File:  doc.File,
						Line:  lineNo,
						Quote: trimmed,
					},
					Flagged: false,
				})
				continue
			}

			// 6. Encoded Taste bullet (**Winner > Loser:** + nested Reject / Prefer).
			if tasteMatch := tasteRE.FindStringSubmatch(raw); tasteMatch != nil &&
				!tasteGuardRE.MatchString(clean(tasteMatch[1])) &&
				refGate(raw, doc.File) == nil {
				winner := clean(tasteMatch[1])
				loser := stripColon(tasteMatch[2])
				reject := ""
				prefer := ""
				kinds[i] = LineKindTaste
				for i+1 < len(lines) {
					subMatch := tasteSubRE.FindStringSubmatch(lines[i+1])
					if subMatch == nil {
						break
					}
					i++
					kinds[i] = LineKindTaste
					subKind := strings.ToLower(subMatch[1])
					subParts := []string{clean(subMatch[2])}
					for i+1 < len(lines) && isPlainContinuation(lines[i+1]) {
						i++
						subParts = append(subParts, clean(lines[i]))
						kinds[i] = LineKindTaste
					}
					joined := clean(strings.Join(subParts, " "))
					if subKind == "reject" {
						reject = joined
					} else {
						prefer = joined
					}
				}
				id := NextID(winner+"-over-"+loser, usedTasteIDs, fmt.Sprintf("taste-%d", len(taste)+1))
				situation := activeSituation()
				taste = append(taste, TasteAxis{
					ID:        id,
					Framing:   activeFramingID,
					Situation: situation,
					Winner:    winner,
					Loser:     loser,
					Reject:    reject,
					Prefer:    prefer,
					Source: &SourceAnchor{
						File:  doc.File,
						Line:  lineNo,
						Quote: trimmed,
					},
					Flagged: false,
				})
				continue
			}

			kinds[i] = LineKindMechanics
		}

		byLine := make(map[int]LineKind, len(kinds))
		for idx, kind := range kinds {
			byLine[idx+1] = kind
		}
		lineKinds[doc.File] = byLine
		fileKinds[doc.File] = kinds
	}

	return ParsedSkill{
		Thesis:     thesis,
		Boundary:   boundary,
		Framings:   framings,
		Situations: situations,
		Cues:       cues,
		Leaps:      leaps,
		Taste:      taste,
		LineKinds:  lineKinds,
		FileKinds:  fileKinds,
	}
}
