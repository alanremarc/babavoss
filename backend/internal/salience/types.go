// Pure Salience GFM promptware types, slug/title helpers, line counter, and frontmatter parser.
package salience

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// LineKind classifies a single line of a Salience GFM markdown document.
type LineKind string

const (
	LineKindMeta      LineKind = "meta"
	LineKindHeading   LineKind = "heading"
	LineKindFraming   LineKind = "framing"
	LineKindGate      LineKind = "gate"
	LineKindAttend    LineKind = "attend"
	LineKindMute      LineKind = "mute"
	LineKindLeap      LineKind = "leap"
	LineKindTaste     LineKind = "taste"
	LineKindBoundary  LineKind = "boundary"
	LineKindMechanics LineKind = "mechanics"
	LineKindEmpty     LineKind = "empty"
)

// SourceAnchor locates a parsed Salience GFM primitive in a skill markdown file.
type SourceAnchor struct {
	File  string `json:"file"`
	Line  int    `json:"line,omitempty"`
	Quote string `json:"quote,omitempty"`
}

// GateKind describes how a framing enters context.
type GateKind string

const (
	GateAlways    GateKind = "always"
	GateReference GateKind = "reference"
	GateLens      GateKind = "lens"
	GateMember    GateKind = "member"
	GateSurface   GateKind = "surface"
)

// CueKind distinguishes foregrounding ("attend") and disarming ("mute") cues.
type CueKind string

const (
	CueAttend CueKind = "attend"
	CueMute   CueKind = "mute"
)

// FramingMetrics summarizes operator density and line window for a framing.
type FramingMetrics struct {
	Primitives  int  `json:"primitives"`
	Attend      int  `json:"attend"`
	Mute        int  `json:"mute"`
	Suppress    int  `json:"suppress"`
	WindowLines int  `json:"windowLines"`
	Overloaded  bool `json:"overloaded"`
}

// Framing represents a standing or gated perceptual lens in a skill.
type Framing struct {
	ID      string          `json:"id"`
	Name    string          `json:"name"`
	When    string          `json:"when"`
	Stance  string          `json:"stance"`
	Gate    GateKind        `json:"gate"`
	File    string          `json:"file,omitempty"`
	Source  *SourceAnchor   `json:"source,omitempty"`
	Flagged bool            `json:"flagged"`
	Metrics *FramingMetrics `json:"metrics,omitempty"`
}

// Situation represents a domain moment heading (`## <When>`) within a framing.
type Situation struct {
	ID      string        `json:"id"`
	Framing string        `json:"framing"`
	When    string        `json:"when"`
	Source  *SourceAnchor `json:"source,omitempty"`
}

// Cue represents an Attend or Mute salience cue.
type Cue struct {
	ID        string        `json:"id"`
	Kind      CueKind       `json:"kind"`
	Framing   string        `json:"framing"`
	Situation string        `json:"situation,omitempty"`
	Signal    string        `json:"signal"`
	Why       string        `json:"why"`
	Source    *SourceAnchor `json:"source,omitempty"`
	Flagged   bool          `json:"flagged"`
}

// Leap represents a leap in judgement (`~~Naive~~ -> **Leap:** Consequence`).
type Leap struct {
	ID          string        `json:"id"`
	Framing     string        `json:"framing"`
	Situation   string        `json:"situation,omitempty"`
	Naive       string        `json:"naive"`
	Leap        string        `json:"leap"`
	Consequence string        `json:"consequence"`
	Source      *SourceAnchor `json:"source,omitempty"`
	Flagged     bool          `json:"flagged"`
}

// TasteAxis represents an encoded sacrifice pair (`**Winner > Loser:**`) with Reject/Prefer anchors.
type TasteAxis struct {
	ID        string        `json:"id"`
	Framing   string        `json:"framing"`
	Situation string        `json:"situation,omitempty"`
	Winner    string        `json:"winner"`
	Loser     string        `json:"loser"`
	Reject    string        `json:"reject"`
	Prefer    string        `json:"prefer"`
	Source    *SourceAnchor `json:"source,omitempty"`
	Flagged   bool          `json:"flagged"`
}

// WinceKind categorizes a recorded friction wince.
type WinceKind string

const (
	WinceCut   WinceKind = "cut"
	WinceMute  WinceKind = "mute"
	WinceLeap  WinceKind = "leap"
	WinceTaste WinceKind = "taste"
	WinceScope WinceKind = "scope"
	WinceGate  WinceKind = "gate"
)

