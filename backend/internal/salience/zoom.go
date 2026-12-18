// Zoom grammar of the Salience GFM microscope: five magnification levels, route parsing, scopes, and ancestor trails.
package salience

import (
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

// Section identifies a primitive collection in a skill lens.
type Section string

const (
	SectionCue   Section = "cue"
	SectionLeap  Section = "leap"
	SectionTaste Section = "taste"
)

// Level is the 1-based magnification level (1..5).
type Level int

// LevelNames is the ordered 5-level magnification ladder.
var LevelNames = [5]string{"Workspace", "Skill", "Framing", "Primitive", "Source"}

// Unscoped is the framing id addressing primitives not scoped to any named framing.
const Unscoped = "unscoped"

// ZoomKind identifies the variant of a Zoom address.
type ZoomKind string

const (
	ZoomKindWorkspace ZoomKind = "workspace"
	ZoomKindSkill     ZoomKind = "skill"
	ZoomKindFraming   ZoomKind = "framing"
	ZoomKindRethink   ZoomKind = "rethink"
	ZoomKindPrimitive ZoomKind = "primitive"
	ZoomKindSource    ZoomKind = "source"
)

// Zoom represents a parsed microscope route at one of the 5 magnification levels.
type Zoom struct {
	Kind    ZoomKind `json:"kind"`
	Level   Level    `json:"level"`
	Slug    string   `json:"slug,omitempty"`
	Framing string   `json:"framing,omitempty"`
	Section Section  `json:"section,omitempty"`
	ID      string   `json:"id,omitempty"`
	Doc     string   `json:"doc,omitempty"`
	Line    int      `json:"line,omitempty"`
}

// Mapped is the minimal skill projection read by lens helpers.
type Mapped struct {
	Slug       string      `json:"slug"`
	Framings   []Framing   `json:"framings"`
	Situations []Situation `json:"situations,omitempty"`
	Cues       []Cue       `json:"cues"`
	Leaps      []Leap      `json:"leaps"`
	Taste      []TasteAxis `json:"taste"`
}

// Primitive wraps a single Cue, Leap, or TasteAxis with its section discriminator.
type Primitive struct {
	Section Section
	Cue     *Cue
	Leap    *Leap
	Taste   *TasteAxis
}

// ID returns the primitive's identifier.
func (p Primitive) ID() string {
	switch p.Section {
	case SectionCue:
		if p.Cue != nil {
			return p.Cue.ID
		}
	case SectionLeap:
		if p.Leap != nil {
			return p.Leap.ID
		}
	case SectionTaste:
		if p.Taste != nil {
			return p.Taste.ID
		}
	}
	return ""
}

// FramingID returns the framing id the primitive is scoped under.
func (p Primitive) FramingID() string {
	switch p.Section {
	case SectionCue:
		if p.Cue != nil {
			return p.Cue.Framing
		}
	case SectionLeap:
		if p.Leap != nil {
			return p.Leap.Framing
		}
	case SectionTaste:
		if p.Taste != nil {
			return p.Taste.Framing
		}
	}
	return ""
}

// MarshalJSON encodes Primitive matching the TS discriminated union `{ section, item }`.
func (p Primitive) MarshalJSON() ([]byte, error) {
	var item any
	switch p.Section {
	case SectionCue:
		item = p.Cue
	case SectionLeap:
		item = p.Leap
	case SectionTaste:
		item = p.Taste
	}
	return json.Marshal(struct {
		Section Section `json:"section"`
		Item    any     `json:"item"`
	}{
		Section: p.Section,
		Item:    item,
	})
}

// Scope holds one framing's lens and all primitives scoped to it.
type Scope struct {
	ID         string      `json:"id"`
	Framing    *Framing    `json:"framing,omitempty"`
	Situations []Situation `json:"situations"`
	Cues       []Cue       `json:"cues"`
	Leaps      []Leap      `json:"leaps"`
	Taste      []TasteAxis `json:"taste"`
}

// SituationGroup groups a framing's primitives under one situational moment heading.
type SituationGroup struct {
	ID         string        `json:"id"`
	When       string        `json:"when"`
	Source     *SourceAnchor `json:"source,omitempty"`
	Primitives []Primitive   `json:"primitives"`
}

// Grounded describes what a source line anchors: either a framing or a primitive.
type Grounded struct {
	Kind    string  `json:"kind"` // "framing" | "primitive"
	Section Section `json:"section,omitempty"`
	ID      string  `json:"id"`
}

// FlaggedItem represents a flagged framing or primitive addressed as a zoom route.
type FlaggedItem struct {
	Section  string `json:"section"`
	ID       string `json:"id"`
	Headline string `json:"headline"`
	At       string `json:"at"`
}

var (
	docKeyCleanRE = regexp.MustCompile(`[^A-Za-z0-9._-]+`)
	digitsOnlyRE  = regexp.MustCompile(`^\d+$`)
)

func sectionSegment(s Section) string {
	switch s {
	case SectionCue:
		return "cues"
	case SectionLeap:
		return "leaps"
	case SectionTaste:
		return "taste"
	default:
		return string(s)
	}
}

func segmentSection(seg string) (Section, bool) {
	switch seg {
	case "cues":
		return SectionCue, true
	case "leaps":
		return SectionLeap, true
	case "taste":
		return SectionTaste, true
	default:
		return "", false
	}
}

// DocKey returns a promptware file's one-segment route key ("SKILL" for SKILL.md,
// or a sanitized stem for references/NAME.md).
func DocKey(file string) string {
	if file == "SKILL.md" {
		return "SKILL"
	}
	parts := strings.Split(file, "/")
	base := parts[len(parts)-1]
	stem := base
	if len(stem) >= 3 && strings.EqualFold(stem[len(stem)-3:], ".md") {
		stem = stem[:len(stem)-3]
	}
	stem = docKeyCleanRE.ReplaceAllString(stem, "-")
	if stem == "SKILL" {
		return "references-SKILL"
	}
	return stem
}

// DocOf looks up the PromptDoc whose DocKey matches key.
func DocOf(files []PromptDoc, key string) (*PromptDoc, bool) {
	for i := range files {
		if DocKey(files[i].File) == key {
			return &files[i], true
		}
	}
	return nil, false
}

// WorkspacePath returns the Level 1 workspace route.
func WorkspacePath() string { return "/skills" }

// SkillPath returns the Level 2 skill route.
func SkillPath(slug string) string { return "/skills/" + slug }

// FramingPath returns the Level 3 framing route.
func FramingPath(slug, id string) string { return "/skills/" + slug + "/framings/" + id }

// RethinkPath returns the Level 3 rethink diagnostics route.
func RethinkPath(slug string) string { return "/skills/" + slug + "/rethink" }

// PrimitivePath returns the Level 4 primitive route.
func PrimitivePath(slug string, section Section, id string) string {
	return fmt.Sprintf("/skills/%s/%s/%s", slug, sectionSegment(section), id)
}

// SourcePath returns the Level 5 source route, optionally anchored at a 1-based line.
func SourcePath(slug, file string, line int) string {
	base := fmt.Sprintf("/skills/%s/source/%s", slug, DocKey(file))
	if line > 0 {
		return fmt.Sprintf("%s/%d", base, line)
	}
	return base
}

func decodeSegment(segment string) string {
	decoded, err := url.PathUnescape(segment)
	if err != nil {
		return segment
	}
	return decoded
}

// ParseZoom parses a microscope route into a Zoom address.
func ParseZoom(route string) (Zoom, bool) {
	rawParts := strings.Split(route, "/")
	parts := make([]string, 0, len(rawParts))
	for _, p := range rawParts {
		if p != "" {
			parts = append(parts, decodeSegment(p))
		}
	}

	if len(parts) == 0 || (len(parts) == 1 && parts[0] == "skills") {
		return Zoom{Kind: ZoomKindWorkspace, Level: 1}, true
	}
	if parts[0] != "skills" || len(parts) > 5 {
		return Zoom{}, false
	}

	slug := parts[1]
	if len(parts) == 2 {
		return Zoom{Kind: ZoomKindSkill, Level: 2, Slug: slug}, true
	}

	area := parts[2]
	if len(parts) == 3 {
		if area == "rethink" {
			return Zoom{Kind: ZoomKindRethink, Level: 3, Slug: slug}, true
		}
		return Zoom{}, false
	}

	id := parts[3]
	if len(parts) == 4 {
		if area == "framings" {
			return Zoom{Kind: ZoomKindFraming, Level: 3, Slug: slug, Framing: id}, true
		}
		if sec, ok := segmentSection(area); ok {
			return Zoom{Kind: ZoomKindPrimitive, Level: 4, Slug: slug, Section: sec, ID: id}, true
		}
		if area == "source" {
			return Zoom{Kind: ZoomKindSource, Level: 5, Slug: slug, Doc: id}, true
		}
		return Zoom{}, false
	}

	// len(parts) == 5
	if area != "source" {
		return Zoom{}, false
	}
	tail := parts[4]
	if !digitsOnlyRE.MatchString(tail) {
		return Zoom{}, false
	}
	line, err := strconv.Atoi(tail)
	if err != nil || line < 1 {
		return Zoom{}, false
	}
	return Zoom{Kind: ZoomKindSource, Level: 5, Slug: slug, Doc: id, Line: line}, true
}

// PathOf formats a Zoom address back into its canonical route.
func PathOf(zoom Zoom) string {
	switch zoom.Kind {
	case ZoomKindWorkspace:
		return WorkspacePath()
	case ZoomKindSkill:
		return SkillPath(zoom.Slug)
	case ZoomKindFraming:
		return FramingPath(zoom.Slug, zoom.Framing)
	case ZoomKindRethink:
		return RethinkPath(zoom.Slug)
	case ZoomKindPrimitive:
		return PrimitivePath(zoom.Slug, zoom.Section, zoom.ID)
	default:
		base := fmt.Sprintf("/skills/%s/source/%s", zoom.Slug, zoom.Doc)
		if zoom.Line > 0 {
			return fmt.Sprintf("%s/%d", base, zoom.Line)
		}
		return base
	}
}

// FramingKey resolves a primitive's framing id against a skill, falling back to Unscoped.
func FramingKey(skill Mapped, framing string) string {
	for i := range skill.Framings {
		if skill.Framings[i].ID == framing {
			return framing
		}
	}
	return Unscoped
}

// ScopeOf extracts a single framing's lens and its scoped situations and primitives.
func ScopeOf(skill Mapped, id string) (*Scope, bool) {
	var framing *Framing
	for i := range skill.Framings {
		if skill.Framings[i].ID == id {
			f := skill.Framings[i]
			framing = &f
			break
		}
	}
	if framing == nil && id != Unscoped {
		return nil, false
	}

	sits := []Situation{}
	for _, s := range skill.Situations {
		if FramingKey(skill, s.Framing) == id {
			sits = append(sits, s)
		}
	}
	cues := []Cue{}
	for _, c := range skill.Cues {
		if FramingKey(skill, c.Framing) == id {
			cues = append(cues, c)
		}
	}
	leaps := []Leap{}
	for _, l := range skill.Leaps {
		if FramingKey(skill, l.Framing) == id {
			leaps = append(leaps, l)
		}
	}
	taste := []TasteAxis{}
	for _, t := range skill.Taste {
		if FramingKey(skill, t.Framing) == id {
			taste = append(taste, t)
		}
	}

	if framing == nil && len(cues)+len(leaps)+len(taste) == 0 {
		return nil, false
	}

	return &Scope{
		ID:         id,
		Framing:    framing,
		Situations: sits,
		Cues:       cues,
		Leaps:      leaps,
		Taste:      taste,
	}, true
}

func byOperator(cues []Cue, leaps []Leap, taste []TasteAxis) []Primitive {
	out := make([]Primitive, 0, len(cues)+len(leaps)+len(taste))
	for i := range cues {
		if cues[i].Kind == CueAttend {
			c := cues[i]
			out = append(out, Primitive{Section: SectionCue, Cue: &c})
		}
	}
	for i := range cues {
		if cues[i].Kind == CueMute {
			c := cues[i]
			out = append(out, Primitive{Section: SectionCue, Cue: &c})
		}
	}
	for i := range leaps {
		l := leaps[i]
		out = append(out, Primitive{Section: SectionLeap, Leap: &l})
	}
	for i := range taste {
		t := taste[i]
		out = append(out, Primitive{Section: SectionTaste, Taste: &t})
	}
	return out
}

// SituationsOf groups a framing's primitives by situational moment in reading order.
func SituationsOf(scope Scope) []SituationGroup {
	orderedKeys := []string{}
	metaByWhen := make(map[string]Situation)

	for _, sit := range scope.Situations {
		if _, exists := metaByWhen[sit.When]; !exists {
			metaByWhen[sit.When] = sit
			orderedKeys = append(orderedKeys, sit.When)
		}
	}

	seen := make(map[string]bool, len(orderedKeys))
	for _, k := range orderedKeys {
		seen[k] = true
	}

	hasUnscoped := false
	for _, c := range scope.Cues {
		if c.Situation == "" {
			hasUnscoped = true
		} else if !seen[c.Situation] {
			seen[c.Situation] = true
			orderedKeys = append(orderedKeys, c.Situation)
		}
	}
	for _, l := range scope.Leaps {
		if l.Situation == "" {
			hasUnscoped = true
		} else if !seen[l.Situation] {
			seen[l.Situation] = true
			orderedKeys = append(orderedKeys, l.Situation)
		}
	}
	for _, t := range scope.Taste {
		if t.Situation == "" {
			hasUnscoped = true
		} else if !seen[t.Situation] {
			seen[t.Situation] = true
			orderedKeys = append(orderedKeys, t.Situation)
		}
	}

	if hasUnscoped && !seen[""] {
		orderedKeys = append(orderedKeys, "")
	}

	groups := []SituationGroup{}
	for i, when := range orderedKeys {
		var mCues []Cue
		for _, c := range scope.Cues {
			if c.Situation == when {
				mCues = append(mCues, c)
			}
		}
		var mLeaps []Leap
		for _, l := range scope.Leaps {
			if l.Situation == when {
				mLeaps = append(mLeaps, l)
			}
		}
		var mTaste []TasteAxis
		for _, t := range scope.Taste {
			if t.Situation == when {
				mTaste = append(mTaste, t)
			}
		}
		primitives := byOperator(mCues, mLeaps, mTaste)
		if len(primitives) == 0 {
			continue
		}

		id := Unscoped
		var src *SourceAnchor
		if meta, ok := metaByWhen[when]; ok {
			id = meta.ID
			src = meta.Source
		} else if when != "" {
			id = fmt.Sprintf("situation-%d", i+1)
		}
		groups = append(groups, SituationGroup{
			ID:         id,
			When:       when,
			Source:     src,
			Primitives: primitives,
		})
	}
	return groups
}

// SequenceOf returns a lens's primitives in reading order.
func SequenceOf(scope Scope) []Primitive {
	groups := SituationsOf(scope)
	for _, g := range groups {
		if g.When != "" {
			out := []Primitive{}
			for _, grp := range groups {
				out = append(out, grp.Primitives...)
			}
			return out
		}
	}
	return byOperator(scope.Cues, scope.Leaps, scope.Taste)
}

// PrimitiveOf finds a single primitive in a skill by section and id.
func PrimitiveOf(skill Mapped, section Section, id string) (Primitive, bool) {
	switch section {
	case SectionCue:
		for i := range skill.Cues {
			if skill.Cues[i].ID == id {
				c := skill.Cues[i]
				return Primitive{Section: SectionCue, Cue: &c}, true
			}
		}
	case SectionLeap:
		for i := range skill.Leaps {
			if skill.Leaps[i].ID == id {
				l := skill.Leaps[i]
				return Primitive{Section: SectionLeap, Leap: &l}, true
			}
		}
	case SectionTaste:
		for i := range skill.Taste {
			if skill.Taste[i].ID == id {
				t := skill.Taste[i]
				return Primitive{Section: SectionTaste, Taste: &t}, true
			}
		}
	}
	return Primitive{}, false
}

// HeadlineOf returns a one-line summary for a primitive.
func HeadlineOf(p Primitive) string {
	switch p.Section {
	case SectionCue:
		if p.Cue != nil {
			return p.Cue.Signal
		}
	case SectionLeap:
		if p.Leap != nil {
			return p.Leap.Leap
		}
	case SectionTaste:
		if p.Taste != nil {
			return fmt.Sprintf("%s > %s", p.Taste.Winner, p.Taste.Loser)
		}
	}
	return ""
}

// KindOf returns the operator kind ("attend", "mute", "leap", or "taste") of a primitive.
func KindOf(p Primitive) string {
	if p.Section == SectionCue && p.Cue != nil {
		return string(p.Cue.Kind)
	}
	return string(p.Section)
}

// GroundedAt resolves what framing or primitive is anchored at a given file and 1-based line.
func GroundedAt(skill Mapped, file string, line int) (*Grounded, bool) {
	match := func(src *SourceAnchor) bool {
		return src != nil && src.File == file && src.Line > 0 && src.Line == line
	}
	for i := range skill.Cues {
		if match(skill.Cues[i].Source) {
			return &Grounded{Kind: "primitive", Section: SectionCue, ID: skill.Cues[i].ID}, true
		}
	}
	for i := range skill.Leaps {
		if match(skill.Leaps[i].Source) {
			return &Grounded{Kind: "primitive", Section: SectionLeap, ID: skill.Leaps[i].ID}, true
		}
	}
	for i := range skill.Taste {
		if match(skill.Taste[i].Source) {
			return &Grounded{Kind: "primitive", Section: SectionTaste, ID: skill.Taste[i].ID}, true
		}
	}
	for i := range skill.Framings {
		if match(skill.Framings[i].Source) {
			return &Grounded{Kind: "framing", ID: skill.Framings[i].ID}, true
		}
	}
	for i := range skill.Situations {
		if match(skill.Situations[i].Source) {
			return &Grounded{Kind: "framing", ID: FramingKey(skill, skill.Situations[i].Framing)}, true
		}
	}
	return nil, false
}

// GroundedPath returns the route for a Grounded target.
func GroundedPath(slug string, g Grounded) string {
	if g.Kind == "framing" {
		return FramingPath(slug, g.ID)
	}
	return PrimitivePath(slug, g.Section, g.ID)
}

// FlaggedOf returns every flagged framing and primitive of a skill as zoom routes.
func FlaggedOf(skill Mapped) []FlaggedItem {
	out := []FlaggedItem{}
	for _, f := range skill.Framings {
		if f.Flagged {
			out = append(out, FlaggedItem{
				Section:  "framing",
				ID:       f.ID,
				Headline: f.Name,
				At:       FramingPath(skill.Slug, f.ID),
			})
		}
	}
	for i := range skill.Cues {
		if skill.Cues[i].Flagged {
			c := skill.Cues[i]
			p := Primitive{Section: SectionCue, Cue: &c}
			out = append(out, FlaggedItem{
				Section:  string(SectionCue),
				ID:       c.ID,
				Headline: HeadlineOf(p),
				At:       PrimitivePath(skill.Slug, SectionCue, c.ID),
			})
		}
	}
	for i := range skill.Leaps {
		if skill.Leaps[i].Flagged {
			l := skill.Leaps[i]
			p := Primitive{Section: SectionLeap, Leap: &l}
			out = append(out, FlaggedItem{
				Section:  string(SectionLeap),
				ID:       l.ID,
				Headline: HeadlineOf(p),
				At:       PrimitivePath(skill.Slug, SectionLeap, l.ID),
			})
		}
	}
	for i := range skill.Taste {
		if skill.Taste[i].Flagged {
			t := skill.Taste[i]
			p := Primitive{Section: SectionTaste, Taste: &t}
			out = append(out, FlaggedItem{
				Section:  string(SectionTaste),
				ID:       t.ID,
				Headline: HeadlineOf(p),
				At:       PrimitivePath(skill.Slug, SectionTaste, t.ID),
			})
		}
	}
	return out
}

// TrailOf builds the ancestor trail from Workspace (level 1) down to zoom.
func TrailOf(zoom Zoom, skill *SkillDetailView) []Zoom {
	root := Zoom{Kind: ZoomKindWorkspace, Level: 1}
	if zoom.Kind == ZoomKindWorkspace {
		return []Zoom{root}
	}

	top := Zoom{Kind: ZoomKindSkill, Level: 2, Slug: zoom.Slug}
	if zoom.Kind == ZoomKindSkill {
		return []Zoom{root, top}
	}
	if zoom.Kind == ZoomKindFraming || zoom.Kind == ZoomKindRethink {
		return []Zoom{root, top, zoom}
	}

	var mapped Mapped
	if skill != nil {
		mapped = skill.MappedView()
	}

	under := func(section Section, id string) []Zoom {
		prim := Zoom{Kind: ZoomKindPrimitive, Level: 4, Slug: zoom.Slug, Section: section, ID: id}
		if skill != nil {
			if found, ok := PrimitiveOf(mapped, section, id); ok {
				return []Zoom{
					{Kind: ZoomKindFraming, Level: 3, Slug: zoom.Slug, Framing: FramingKey(mapped, found.FramingID())},
					prim,
				}
			}
		}
		return []Zoom{prim}
	}

	if zoom.Kind == ZoomKindPrimitive {
		return append([]Zoom{root, top}, under(zoom.Section, zoom.ID)...)
	}

	// ZoomKindSource
	if skill == nil || zoom.Line <= 0 {
		return []Zoom{root, top, zoom}
	}
	doc, ok := DocOf(skill.Files, zoom.Doc)
	if !ok {
		return []Zoom{root, top, zoom}
	}
	grounded, ok := GroundedAt(mapped, doc.File, zoom.Line)
	if !ok {
		return []Zoom{root, top, zoom}
	}
	if grounded.Kind == "framing" {
		return []Zoom{
			root,
			top,
			{Kind: ZoomKindFraming, Level: 3, Slug: zoom.Slug, Framing: grounded.ID},
			zoom,
		}
	}
	trail := append([]Zoom{root, top}, under(grounded.Section, grounded.ID)...)
	return append(trail, zoom)
}

// SnapLevel picks the closest reachable magnification level (1..5) to wanted,
// breaking ties in the drag direction from current.
func SnapLevel[T any](wanted, current Level, targets []*T) Level {
	if idx := int(wanted) - 1; idx >= 0 && idx < len(targets) && targets[idx] != nil {
		return wanted
	}

	best := current
	bestDist := 99
	for i := range targets {
		if targets[i] == nil {
			continue
		}
		candidate := Level(i + 1)
		dist := int(candidate - wanted)
		if dist < 0 {
			dist = -dist
		}
		sameDirection := (wanted >= current && candidate >= current) || (wanted < current && candidate <= current)
		if dist < bestDist || (dist == bestDist && sameDirection) {
			best = candidate
			bestDist = dist
		}
	}
	return best
}
