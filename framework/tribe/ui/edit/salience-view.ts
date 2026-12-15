// Pure browser-safe Salience GFM parser and analyzer for Edit Mode's Promptware tab: extracts framings, gates,
// situational moments (## <When>), attend/mute cues, leaps in judgement, taste sacrifice pairs, per-line salience
// density, per-framing contrast metrics, and all 9 deterministic diagnostics over a skill's markdown files.
import type { PromptFile } from "../../src/promptware.ts"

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

export type GateKind = "always" | "reference" | "lens" | "member" | "surface"
export type CueKind = "attend" | "mute"
export type SourceAnchor = { file: string; line?: number; quote?: string }

export type FramingMetrics = {
  primitives: number
  attend: number
  mute: number
  suppress: number
  windowLines: number
  density: number
  contrast: number
  overloaded: boolean
}

export type Framing = {
  id: string
  name: string
  when: string
  stance: string
  gate: GateKind
  source?: SourceAnchor
  metrics?: FramingMetrics
}

export type Situation = { id: string; framing: string; when: string; source?: SourceAnchor }
export type Cue = { id: string; kind: CueKind; framing: string; situation?: string; signal: string; why: string; source?: SourceAnchor }
export type Leap = { id: string; framing: string; situation?: string; naive: string; leap: string; consequence: string; source?: SourceAnchor }
export type TasteAxis = {
  id: string
  framing: string
  situation?: string
  winner: string
  loser: string
  reject: string
  prefer: string
  source?: SourceAnchor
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
  code: DiagnosticCode
  severity: "warn" | "note"
  summary: string
  detail: string
  file?: string
  line?: number
}

export type UnmappedHeading = { heading: string; file: string; line: number }
export type Primitive = { section: "cue"; item: Cue } | { section: "leap"; item: Leap } | { section: "taste"; item: TasteAxis }
export type SituationGroup = { id: string; when: string; source?: SourceAnchor; primitives: Primitive[] }
export type FramingScope = { id: string; framing?: Framing; situations: Situation[]; cues: Cue[]; leaps: Leap[]; taste: TasteAxis[] }

export type ParsedPromptware = {
  thesis: string
  boundary: string
  framings: Framing[]
  situations: Situation[]
  cues: Cue[]
  leaps: Leap[]
  taste: TasteAxis[]
  salienceLines: number
  mechanicsLines: number
  salienceShare: number
  fileKinds: Record<string, LineKind[]>
}

export type AnalyzedPromptware = ParsedPromptware & {
  mapped: boolean
  contrast: number
  rootLines: number
  gatedLines: number
  collidingAlways: boolean
  unmappedHeadings: UnmappedHeading[]
  unmappedLines: Record<string, ReadonlySet<number>>
  deadHeadingLines: Record<string, ReadonlySet<number>>
  diagnostics: Diagnostic[]
  unscoped?: FramingMetrics
}

export const SALIENT_LINE_KINDS: ReadonlySet<LineKind> = new Set<LineKind>([
  "framing",
  "gate",
  "attend",
  "mute",
  "leap",
  "taste",
  "boundary",
])

export const UNSCOPED = "unscoped"
export const ROOT_LINE_BUDGET = 90
export const MAX_APERTURE_PRIMITIVES = 10
export const MAX_APERTURE_ATTEND = 5

const BOUNDARY_BULLET_RE = /^\s*[-*]\s+\*\*Boundary:?\*\*\s*:?\s*(.+)$/i
const BOUNDARY_QUOTE_RE = /^\s*>\s*\*\*Boundary:?\*\*\s*:?\s*(.+)$/i
const REF_GATE_RE = /^\s*[-*]\s+\*\*(.+?):?\*\*\s*(?:→|->)\s*(?:[^[\n]*)\[([^\]]+)\]\(((?:\.\/)?references\/[a-zA-Z0-9._-]+\.md)\)(.*)$/
const INLINE_GATE_RE = /^\s*[-*]\s+\*\*(.+?):?\*\*\s*(?:→|->)\s*\((lens|coroutine|member|surface)\)\s*(?:\*\*(.+?):?\*\*\s*:?\s*)?(.+)$/
const BLOCKQUOTE_RE = /^\s*>\s?(.*)$/
const BOLD_PREFIX_RE = /^\*\*(.+?):?\*\*\s*:?\s*([\s\S]+)$/
const CUE_RE = /^\s?[-*]\s+\*\*(Attend|Mute)\s*(?:—|--|-|:)\s*(.+?):?\*\*\s*:?\s*(.*)$/i
const LEAP_RE = /^\s?[-*]\s+~~(.+?)~~\s*(?:→|->)\s*\*\*(.+?):?\*\*\s*:?\s*(.*)$/
const TASTE_RE = /^\s?[-*]\s+\*\*([^>*\n]+?)\s+>\s+([^:*\n]+?):?\*\*\s*:?\s*(.*)$/
const TASTE_SUB_RE = /^(?:\s{2,}|\t)[-*]\s+\*\*(Reject|Prefer):?\*\*\s*:?\s*(.+)$/i
const TASTE_GUARD_RE = /^(?:attend|mute|boundary)\b/i
const HEADING_RE = /^(#{1,6})\s+(.+)$/
const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})/
const DEAD_HEADING_TOKEN_RE =
  /^(?:salience|field|map|cues?|signals?|winces?|detectors?|attend|mute|leaps?|judgements?|judgments?|taste|axes|pairs?|sacrifices?|primitives?|operators?|standing|invariants?|rules?|guidelines?|notes?|principles?|heuristics?)$/i