// Wince records an observed promptware friction point.
type Wince struct {
	ID         int       `json:"id"`
	Text       string    `json:"text"`
	Context    string    `json:"context"`
	Actor      string    `json:"actor"`
	Judge      string    `json:"judge,omitempty"`
	Kind       WinceKind `json:"kind,omitempty"`
	ResolvedBy string    `json:"resolvedBy"`
}

// PromptDoc holds a raw promptware markdown document and optional per-line classification.
type PromptDoc struct {
	File  string     `json:"file"`
	Lines int        `json:"lines"`
	Text  string     `json:"text"`
	Kinds []LineKind `json:"kinds,omitempty"`
}

// DiagnosticCode identifies a Salience GFM lint rule.
type DiagnosticCode string

const (
	DiagKVLeakage        DiagnosticCode = "kv-leakage"
	DiagRootBloat        DiagnosticCode = "root-bloat"
	DiagBlindPrior       DiagnosticCode = "blind-prior"
	DiagUnanchoredTaste  DiagnosticCode = "unanchored-taste"
	DiagStrawmanTaste    DiagnosticCode = "strawman-taste"
	DiagCentroidWords    DiagnosticCode = "centroid-words"
	DiagUnmappedSections DiagnosticCode = "unmapped-sections"
	DiagApertureOverload DiagnosticCode = "aperture-overload"
	DiagDeadHeading      DiagnosticCode = "dead-heading"
)

// DiagnosticSeverity is either "warn" or "note".
type DiagnosticSeverity string

const (
	SeverityWarn DiagnosticSeverity = "warn"
	SeverityNote DiagnosticSeverity = "note"
)

// Diagnostic represents a single analyzer warning or note.
type Diagnostic struct {
	Code     DiagnosticCode     `json:"code"`
	Severity DiagnosticSeverity `json:"severity"`
	Summary  string             `json:"summary"`
	Detail   string             `json:"detail"`
	File     string             `json:"file,omitempty"`
	Line     int                `json:"line,omitempty"`
}

// UnmappedHeading identifies an H2 heading in a document with no mapped Salience GFM primitives.
type UnmappedHeading struct {
	Heading string `json:"heading"`
	File    string `json:"file"`
	Line    int    `json:"line"`
}

// SkillBudget summarizes line counts and mapping coverage for a skill.
type SkillBudget struct {
	RootLines        int               `json:"rootLines"`
	GatedLines       int               `json:"gatedLines"`
	MappedAnchors    int               `json:"mappedAnchors"`
	UnmappedHeadings []UnmappedHeading `json:"unmappedHeadings"`
}

// SkillStatus is the overall health status of a promptware skill.
type SkillStatus string

const (
	StatusOK    SkillStatus = "ok"
	StatusWarn  SkillStatus = "warn"
	StatusDraft SkillStatus = "draft"
)

// SkillCounts aggregates primitive and issue counts for workspace rows.
type SkillCounts struct {
	Framings   int `json:"framings"`
	Attend     int `json:"attend"`
	Mute       int `json:"mute"`
	Leaps      int `json:"leaps"`
	Taste      int `json:"taste"`
	OpenWinces int `json:"openWinces"`
	Flagged    int `json:"flagged"`
	Warnings   int `json:"warnings"`
}

// SkillSummaryBudget is the compact line budget included in SkillSummary.
type SkillSummaryBudget struct {
	RootLines  int `json:"rootLines"`
	GatedLines int `json:"gatedLines"`
}

// SkillSummary is the Level 1 workspace row for a skill.
type SkillSummary struct {
	At      string             `json:"at"`
	Slug    string             `json:"slug"`
	Title   string             `json:"title"`
	Path    string             `json:"path"`
	Home    bool               `json:"home"`
	HasBaba bool               `json:"hasBaba"`
	Thesis  string             `json:"thesis"`
	Posture string             `json:"posture"`
	Gates   []GateKind         `json:"gates"`
	Mapped  bool               `json:"mapped"`
	Draft   bool               `json:"draft"`
	Status  SkillStatus        `json:"status"`
	Counts  SkillCounts        `json:"counts"`
	Budget  SkillSummaryBudget `json:"budget"`
}

// SkillsView is the response payload for GET /__api/promptware.
type SkillsView struct {
	Title   string         `json:"title"`
	How     string         `json:"how"`
	Project string         `json:"project"`
	Skills  []SkillSummary `json:"skills"`
}

