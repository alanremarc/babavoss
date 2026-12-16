// Deterministic Salience GFM parser: extracts situational framings, gates, salience cues (attend/mute),
// leaps in judgement, taste sacrifice pairs, boundaries, and each line's kind directly from markdown.
import { displayTitle, toSlug } from "./disk.ts"
import type { Cue, CueKind, Framing, GateKind, Leap, PromptDoc, Situation, SourceAnchor, TasteAxis } from "./baba.ts"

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

export type ParsedSkill = {
  thesis: string
  boundary: string
  framings: Framing[]
  situations: Situation[]
  cues: Cue[]
  leaps: Leap[]
  taste: TasteAxis[]
  lineKinds: Record<string, Record<number, LineKind>>
  fileKinds: Record<string, LineKind[]>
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

const BOUNDARY_BULLET_RE = /^\s*[-*]\s+\*\*Boundary:?\*\*\s*:?\s*(.+)$/i
const BOUNDARY_QUOTE_RE = /^\s*>\s*\*\*Boundary:?\*\*\s*:?\s*(.+)$/i
const REF_GATE_RE = /^\s*[-*]\s+\*\*(.+?):?\*\*\s*(?:→|->)\s*(?:[^[\n]*)\[([^\]]+)\]\(((?:\.\/)?(?:references\/)?[a-zA-Z0-9._-]+\.md)\)(.*)$/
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

/** True when an H2 heading merely repeats syntax/operator bucket labels instead of naming a domain situation. */
export function isDeadHeading(heading: string): boolean {
  const words = heading
    .replace(/[`*_~]/g, "")
    .split(/(?:\s+|&|\/|\+|,|-|—|:|\band\b|\bor\b|\bin\b|\bof\b|\bfor\b)+/i)
    .map((w) => w.trim())
    .filter(Boolean)

  return words.length > 0 && words.every((w) => DEAD_HEADING_TOKEN_RE.test(w))
}

/** Generates a deterministic unique kebab-case id within a section. */
export function nextId(base: string, used: Set<string>, fallback: string): string {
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

const clean = (value: string): string => value.replace(/\s+/g, " ").trim()

const stripColon = (value: string): string => clean(value).replace(/:$/, "").trim()

const cleanHeading = (value: string): string => clean(value.replace(/\s+#+\s*$/, "").replace(/`/g, ""))

const cleanWhy = (first: string, continuations: string[]): string => {
  const head = clean(first).replace(/^(?:—|--)\s*/, "")
  const parts = [head, ...continuations.map(clean)].filter(Boolean)

  return parts.join(" ")
}

const splitLines = (text: string): string[] => {
  if (!text) return []

  const normalized = text.replace(/\r\n/g, "\n").split("\n")

  return normalized[normalized.length - 1] === "" ? normalized.slice(0, -1) : normalized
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
  if (/^(?:[-*+]\s|\d+\.\s|#{1,6}\s|>|```|~~~|\|)/.test(trimmed)) return false

  return true
}

const stemFromFile = (file: string, fallbackTitle: string, slug: string): string => {
  if (file === "SKILL.md") return fallbackTitle.trim() || displayTitle(slug)

  const base = file.split("/").pop() ?? file
  const stem = base.replace(/\.md$/i, "")

  return displayTitle(stem)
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

      const content = clean(BLOCKQUOTE_RE.exec(raw)![1]!)

      if (content) hasFramingBlockquote = true
    }
  }

  return { hasFramingBlockquote, firstH1, ...(firstH1Line !== undefined ? { firstH1Line } : {}) }
}

/** The reference a gate bullet loads and what triggers it: `references/NAME.md` from SKILL.md, or a sibling `NAME.md` from inside a reference. */
function refGate(raw: string, file: string): { trigger: string; refPath: string } | undefined {
  const match = REF_GATE_RE.exec(raw)

  if (!match) return undefined

  const link = match[3]!.replace(/^\.\//, "")
  const refPath = link.startsWith("references/") ? link : file.startsWith("references/") ? `references/${link}` : ""

  return refPath && refPath !== file ? { trigger: stripColon(match[1]!), refPath } : undefined
}

/** Every reference's trigger and the gate line that names it, read before any document is scanned: a reference may be gated by one that sorts after it. */
function collectGates(ordered: PromptDoc[]): { refTriggers: Map<string, string>; refGateSource: Map<string, SourceAnchor> } {
  const refTriggers = new Map<string, string>()
  const refGateSource = new Map<string, SourceAnchor>()

  for (const doc of ordered) {
    const lines = splitLines(doc.text)
    const fmEnd = frontmatterEndIndex(lines)
    let fenceChar = ""
    let fenceLen = 0

    for (let i = fmEnd + 1; i < lines.length; i += 1) {
      const raw = lines[i]!

      if (fenceChar) {
        if (isFenceClose(raw, fenceChar, fenceLen)) fenceChar = ""
        continue
      }

      const fenceOpen = FENCE_OPEN_RE.exec(raw)

      if (fenceOpen) {
        fenceChar = fenceOpen[1]![0]!
        fenceLen = fenceOpen[1]!.length
        continue
      }

      const gate = refGate(raw, doc.file)

      if (!gate || refTriggers.has(gate.refPath)) continue
      refTriggers.set(gate.refPath, gate.trigger)
      refGateSource.set(gate.refPath, { file: doc.file, line: i + 1, quote: raw.trim() })
    }
  }

  return { refTriggers, refGateSource }
}

/** Deterministically parses Salience GFM primitives and each line's kind from a skill's markdown docs. */
export function parseSkillDocs(slug: string, fallbackTitle: string, files: PromptDoc[]): ParsedSkill {
  const ordered = [...files].sort((a, b) => {
    if (a.file === "SKILL.md" && b.file !== "SKILL.md") return -1
    if (b.file === "SKILL.md" && a.file !== "SKILL.md") return 1

    return a.file.localeCompare(b.file)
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
  const { refTriggers, refGateSource } = collectGates(ordered)
  const lineKinds: Record<string, Record<number, LineKind>> = {}
  const fileKinds: Record<string, LineKind[]> = {}


  for (const doc of ordered) {
    const lines = splitLines(doc.text)
    const kinds: LineKind[] = Array.from({ length: lines.length }, () => "mechanics")
    const fmEnd = frontmatterEndIndex(lines)
    const isRoot = doc.file === "SKILL.md"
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

      const sectionKey = `${doc.file}::${activeFramingId}::${currentH2Line}`

      if (!situationBySection.has(sectionKey)) {
        const id = nextId(currentH2, usedSituationIds, `situation-${situations.length + 1}`)
        const entry: Situation = {
          id,
          framing: activeFramingId,
          when: currentH2,
          source: { file: doc.file, line: currentH2Line, quote: currentH2Quote },
        }

        situations.push(entry)
        situationBySection.set(sectionKey, entry)
      }

      return currentH2
    }

    // If SKILL.md gated this reference file but the ref has no framing blockquote, synthesize one before scanning its items.
    if (!isRoot && refTriggers.has(doc.file)) {
      const inspected = inspectRefDoc(lines)

      if (!inspected.hasFramingBlockquote) {
        const name = inspected.firstH1 || stemFromFile(doc.file, fallbackTitle, slug)
        const id = nextId(name, usedFramingIds, `framing-${framings.length + 1}`)
        const source = refGateSource.get(doc.file) ?? { file: doc.file, ...(inspected.firstH1Line ? { line: inspected.firstH1Line } : {}) }

        framings.push({
          id,
          name,
          when: refTriggers.get(doc.file) ?? "",
          stance: "",
          gate: "reference",
          source,
          flagged: false,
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

      // 1a. Boundary blockquote.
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

      // 3. Framing blockquote (consecutive > lines excluding > **Boundary:**).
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
        const name = boldPrefix ? stripColon(boldPrefix[1]!) : nearestHeading || stemFromFile(doc.file, fallbackTitle, slug)
        const stance = boldPrefix ? clean(boldPrefix[2]!) : merged
        const gate: GateKind = isRoot ? "always" : "reference"
        const isFirstRoot = isRoot && !seenRootBlockquote
        const when = isRoot ? currentH2 || (isFirstRoot ? "Always active when skill loads" : "") : (refTriggers.get(doc.file) ?? "")
        const id = nextId(name, usedFramingIds, `framing-${framings.length + 1}`)

        framings.push({
          id,
          name,
          when,
          stance,
          gate,
          source: { file: doc.file, line: lineNo, quote: trimmed },
          flagged: false,
        })
        activeFramingId = id
        if (isFirstRoot) {
          seenRootBlockquote = true
          thesis = stance
        }
        continue
      }

      // 1b. Boundary bullet.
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

      // 2a. Reference Gate dispatch bullet.
      if (refGate(raw, doc.file)) {
        kinds[i] = "gate"
        continue
      }

      // 2b. Inline Role / State Gate bullet (lens, coroutine, member, or baba).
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
          source: { file: doc.file, line: lineNo, quote: trimmed },
          flagged: false,
        })
        continue
      }

      // 4. Salience Cue bullet (Attend — / Mute —).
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
          source: { file: doc.file, line: lineNo, quote: trimmed },
          flagged: false,
        })
        continue
      }

      // 5. Leap in Judgement bullet (~~Naive~~ → **Leap:** Consequence).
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
          source: { file: doc.file, line: lineNo, quote: trimmed },
          flagged: false,
        })
        continue
      }

      // 6. Encoded Taste bullet (**Winner > Loser:** + nested Reject / Prefer).
      const tasteMatch = TASTE_RE.exec(raw)

      if (tasteMatch && !TASTE_GUARD_RE.test(clean(tasteMatch[1]!)) && !refGate(raw, doc.file)) {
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
          source: { file: doc.file, line: lineNo, quote: trimmed },
          flagged: false,
        })
        continue
      }

      kinds[i] = "mechanics"
    }

    const byLine: Record<number, LineKind> = {}

    for (let i = 0; i < kinds.length; i += 1) {
      const kind = kinds[i]!

      byLine[i + 1] = kind
    }

    lineKinds[doc.file] = byLine
    fileKinds[doc.file] = kinds
  }

  return {
    thesis,
    boundary,
    framings,
    situations,
    cues,
    leaps,
    taste,
    lineKinds,
    fileKinds,
  }
}