const STRAWMAN_RE = /\b(bug|bugs|broken|bad|messy|clutter|slop|garbage|noise|ugly|slow|wrong)\b/i
const CENTROID_RE = /\b(clean|modern|seamless|intuitive|tasteful|best practices|idiomatic|robust|elegant)\b/gi

const toSlug = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

const displayTitle = (slug: string): string =>
  slug
    .split("-")
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ")

const clean = (value: string): string => value.replace(/\s+/g, " ").trim()
const stripColon = (value: string): string => clean(value).replace(/:$/, "").trim()
const cleanHeading = (value: string): string => clean(value.replace(/\s+#+\s*$/, "").replace(/`/g, ""))

const cleanWhy = (first: string, continuations: string[]): string => {
  const head = clean(first).replace(/^(?:—|--)\s*/, "")
  const parts = [head, ...continuations.map(clean)].filter(Boolean)

  return parts.join(" ")
}

/** Splits markdown source text into 1-indexed source lines without a trailing empty phantom line. */
export const splitLines = (text: string): string[] => {
  if (!text) return []

  const normalized = text.replace(/\r\n/g, "\n").split("\n")

  return normalized[normalized.length - 1] === "" ? normalized.slice(0, -1) : normalized
}

/** True when an H2 heading merely repeats syntax/operator bucket labels instead of naming a domain situation. */
export function isDeadHeading(heading: string): boolean {
  const words = heading
    .replace(/[`*_~]/g, "")
    .split(/(?:\s+|&|\/|\+|,|-|—|:|\band\b|\bor\b|\bin\b|\bof\b|\bfor\b)+/i)
    .map((w) => w.trim())
    .filter(Boolean)

  return words.length > 0 && words.every((w) => DEAD_HEADING_TOKEN_RE.test(w))
}

const nextId = (base: string, used: Set<string>, fallback: string): string => {
  const stem = toSlug(base) || fallback
  let candidate = stem
  let n = 2

  while (used.has(candidate)) {
    candidate = `${stem}-${n}`
    n += 1
  }
  used.add(candidate)

  return candidate
}

const frontmatterEndIndex = (lines: string[]): number => {
  if (lines.length < 2 || lines[0]?.trim() !== "---") return -1
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i]?.trim() === "---") return i
  }

  return -1
}

const isFenceClose = (line: string, fenceChar: string, fenceLen: number): boolean => {
  const trimmed = line.trim()

  if (trimmed.length < fenceLen) return false
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== fenceChar) return false
  }

  return true
}

const isPlainContinuation = (line: string): boolean => {
  if (!/^(?: {2,}|\t)/.test(line)) return false

  const trimmed = line.trim()

  if (!trimmed) return false

  return !/^(?:[-*+]\s|\d+\.\s|#{1,6}\s|>|```|~~~|\|)/.test(trimmed)
}

const stemFromFile = (file: string, slug: string): string => {
  if (file === "SKILL.md") return displayTitle(slug)

  const base = file.split("/").pop() ?? file

  return displayTitle(base.replace(/\.md$/i, ""))
}

const inspectRefDoc = (lines: string[]): { hasFramingBlockquote: boolean; firstH1: string; firstH1Line?: number } => {
  const fmEnd = frontmatterEndIndex(lines)
  let fenceChar = ""
  let fenceLen = 0
  let hasFramingBlockquote = false
  let firstH1 = ""
  let firstH1Line: number | undefined

  for (let i = 0; i < lines.length; i += 1) {
    if (i <= fmEnd) continue

    const raw = lines[i]!
    const trimmed = raw.trim()

    if (fenceChar) {
      if (isFenceClose(raw, fenceChar, fenceLen)) {
        fenceChar = ""
        fenceLen = 0
      }
      continue
    }

    const fenceOpen = FENCE_OPEN_RE.exec(raw)

    if (fenceOpen) {
      fenceChar = fenceOpen[1]![0]!
      fenceLen = fenceOpen[1]!.length
      continue
    }

    if (!firstH1) {
      const heading = /^#\s+(.+)$/.exec(trimmed)

      if (heading) {
        firstH1 = cleanHeading(heading[1]!)
        firstH1Line = i + 1
      }
    }

    if (!hasFramingBlockquote && BLOCKQUOTE_RE.test(raw)) {
      if (BOUNDARY_QUOTE_RE.test(raw)) {
        while (i + 1 < lines.length) {
          const nextRaw = lines[i + 1]!
          const nextQuote = BLOCKQUOTE_RE.exec(nextRaw)

          if (!nextQuote || BOUNDARY_QUOTE_RE.test(nextRaw)) break

          const nextText = clean(nextQuote[1]!)

          if (!nextText || BOLD_PREFIX_RE.test(nextText)) break
          i += 1
        }
        continue
      }

      if (clean(BLOCKQUOTE_RE.exec(raw)![1]!)) hasFramingBlockquote = true
    }
  }

  return { hasFramingBlockquote, firstH1, ...(firstH1Line !== undefined ? { firstH1Line } : {}) }
}

/** Deterministically parses Salience GFM primitives and line kinds from a skill's PromptFile list. */
export function parsePromptware(slug: string, files: readonly PromptFile[]): ParsedPromptware {
  const ordered = [...files].sort((a, b) => {
    if (a.path === "SKILL.md" && b.path !== "SKILL.md") return -1
    if (b.path === "SKILL.md" && a.path !== "SKILL.md") return 1

    return a.path.localeCompare(b.path)
  })

  let thesis = ""
  let boundary = ""
  const framings: Framing[] = []
  const situations: Situation[] = []
  const cues: Cue[] = []
  const leaps: Leap[] = []
  const taste: TasteAxis[] = []
  const usedFramingIds = new Set<string>()
  const usedSituationIds = new Set<string>()
  const usedCueIds = new Set<string>()
  const usedLeapIds = new Set<string>()
  const usedTasteIds = new Set<string>()
  const situationBySection = new Map<string, Situation>()
  const refTriggers = new Map<string, string>()
  const refGateSource = new Map<string, SourceAnchor>()
  const fileKinds: Record<string, LineKind[]> = {}

  let salienceLines = 0
  let mechanicsLines = 0

  for (const doc of ordered) {
    const lines = splitLines(doc.text)
    const kinds: LineKind[] = Array.from({ length: lines.length }, () => "mechanics")
    const fmEnd = frontmatterEndIndex(lines)
    const isRoot = doc.path === "SKILL.md"
    let fenceChar = ""
    let fenceLen = 0
    let activeFramingId = ""
    let nearestHeading = ""
    let currentH2 = ""
    let currentH2Line = 0
    let currentH2Quote = ""
    let seenRootBlockquote = false

    const activeSituation = (): string | undefined => {
      if (!currentH2 || isDeadHeading(currentH2)) return undefined

      const sectionKey = `${doc.path}::${activeFramingId}::${currentH2Line}`

      if (!situationBySection.has(sectionKey)) {
        const id = nextId(currentH2, usedSituationIds, `situation-${situations.length + 1}`)
        const entry: Situation = {
          id,
          framing: activeFramingId,
          when: currentH2,
          source: { file: doc.path, line: currentH2Line, quote: currentH2Quote },
        }

        situations.push(entry)
        situationBySection.set(sectionKey, entry)
      }

      return currentH2
    }

    if (!isRoot && refTriggers.has(doc.path)) {
      const inspected = inspectRefDoc(lines)

      if (!inspected.hasFramingBlockquote) {
        const name = inspected.firstH1 || stemFromFile(doc.path, slug)
        const id = nextId(name, usedFramingIds, `framing-${framings.length + 1}`)
        const source = refGateSource.get(doc.path) ?? { file: doc.path, ...(inspected.firstH1Line ? { line: inspected.firstH1Line } : {}) }

        framings.push({
          id,
          name,
          when: refTriggers.get(doc.path) ?? "",
          stance: "",
          gate: "reference",
          source,
        })
        activeFramingId = id
      }
    }

    for (let i = 0; i < lines.length; i += 1) {
      const raw = lines[i]!
      const trimmed = raw.trim()
      const lineNo = i + 1

      if (i <= fmEnd) {
        kinds[i] = "meta"
        continue
      }

      if (fenceChar) {
        kinds[i] = trimmed ? "mechanics" : "empty"
        if (isFenceClose(raw, fenceChar, fenceLen)) {
          fenceChar = ""
          fenceLen = 0
        }
        continue
      }

      const fenceOpen = FENCE_OPEN_RE.exec(raw)

      if (fenceOpen) {
        fenceChar = fenceOpen[1]![0]!
        fenceLen = fenceOpen[1]!.length
        kinds[i] = "mechanics"
        continue
      }

      if (!trimmed) {
        kinds[i] = "empty"
        continue
      }

      const headingMatch = HEADING_RE.exec(trimmed)

      if (headingMatch) {
        const level = headingMatch[1]!.length
        const headingText = cleanHeading(headingMatch[2]!)

        nearestHeading = headingText
        if (level === 1) {
          currentH2 = ""
          currentH2Line = 0
          currentH2Quote = ""
        } else if (level === 2) {
          currentH2 = headingText
          currentH2Line = lineNo
          currentH2Quote = trimmed
        }
        kinds[i] = "heading"
        continue
      }

      const boundaryQuote = BOUNDARY_QUOTE_RE.exec(raw)

      if (boundaryQuote) {
        const parts = [clean(boundaryQuote[1]!)]

        kinds[i] = "boundary"
        while (i + 1 < lines.length) {
          const nextRaw = lines[i + 1]!
          const nextQuote = BLOCKQUOTE_RE.exec(nextRaw)

          if (!nextQuote || BOUNDARY_QUOTE_RE.test(nextRaw)) break

          const nextText = clean(nextQuote[1]!)

          if (!nextText || BOLD_PREFIX_RE.test(nextText)) break
          parts.push(nextText)
          i += 1
          kinds[i] = "boundary"
        }

        if (!boundary) boundary = clean(parts.join(" "))
        continue
      }

      const quoteStart = BLOCKQUOTE_RE.exec(raw)

      if (quoteStart) {
        const quoteIndices = [i]
        const quoteParts: string[] = []
        const firstPart = clean(quoteStart[1]!)

        if (firstPart) quoteParts.push(firstPart)

        while (i + 1 < lines.length) {
          const nextRaw = lines[i + 1]!

          if (BOUNDARY_QUOTE_RE.test(nextRaw)) break

          const nextQuote = BLOCKQUOTE_RE.exec(nextRaw)

          if (!nextQuote) break
          i += 1
          quoteIndices.push(i)

          const nextText = clean(nextQuote[1]!)

          if (nextText) quoteParts.push(nextText)
        }

        const merged = clean(quoteParts.join(" "))

        if (!merged) {
          for (const idx of quoteIndices) kinds[idx] = "empty"
          continue
        }

        for (const idx of quoteIndices) kinds[idx] = "framing"

        const boldPrefix = BOLD_PREFIX_RE.exec(merged)
        const name = boldPrefix ? stripColon(boldPrefix[1]!) : nearestHeading || stemFromFile(doc.path, slug)
        const stance = boldPrefix ? clean(boldPrefix[2]!) : merged
        const gate: GateKind = isRoot ? "always" : "reference"
        const isFirstRoot = isRoot && !seenRootBlockquote
        const when = isRoot ? currentH2 || (isFirstRoot ? "Always active when skill loads" : "") : (refTriggers.get(doc.path) ?? "")
        const id = nextId(name, usedFramingIds, `framing-${framings.length + 1}`)

        framings.push({
          id,
          name,
          when,
          stance,
          gate,
          source: { file: doc.path, line: lineNo, quote: trimmed },
        })
        activeFramingId = id
        if (isFirstRoot) {
          seenRootBlockquote = true
          thesis = stance
        }
        continue
      }

      const boundaryBullet = BOUNDARY_BULLET_RE.exec(raw)

      if (boundaryBullet) {
        const parts = [clean(boundaryBullet[1]!)]

        kinds[i] = "boundary"
        while (i + 1 < lines.length && isPlainContinuation(lines[i + 1]!)) {
          i += 1
          parts.push(clean(lines[i]!))
          kinds[i] = "boundary"
        }

        if (!boundary) boundary = clean(parts.join(" "))
        continue
      }

      const refGate = REF_GATE_RE.exec(raw)

      if (refGate) {
        const trigger = stripColon(refGate[1]!)
        const refPath = refGate[3]!.replace(/^\.\//, "")

        if (!refTriggers.has(refPath)) {
          refTriggers.set(refPath, trigger)
          refGateSource.set(refPath, { file: doc.path, line: lineNo, quote: trimmed })
        }
        kinds[i] = "gate"
        continue
      }

      const inlineGate = INLINE_GATE_RE.exec(raw)

      if (inlineGate) {
        const when = stripColon(inlineGate[1]!)
        const rawGate = inlineGate[2]!.toLowerCase()
        const gate: GateKind = rawGate === "coroutine" ? "lens" : (rawGate as "lens" | "member" | "surface")
        const name = stripColon(inlineGate[3] || inlineGate[1]!)
        const parts = [clean(inlineGate[4]!)]

        kinds[i] = "gate"
        while (i + 1 < lines.length && isPlainContinuation(lines[i + 1]!)) {
          i += 1
          parts.push(clean(lines[i]!))
          kinds[i] = "gate"
        }

        const id = nextId(name, usedFramingIds, `framing-${framings.length + 1}`)

        framings.push({
          id,
          name,
          when,
          stance: clean(parts.join(" ")),
          gate,
          source: { file: doc.path, line: lineNo, quote: trimmed },
        })
        continue
      }

      const cueMatch = CUE_RE.exec(raw)

      if (cueMatch) {
        const kind = cueMatch[1]!.toLowerCase() as CueKind
        const signal = stripColon(cueMatch[2]!)
        const continuations: string[] = []

        kinds[i] = kind
        while (i + 1 < lines.length && isPlainContinuation(lines[i + 1]!)) {
          i += 1
          continuations.push(lines[i]!)
          kinds[i] = kind
        }

        const why = cleanWhy(cueMatch[3]!, continuations)
        const id = nextId(signal, usedCueIds, `${kind}-${cues.length + 1}`)
        const situation = activeSituation()

        cues.push({
          id,
          kind,
          framing: activeFramingId,
          ...(situation ? { situation } : {}),
          signal,
          why,
          source: { file: doc.path, line: lineNo, quote: trimmed },
        })
        continue
      }

      const leapMatch = LEAP_RE.exec(raw)

      if (leapMatch) {
        const naive = clean(leapMatch[1]!)
        const leapText = stripColon(leapMatch[2]!)
        const continuations: string[] = []

        kinds[i] = "leap"
        while (i + 1 < lines.length && isPlainContinuation(lines[i + 1]!)) {
          i += 1
          continuations.push(lines[i]!)
          kinds[i] = "leap"
        }

        const consequence = cleanWhy(leapMatch[3]!, continuations)
        const id = nextId(leapText, usedLeapIds, `leap-${leaps.length + 1}`)
        const situation = activeSituation()

        leaps.push({
          id,
          framing: activeFramingId,
          ...(situation ? { situation } : {}),
          naive,
          leap: leapText,
          consequence,
          source: { file: doc.path, line: lineNo, quote: trimmed },
        })
        continue
      }

      const tasteMatch = TASTE_RE.exec(raw)

      if (tasteMatch && !TASTE_GUARD_RE.test(clean(tasteMatch[1]!)) && !REF_GATE_RE.test(raw)) {
        const winner = clean(tasteMatch[1]!)
        const loser = stripColon(tasteMatch[2]!)
        let reject = ""
        let prefer = ""

        kinds[i] = "taste"
        while (i + 1 < lines.length) {
          const subMatch = TASTE_SUB_RE.exec(lines[i + 1]!)

          if (!subMatch) break
          i += 1
          kinds[i] = "taste"

          const subKind = subMatch[1]!.toLowerCase()
          const subParts = [clean(subMatch[2]!)]

          while (i + 1 < lines.length && isPlainContinuation(lines[i + 1]!)) {
            i += 1
            subParts.push(clean(lines[i]!))
            kinds[i] = "taste"
          }

          if (subKind === "reject") reject = clean(subParts.join(" "))
          else prefer = clean(subParts.join(" "))
        }

        const id = nextId(`${winner}-over-${loser}`, usedTasteIds, `taste-${taste.length + 1}`)
        const situation = activeSituation()

        taste.push({
          id,
          framing: activeFramingId,
          ...(situation ? { situation } : {}),
          winner,
          loser,
          reject,
          prefer,
          source: { file: doc.path, line: lineNo, quote: trimmed },
        })
        continue
      }

      kinds[i] = "mechanics"
    }

    for (const kind of kinds) {
      if (SALIENT_LINE_KINDS.has(kind)) salienceLines += 1
      else if (kind === "mechanics") mechanicsLines += 1
    }
    fileKinds[doc.path] = kinds
  }

  const totalClassified = salienceLines + mechanicsLines
  const salienceShare = totalClassified > 0 ? Math.round((salienceLines / totalClassified) * 100) : 0

  return {
    thesis,
    boundary,
    framings,
    situations,
    cues,
    leaps,
    taste,
    salienceLines,
    mechanicsLines,
    salienceShare,
    fileKinds,
  }
}

/** The framing id a primitive belongs to, or `UNSCOPED` when it stands outside any framing. */
export const framingKey = (parsed: Pick<ParsedPromptware, "framings">, framing: string): string =>
  parsed.framings.some((f) => f.id === framing) ? framing : UNSCOPED

/** Returns the primitives scoped to a framing id (or `UNSCOPED`). */
export function scopeOf(
  parsed: Pick<ParsedPromptware, "framings" | "situations" | "cues" | "leaps" | "taste">,
  id: string
): FramingScope | undefined {
  const framing = parsed.framings.find((f) => f.id === id)

  if (!framing && id !== UNSCOPED) return undefined

  const within = (item: { framing: string }) => framingKey(parsed, item.framing) === id
  const scope: FramingScope = {
    id,
    ...(framing ? { framing } : {}),
    situations: parsed.situations.filter(within),
    cues: parsed.cues.filter(within),
    leaps: parsed.leaps.filter(within),
    taste: parsed.taste.filter(within),
  }

  return framing || scope.cues.length + scope.leaps.length + scope.taste.length > 0 ? scope : undefined
}

/** Orders primitives by operator type: attend → mute → leaps → taste. */
export const byOperator = (cues: Cue[], leaps: Leap[], taste: TasteAxis[]): Primitive[] => [
  ...cues.filter((c) => c.kind === "attend").map((item): Primitive => ({ section: "cue", item })),
  ...cues.filter((c) => c.kind === "mute").map((item): Primitive => ({ section: "cue", item })),
  ...leaps.map((item): Primitive => ({ section: "leap", item })),
  ...taste.map((item): Primitive => ({ section: "taste", item })),
]

/** Groups a framing's primitives by situational moment (`## <When>`) in reading order. */
export function situationsOf(scope: FramingScope): SituationGroup[] {
  const orderedKeys: string[] = []
  const metaByWhen = new Map<string, Situation>()

  for (const sit of scope.situations) {
    if (!metaByWhen.has(sit.when)) {
      metaByWhen.set(sit.when, sit)
      orderedKeys.push(sit.when)
    }
  }

  const seen = new Set(orderedKeys)

  for (const item of [...scope.cues, ...scope.leaps, ...scope.taste]) {
    const key = item.situation ?? ""

    if (key && !seen.has(key)) {
      seen.add(key)
      orderedKeys.push(key)
    }
  }

  if ([...scope.cues, ...scope.leaps, ...scope.taste].some((item) => !(item.situation ?? "")) && !seen.has("")) {
    orderedKeys.push("")
  }

  const groups: SituationGroup[] = []

  for (let i = 0; i < orderedKeys.length; i += 1) {
    const when = orderedKeys[i]!
    const match = (item: { situation?: string }) => (item.situation ?? "") === when
    const primitives = byOperator(scope.cues.filter(match), scope.leaps.filter(match), scope.taste.filter(match))

    if (primitives.length === 0) continue

    const meta = metaByWhen.get(when)

    groups.push({
      id: meta?.id ?? (when ? `situation-${i + 1}` : UNSCOPED),
      when,
      ...(meta?.source ? { source: meta.source } : {}),
      primitives,
    })
  }

  return groups
}

type SectionRange = { heading: string; line: number; endLine: number; text: string }

const parseSkillSections = (text: string): SectionRange[] => {
  const lines = splitLines(text)
  const starts: { heading: string; line: number }[] = []
  let inFence = false
  let inFrontmatter = lines.length > 0 && lines[0]?.trim() === "---"

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1
    const trimmed = lines[i]!.trim()

    if (inFrontmatter) {
      if (i > 0 && trimmed === "---") inFrontmatter = false
      continue
    }
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const h2 = /^##\s+(.+)$/.exec(trimmed)

    if (h2) starts.push({ heading: h2[1]!.trim(), line: lineNo })
  }

  return starts.map((section, idx) => {
    const nextStart = starts[idx + 1]
    const endLine = nextStart ? nextStart.line - 1 : lines.length

    return { heading: section.heading, line: section.line, endLine, text: lines.slice(section.line - 1, endLine).join("\n") }
  })
}

const scanCentroidWords = (text: string): { words: string[]; firstLine: number } => {
  const lines = splitLines(text)
  const found: string[] = []
  const seen = new Set<string>()
  let firstLine = 0
  let inFence = false

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!
    const trimmed = raw.trim()

    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    CENTROID_RE.lastIndex = 0
    for (const match of raw.matchAll(CENTROID_RE)) {
      const word = match[0].toLowerCase()

      if (firstLine === 0) firstLine = i + 1
      if (!seen.has(word)) {
        seen.add(word)
        found.push(word)
      }
    }
  }

  return { words: found, firstLine }
}

const computeWindowDensity = (parsed: ParsedPromptware, windowDocs: readonly PromptFile[]): number => {
  let salient = 0
  let mechanics = 0

  for (const doc of windowDocs) {
    const kinds = parsed.fileKinds[doc.path]

    if (!kinds) continue
    for (const kind of kinds) {
      if (SALIENT_LINE_KINDS.has(kind)) salient += 1
      else if (kind === "mechanics") mechanics += 1
    }
  }

  const total = salient + mechanics

  return total > 0 ? salient / total : 1
}

const scoreLens = (
  parsed: ParsedPromptware,
  files: readonly PromptFile[],
  scopeId: string,
  gate: GateKind,
  sourceFile: string | undefined,
  alwaysCount: number,
  rootBloated: boolean,
  deadHeadingFiles: ReadonlySet<string>
): FramingMetrics => {
  const rootDoc = files.find((doc) => doc.path === "SKILL.md")
  const refDoc = gate === "reference" && sourceFile && sourceFile !== "SKILL.md" ? files.find((doc) => doc.path === sourceFile) : undefined
  const windowDocs = [rootDoc, refDoc].filter((doc): doc is PromptFile => Boolean(doc))
  const windowLines = windowDocs.reduce((sum, doc) => sum + doc.lines, 0)
  const densityRatio = computeWindowDensity(parsed, windowDocs)

  const scope = scopeOf(parsed, scopeId)
  const attend = scope ? scope.cues.filter((c) => c.kind === "attend").length : 0
  const mute = scope ? scope.cues.filter((c) => c.kind === "mute").length : 0
  const leaps = scope ? scope.leaps.length : 0
  const taste = scope ? scope.taste.length : 0
  const primitives = attend + mute + leaps + taste
  const suppress = mute + leaps + taste
  const overloaded = primitives > MAX_APERTURE_PRIMITIVES || attend > MAX_APERTURE_ATTEND

  const excessPrimitives = Math.max(0, primitives - MAX_APERTURE_PRIMITIVES)
  const excessAttend = Math.max(0, attend - MAX_APERTURE_ATTEND)
  const apertureFactor = Math.max(0.35, 1 - excessPrimitives * 0.05 - excessAttend * 0.05)

  let hygieneFactor = 1

  if (primitives >= 2 && mute === 0) hygieneFactor -= 0.18
  if (primitives >= 2 && suppress === 0) hygieneFactor -= 0.22
  if (gate === "always" && alwaysCount >= 2) hygieneFactor -= 0.25
  if (rootBloated) hygieneFactor -= 0.15
  if (windowDocs.some((doc) => deadHeadingFiles.has(doc.path))) hygieneFactor -= 0.12

  if (scope) {
    for (const axis of scope.taste) {
      if (!axis.reject.trim() || !axis.prefer.trim() || STRAWMAN_RE.test(axis.loser)) {
        hygieneFactor -= 0.15
      }
    }
  }
  hygieneFactor = Math.max(0.35, hygieneFactor)

  return {
    primitives,
    attend,
    mute,
    suppress,
    windowLines,
    density: Math.round(densityRatio * 100),
    contrast: Math.round(100 * densityRatio * apertureFactor * hygieneFactor),
    overloaded,
  }
}

/** Parses and analyzes a skill's PromptFile list: framings, contrast scores, and all 9 deterministic diagnostics. */
export function analyzePromptware(slug: string, files: readonly PromptFile[]): AnalyzedPromptware {
  const parsed = parsePromptware(slug, files)
  const mapped = parsed.framings.length + parsed.cues.length + parsed.leaps.length + parsed.taste.length > 0
  const diagnostics: Diagnostic[] = []
  const skillMd = files.find((doc) => doc.path === "SKILL.md")
  const rootLines = skillMd?.lines ?? 0
  const gatedLines = files.filter((doc) => doc.path !== "SKILL.md").reduce((sum, doc) => sum + doc.lines, 0)
  const allAnchors: SourceAnchor[] = [
    ...parsed.framings.map((f) => f.source),
    ...parsed.cues.map((c) => c.source),
    ...parsed.leaps.map((l) => l.source),
    ...parsed.taste.map((t) => t.source),
  ].filter((a): a is SourceAnchor => Boolean(a?.file))

  // 1. kv-leakage: 2+ framings loaded unconditionally.
  const alwaysFramings = parsed.framings.filter((f) => f.gate === "always")
  const collidingAlways = alwaysFramings.length >= 2

  if (collidingAlways) {
    const first = alwaysFramings[0]?.source

    diagnostics.push({
      code: "kv-leakage",
      severity: "warn",
      summary: `${alwaysFramings.length} framings load unconditionally`,
      detail: `Colliding always-loaded framings (${alwaysFramings.map((f) => f.id).join(", ")}) contaminate KV attention when only one situation applies; gate situational framings behind a reference, lens, or surface.`,
      ...(first?.file ? { file: first.file } : {}),
      ...(first?.line !== undefined ? { line: first.line } : {}),
    })
  }

  // 2. root-bloat: SKILL.md exceeds 90 lines.
  const rootBloated = Boolean(skillMd && skillMd.lines > ROOT_LINE_BUDGET)

  if (skillMd && rootBloated) {
    diagnostics.push({
      code: "root-bloat",
      severity: "warn",
      summary: `SKILL.md exceeds ${ROOT_LINE_BUDGET}-line budget (${skillMd.lines} lines)`,
      detail: `Always-loaded root prompt is ${skillMd.lines} lines (budget <= ${ROOT_LINE_BUDGET}). Move deep procedures and situational detail into gated references/*.md files.`,
      file: "SKILL.md",
      line: ROOT_LINE_BUDGET + 1,
    })
  }

  // 3. blind-prior: mapped skill with zero mute cues.
  if (mapped && parsed.cues.filter((c) => c.kind === "mute").length === 0) {
    diagnostics.push({
      code: "blind-prior",
      severity: "warn",
      summary: "No wince detectors (mute cues) declared",
      detail: "Foreground signals are mapped without disarming any false-positive LLM reflexes. Add mute cues naming plausible defaults this skill suppresses.",
    })
  }

  // 4 & 5. unanchored-taste and strawman-taste.
  for (const axis of parsed.taste) {
    const missingReject = !axis.reject.trim()
    const missingPrefer = !axis.prefer.trim()

    if (missingReject || missingPrefer) {
      const missing = missingReject && missingPrefer ? "reject and prefer" : missingReject ? "reject" : "prefer"

      diagnostics.push({
        code: "unanchored-taste",
        severity: "warn",
        summary: `Taste axis "${axis.id}" lacks threshold pair`,
        detail: `"${axis.winner} > ${axis.loser}" is missing a concrete ${missing} calibration example.`,
        ...(axis.source?.file ? { file: axis.source.file } : {}),
        ...(axis.source?.line !== undefined ? { line: axis.source.line } : {}),
      })
    }

    if (STRAWMAN_RE.test(axis.loser)) {
      diagnostics.push({
        code: "strawman-taste",
        severity: "warn",
        summary: `Taste axis "${axis.id}" sacrifices a strawman`,
        detail: `"${axis.loser}" is an obvious bad rather than a competing good. True taste encodes a desirable quality willingly sacrificed for "${axis.winner}".`,
        ...(axis.source?.file ? { file: axis.source.file } : {}),
        ...(axis.source?.line !== undefined ? { line: axis.source.line } : {}),
      })
    }
  }

  // 6. centroid-words: vague adjectives in SKILL.md outside fenced code blocks.
  if (skillMd) {
    const centroid = scanCentroidWords(skillMd.text)

    if (centroid.words.length > 0) {
      diagnostics.push({
        code: "centroid-words",
        severity: "note",
        summary: `${centroid.words.length} vague centroid ${centroid.words.length === 1 ? "word" : "words"} in SKILL.md`,
        detail: `Found ${centroid.words.join(", ")} (first at SKILL.md:${centroid.firstLine}). Replace generic centroid adjectives with concrete cues or threshold pairs.`,
        file: "SKILL.md",
        line: centroid.firstLine,
      })
    }
  }

  // 7. unmapped-sections: ## headings in SKILL.md without any SKILL.md source anchor or salient line.
  let unmappedHeadings: UnmappedHeading[] = []
  const unmappedLines: Record<string, Set<number>> = {}

  if (mapped && skillMd) {
    const sections = parseSkillSections(skillMd.text)
    const rootAnchors = allAnchors.filter((a) => a.file === "SKILL.md")
    const kinds = parsed.fileKinds["SKILL.md"]

    unmappedHeadings = sections
      .filter((section) => {
        if (
          rootAnchors.some((anchor) => {
            if (anchor.line !== undefined && anchor.line >= section.line && anchor.line <= section.endLine) return true
            if (anchor.quote && section.text.includes(anchor.quote)) return true

            return false
          })
        ) {
          return false
        }

        if (kinds) {
          for (let lineNo = section.line; lineNo <= section.endLine; lineNo += 1) {
            const kind = kinds[lineNo - 1]

            if (kind && SALIENT_LINE_KINDS.has(kind)) return false
          }
        }

        return true
      })
      .map((section) => ({ heading: section.heading, file: "SKILL.md", line: section.line }))

    if (unmappedHeadings.length > 0) {
      unmappedLines["SKILL.md"] = new Set(unmappedHeadings.map((h) => h.line))
      diagnostics.push({
        code: "unmapped-sections",
        severity: "note",
        summary: `${unmappedHeadings.length} unmapped ${unmappedHeadings.length === 1 ? "section" : "sections"} in SKILL.md`,
        detail: `Sections without salience anchors: ${unmappedHeadings.map((h) => `${h.heading} (L${h.line})`).join(", ")}.`,
        file: "SKILL.md",
        line: unmappedHeadings[0]!.line,
      })
    }
  }

  // 8. dead-heading: ## headings repeating operator categories instead of naming a domain situation.
  const primitiveAnchors: SourceAnchor[] = [
    ...parsed.cues.map((c) => c.source),
    ...parsed.leaps.map((l) => l.source),
    ...parsed.taste.map((t) => t.source),
  ].filter((a): a is SourceAnchor => Boolean(a?.file))
  const deadHeadingFiles = new Set<string>()
  const deadHeadingLines: Record<string, Set<number>> = {}

  if (mapped) {
    for (const doc of files) {
      const sections = parseSkillSections(doc.text)
      const docPrimitiveAnchors = primitiveAnchors.filter((a) => a.file === doc.path)

      for (const section of sections) {
        const cleaned = section.heading.replace(/\s+#+\s*$/, "").trim()

        if (!isDeadHeading(cleaned)) continue

        const holdsPrimitives = docPrimitiveAnchors.some((a) => a.line !== undefined && a.line > section.line && a.line <= section.endLine)

        if (!holdsPrimitives) continue

        deadHeadingFiles.add(doc.path)
        ;(deadHeadingLines[doc.path] ??= new Set()).add(section.line)
        diagnostics.push({
          code: "dead-heading",
          severity: "warn",
          summary: `Heading "## ${cleaned}" names syntax buckets instead of a situation`,
          detail: `At ${doc.path}:${section.line}, "## ${cleaned}" repeats operator categories rather than scoping when its rules fire. Name the situational moment instead.`,
          file: doc.path,
          line: section.line,
        })
      }
    }
  }

  // 9. Per-framing contrast & aperture-overload diagnostic.
  const scoredFramings: Framing[] = parsed.framings.map((f) => ({
    ...f,
    metrics: scoreLens(parsed, files, f.id, f.gate, f.source?.file, alwaysFramings.length, rootBloated, deadHeadingFiles),
  }))

  for (const f of scoredFramings) {
    const m = f.metrics!

    if (!m.overloaded) continue

    const reasons = [
      m.primitives > MAX_APERTURE_PRIMITIVES ? `${m.primitives} primitives (max ${MAX_APERTURE_PRIMITIVES})` : "",
      m.attend > MAX_APERTURE_ATTEND ? `${m.attend} Attend signals (max ${MAX_APERTURE_ATTEND})` : "",
    ]
      .filter(Boolean)
      .join(", ")

    diagnostics.push({
      code: "aperture-overload",
      severity: "warn",
      summary: `Framing "${f.name}" exceeds aperture (${reasons})`,
      detail: `Foregrounding too many cues inside one lens flattens attention contrast (${m.contrast}% contrast). Split distinct situations into separate gated references or collapse routine Attend bullets into forcing leaps.`,
      ...(f.source?.file ? { file: f.source.file } : {}),
      ...(f.source?.line !== undefined ? { line: f.source.line } : {}),
    })
  }

  const unscopedMetrics = scopeOf(parsed, UNSCOPED)
    ? scoreLens(parsed, files, UNSCOPED, "always", "SKILL.md", alwaysFramings.length, rootBloated, deadHeadingFiles)
    : undefined

  if (unscopedMetrics?.overloaded) {
    const reasons = [
      unscopedMetrics.primitives > MAX_APERTURE_PRIMITIVES ? `${unscopedMetrics.primitives} primitives (max ${MAX_APERTURE_PRIMITIVES})` : "",
      unscopedMetrics.attend > MAX_APERTURE_ATTEND ? `${unscopedMetrics.attend} Attend signals (max ${MAX_APERTURE_ATTEND})` : "",
    ]
      .filter(Boolean)
      .join(", ")

    diagnostics.push({
      code: "aperture-overload",
      severity: "warn",
      summary: `Unscoped primitives exceed aperture (${reasons})`,
      detail: `Foregrounding too many cues outside any framing flattens attention contrast (${unscopedMetrics.contrast}% contrast). Group them into gated situational framings.`,
      ...(skillMd ? { file: "SKILL.md", line: 1 } : {}),
    })
  }

  let contrast = 0

  if (mapped) {
    const withPrimitives = scoredFramings.filter((f) => (f.metrics?.primitives ?? 0) > 0).map((f) => f.metrics!.contrast)
    const candidates = [
      ...(withPrimitives.length > 0 ? withPrimitives : scoredFramings.map((f) => f.metrics!.contrast)),
      ...(unscopedMetrics ? [unscopedMetrics.contrast] : []),
    ]

    contrast = candidates.length > 0 ? Math.min(...candidates) : parsed.salienceShare
  }

  return {
    ...parsed,
    framings: scoredFramings,
    mapped,
    contrast,
    rootLines,
    gatedLines,
    collidingAlways,
    unmappedHeadings,
    unmappedLines,
    deadHeadingLines,
    diagnostics,
    ...(unscopedMetrics ? { unscoped: unscopedMetrics } : {}),
  }
}