// SkillDetailView is the response payload for GET /__api/promptware/:slug.
type SkillDetailView struct {
	At          string       `json:"at"`
	Slug        string       `json:"slug"`
	Title       string       `json:"title"`
	Path        string       `json:"path"`
	HasBaba     bool         `json:"hasBaba"`
	Thesis      string       `json:"thesis"`
	Boundary    string       `json:"boundary"`
	Mapped      bool         `json:"mapped"`
	Draft       bool         `json:"draft"`
	Status      SkillStatus  `json:"status"`
	Budget      SkillBudget  `json:"budget"`
	Framings    []Framing    `json:"framings"`
	Situations  []Situation  `json:"situations"`
	Cues        []Cue        `json:"cues"`
	Leaps       []Leap       `json:"leaps"`
	Taste       []TasteAxis  `json:"taste"`
	Winces      []Wince      `json:"winces"`
	Diagnostics []Diagnostic `json:"diagnostics"`
	Files       []PromptDoc  `json:"files"`
}

// Mapped projects the skill detail onto the Mapped lens structure.
func (d SkillDetailView) MappedView() Mapped {
	return Mapped{
		Slug:       d.Slug,
		Framings:   d.Framings,
		Situations: d.Situations,
		Cues:       d.Cues,
		Leaps:      d.Leaps,
		Taste:      d.Taste,
	}
}

// Frontmatter holds the parsed YAML frontmatter name and description fields.
type Frontmatter struct {
	Name        string `json:"name,omitempty"`
	Description string `json:"description,omitempty"`
}

var (
	frontmatterRE     = regexp.MustCompile(`(?s)^---\r?\n(.*?)\r?\n---(?:\r?\n|$)`)
	frontmatterKVRE   = regexp.MustCompile(`^(name|description)\s*:\s*(.*)$`)
	titleSplitRE      = regexp.MustCompile(`[-_\s]+`)
	slugNonAlnumRE    = regexp.MustCompile(`[^a-z0-9]+`)
	slugEdgeHyphensRE = regexp.MustCompile(`^-+|-+$`)
)

// CountLines counts lines in text using normalized LF endings, ignoring a single trailing newline.
func CountLines(text string) int {
	if text == "" {
		return 0
	}
	normalized := strings.ReplaceAll(text, "\r\n", "\n")
	parts := strings.Split(normalized, "\n")
	if parts[len(parts)-1] == "" {
		return len(parts) - 1
	}
	return len(parts)
}

// DisplayTitle converts a slug or identifier into Title Case words.
func DisplayTitle(raw string) string {
	parts := titleSplitRE.Split(raw, -1)
	words := make([]string, 0, len(parts))
	for _, word := range parts {
		if word == "" {
			continue
		}
		r, size := utf8.DecodeRuneInString(word)
		words = append(words, string(unicode.ToUpper(r))+word[size:])
	}
	return strings.Join(words, " ")
}

// ToSlug normalizes a raw string into a lowercase kebab-case slug.
func ToSlug(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = slugNonAlnumRE.ReplaceAllString(s, "-")
	return slugEdgeHyphensRE.ReplaceAllString(s, "")
}

func stripQuotes(value string) string {
	if len(value) >= 2 && ((value[0] == '"' && value[len(value)-1] == '"') || (value[0] == '\'' && value[len(value)-1] == '\'')) {
		return strings.TrimSpace(value[1 : len(value)-1])
	}
	return value
}

// ParseFrontmatter extracts name and description from a leading YAML frontmatter block.
func ParseFrontmatter(text string) Frontmatter {
	match := frontmatterRE.FindStringSubmatch(text)
	if match == nil {
		return Frontmatter{}
	}
	block := strings.ReplaceAll(match[1], "\r\n", "\n")
	var out Frontmatter
	for _, rawLine := range strings.Split(block, "\n") {
		kv := frontmatterKVRE.FindStringSubmatch(strings.TrimSpace(rawLine))
		if kv == nil {
			continue
		}
		value := stripQuotes(strings.TrimSpace(kv[2]))
		if value == "" {
			continue
		}
		if kv[1] == "name" {
			out.Name = value
		} else if kv[1] == "description" {
			out.Description = value
		}
	}
	return out
}

func compareNames(a, b string) int {
	la := strings.ToLower(a)
	lb := strings.ToLower(b)
	if la < lb {
		return -1
	}
	if la > lb {
		return 1
	}
	if a < b {
		return -1
	}
	if a > b {
		return 1
	}
	return 0
}
