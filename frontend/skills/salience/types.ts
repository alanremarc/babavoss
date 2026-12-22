// Pure Salience GFM promptware types, slug/title helpers, line counter, and frontmatter parser

export type LineKind =
  | "meta"
  | "heading"
  | "framing"
  | "gate"
  | "attend"
  | "mute"
  | "leap"
  | "taste"
  | "boundary"
  | "mechanics"
  | "empty"

export type SourceAnchor = {
  readonly file: string
  readonly line?: number
  readonly quote?: string
}

export type GateKind = "always" | "reference" | "lens" | "member" | "program"

export type CueKind = "attend" | "mute"

export type FramingMetrics = {
  readonly primitives: number
  readonly attend: number
  readonly mute: number
  readonly suppress: number
  readonly windowLines: number
  readonly overloaded: boolean
}

export type Framing = {
  readonly id: string
  readonly name: string
  readonly when: string
  readonly stance: string
  readonly gate: GateKind
  readonly file?: string
  readonly source?: SourceAnchor
  readonly flagged: boolean
  readonly metrics?: FramingMetrics
}

export type Situation = {
  readonly id: string
  readonly framing: string
  readonly when: string
  readonly source?: SourceAnchor
}

export type Cue = {
  readonly id: string
  readonly kind: CueKind
  readonly framing: string
  readonly situation?: string
  readonly signal: string
  readonly why: string
  readonly source?: SourceAnchor
  readonly flagged: boolean
}

export type Leap = {
  readonly id: string
  readonly framing: string
  readonly situation?: string
  readonly naive: string
  readonly leap: string
  readonly consequence: string
  readonly source?: SourceAnchor
  readonly flagged: boolean
}

export type TasteAxis = {
  readonly id: string
  readonly framing: string
  readonly situation?: string
  readonly winner: string
  readonly loser: string
  readonly reject: string
  readonly prefer: string
  readonly source?: SourceAnchor
  readonly flagged: boolean
}

export type WinceKind = "cut" | "mute" | "leap" | "taste" | "scope" | "gate"

export type Wince = {
  readonly id: number
  readonly text: string
  readonly context: string
  readonly actor: string
  readonly judge?: string
  readonly kind?: WinceKind
  readonly resolvedBy: string
}

export type PromptDoc = {
  readonly file: string
  readonly lines: number
  readonly text: string
  readonly kinds?: LineKind[]
}

export type DiagnosticCode =
  | "kv-leakage"
  | "root-bloat"
  | "blind-prior"
  | "unanchored-taste"
  | "strawman-taste"
  | "centroid-words"
  | "unmapped-sections"
  | "aperture-overload"
  | "dead-heading"

export type Diagnostic = {
  readonly code: DiagnosticCode
  readonly severity: "warn" | "note"
  readonly summary: string
  readonly detail: string
  readonly file?: string
  readonly line?: number
}

export type UnmappedHeading = {
  readonly heading: string
  readonly file: string
  readonly line: number
}

export type SkillBudget = {
  readonly rootLines: number
  readonly gatedLines: number
  readonly mappedAnchors: number
  readonly unmappedHeadings: UnmappedHeading[]
}

export type SkillStatus = "ok" | "warn" | "draft"

export type SkillCounts = {
  readonly framings: number
  readonly attend: number
  readonly mute: number
  readonly leaps: number
  readonly taste: number
  readonly openWinces: number
  readonly flagged: number
  readonly warnings: number
}

export type SkillSummary = {
  readonly at: string
  readonly slug: string
  readonly title: string
  readonly path: string
  readonly userHome: boolean
  readonly hasBaba: boolean
  readonly thesis: string
  readonly posture: string
  readonly gates: GateKind[]
  readonly mapped: boolean
  readonly draft: boolean
  readonly status: SkillStatus
  readonly counts: SkillCounts
  readonly budget: { readonly rootLines: number; readonly gatedLines: number }
}

export type SkillsView = {
  readonly title: string
  readonly how: string
  readonly home: string
  readonly skills: SkillSummary[]
}

export type SkillDetailView = {
  readonly at: string
  readonly slug: string
  readonly title: string
  readonly path: string
  readonly hasBaba: boolean
  readonly thesis: string
  readonly boundary: string
  readonly mapped: boolean
  readonly draft: boolean
  readonly status: SkillStatus
  readonly budget: SkillBudget
  readonly framings: Framing[]
  readonly situations: Situation[]
  readonly cues: Cue[]
  readonly leaps: Leap[]
  readonly taste: TasteAxis[]
  readonly winces: Wince[]
  readonly diagnostics: Diagnostic[]
  readonly files: PromptDoc[]
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

export function countLines(text: string): number {
  if (!text) {
    return 0
  }
  const normalized = text.replace(/\r\n/g, "\n")
  const parts = normalized.split("\n")

  return parts[parts.length - 1] === "" ? parts.length - 1 : parts.length
}

export function displayTitle(raw: string): string {
  return raw
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ")
}

export function toSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function stripQuotes(value: string): string {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1).trim()
  }

  return value
}

export function parseFrontmatter(text: string): { name?: string; description?: string } {
  const match = FRONTMATTER_RE.exec(text)

  if (!match) {
    return {}
  }

  const block = match[1] ?? ""
  const out: { name?: string; description?: string } = {}

  for (const rawLine of block.split(/\r?\n/)) {
    const kv = /^(name|description)\s*:\s*(.*)$/.exec(rawLine.trim())

    if (!kv) {
      continue
    }
    const key = kv[1] as "name" | "description"
    const value = stripQuotes(kv[2]!.trim())

    if (value) {
      out[key] = value
    }
  }

  return out
}
