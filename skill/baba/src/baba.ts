// The root skill's baba (babavoss), serving the shell's own places: Settings at /settings, and at /skills its microscope: cognitive
// X-ray of what an Agent Skill makes salient — situational framings and gates, foreground cues vs wince detectors, leaps
// in judgement, taste sacrifice pairs, diagnostics, and wince capture.
// Read at five magnifications, each its own route: the workspace, a skill, a framing, one primitive, its source line.
import { homedir } from "node:os"
import { basename } from "node:path"
import {
  action,
  baba,
  DEFAULTS,
  detail,
  readSettings,
  settingsFile,
  settingsOf,
  view,
  watchSettings,
  writeSettings,
  type Settings,
  type Update,
} from "babavoss/core"
import { displayTitle, projectDir, readCustomSkillDir, scanWorkspaceSkills, watchWorkspace } from "./disk.ts"
import { isDeadHeading, nextId, parseSkillDocs, SALIENT_LINE_KINDS, type LineKind, type ParsedSkill } from "./parser.ts"
import {
  docOf,
  flaggedOf,
  framingKey,
  groundedAt,
  groundedPath,
  headlineOf,
  kindOf,
  paths,
  primitiveOf,
  scopeOf,
  sequenceOf,
  situationsOf,
  UNSCOPED,
  type Section,
} from "./zoom.ts"
import { heardSettings, preview, set, settingsView, type SettingsCommand, type SettingsEvent } from "./settings.ts"

export type { LineKind, ParsedSkill }
export { isDeadHeading }

export type SourceAnchor = { file: string; line?: number; quote?: string }
export type GateKind = "always" | "reference" | "lens" | "member" | "surface"
export type CueKind = "attend" | "mute"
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
  flagged: boolean
  metrics?: FramingMetrics
}
export type Situation = { id: string; framing: string; when: string; source?: SourceAnchor }
export type Cue = { id: string; kind: CueKind; framing: string; situation?: string; signal: string; why: string; source?: SourceAnchor; flagged: boolean }
export type Leap = { id: string; framing: string; situation?: string; naive: string; leap: string; consequence: string; source?: SourceAnchor; flagged: boolean }
export type TasteAxis = {
  id: string
  framing: string
  situation?: string
  winner: string
  loser: string
  reject: string
  prefer: string
  source?: SourceAnchor
  flagged: boolean
}
/** The form a judge's wince lands as: a line cut, a Mute cue, a leap, a taste threshold, a narrower situation or boundary, a gate or description. */
export const WINCE_KINDS = ["cut", "mute", "leap", "taste", "scope", "gate"] as const
export type WinceKind = (typeof WINCE_KINDS)[number]
/** `judge` is the name of the framing that winced, where a judge did: the baba is told `agent`, never which. `kind` is the form it lands as. */
export type Wince = { id: number; text: string; context: string; actor: string; judge?: string; kind?: WinceKind; resolvedBy: string }
export type PromptDoc = { file: string; lines: number; text: string; kinds?: LineKind[] }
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
export type Diagnostic = { code: DiagnosticCode; severity: "warn" | "note"; summary: string; detail: string; file?: string; line?: number }
export type UnmappedHeading = { heading: string; file: string; line: number }
export type SkillBudget = {
  rootLines: number
  gatedLines: number
  mappedAnchors: number
  unmappedHeadings: UnmappedHeading[]
  salienceLines: number
  mechanicsLines: number
  salienceShare: number
  contrast: number
}
export type SkillStatus = "ok" | "warn" | "draft"
export type SkillCounts = {
  framings: number
  attend: number
  mute: number
  leaps: number
  taste: number
  openWinces: number
  flagged: number
  warnings: number
}
export type SkillSummary = {
  at: string
  slug: string
  title: string
  path: string
  /** Found in the person's home skill folders, not the project's: set apart on the page, folded. */
  home: boolean
  thesis: string
  /** The standing framing's name: who the skill makes of its reader, in two or three words. */
  posture: string
  /** Each framing's gate, in order: the skill's gate topology at a glance. */
  gates: GateKind[]
  mapped: boolean
  draft: boolean
  status: SkillStatus
  counts: SkillCounts
  budget: { rootLines: number; gatedLines: number; salienceShare: number; contrast: number }
}
export type SkillsView = {
  title: string
  how: string
  project: string
  skills: SkillSummary[]
}
export type SkillDetailView = {
  at: string
  slug: string
  title: string
  path: string
  thesis: string
  boundary: string
  mapped: boolean
  draft: boolean
  status: SkillStatus
  budget: SkillBudget
  framings: Framing[]
  situations: Situation[]
  cues: Cue[]
  leaps: Leap[]
  taste: TasteAxis[]
  winces: Wince[]
  diagnostics: Diagnostic[]
  files: PromptDoc[]
}
export type DiscoveredSkill = { slug: string; title: string; path: string; description?: string; files: PromptDoc[] }

export type SkillEntry = {
  slug: string
  title: string
  path: string
  customTitle: boolean
  customPath: boolean
  thesis: string
  boundary: string
  framings: Framing[]
  situations: Situation[]
  cues: Cue[]
  leaps: Leap[]
  taste: TasteAxis[]
  flaggedKeys: string[]
  winces: Wince[]
  files: PromptDoc[]
  salienceLines: number
  mechanicsLines: number
  salienceShare: number
}

export type Model = {
  project: string
  skills: Record<string, SkillEntry>
  /** The person's settings as their file last said them: the file is the truth. */
  settings: Settings
}

export type Command =
  | { kind: "watch-workspace" }
  | { kind: "scan-workspace" }
  | { kind: "read-skill-files"; slug: string; path: string }
  | SettingsCommand

export type Event =
  | { kind: "workspace-synced"; project: string; skills: DiscoveredSkill[] }
  | { kind: "skill-files-read"; slug: string; path: string; files: PromptDoc[] }
  | SettingsEvent
  | { kind: "none" }

type Result = Update<Model, Command>

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const GATES: readonly GateKind[] = ["always", "reference", "lens", "member", "surface"]
const CUE_KINDS: readonly CueKind[] = ["attend", "mute"]
const FLAG_SECTIONS = ["framing", "cue", "leap", "taste"] as const
type FlagSection = (typeof FLAG_SECTIONS)[number]
const ROOT_LINE_BUDGET = 90
export const MAX_APERTURE_PRIMITIVES = 10
export const MAX_APERTURE_ATTEND = 5
const STRAWMAN_RE = /\b(bug|bugs|broken|bad|messy|clutter|slop|garbage|noise|ugly|slow|wrong)\b/i
const CENTROID_RE = /\b(clean|modern|seamless|intuitive|tasteful|best practices|idiomatic|robust|elegant)\b/gi

const HOW =
  "Disk skills at /skills/:slug are parsed deterministically from Salience GFM in SKILL.md + references/*.md (live-watched via fs.watch). " +
  "Edit markdown directly on disk to update framings, cues, leaps, taste, and boundary; human flags and winces survive rescans. " +
  "Use upsert only for unbound pre-file drafts without disk files. " +
  "The grammar, a line per primitive with its limit and diagnostic, is in the root skill's references/authoring.md. " +
  "Zoom one level per route: /skills/:slug (posture and gates), /skills/:slug/framings/:id (one framing's primitives), " +
  "/skills/:slug/cues/:id, /skills/:slug/leaps/:id and /skills/:slug/taste/:id (one primitive), /skills/:slug/rethink (diagnostics, winces, flags; a judge's wince names its framing and the form it lands as), " +
  "and /skills/:slug/source/:doc[/:line] (the grounded lines; :doc is SKILL or a reference's stem). " +
  "The person's settings, shared by every session and project, are at /settings."

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

const flagKey = (section: FlagSection, id: string): string => `${section}:${id}`

const isMapped = (skill: SkillEntry): boolean => skill.framings.length + skill.cues.length + skill.leaps.length + skill.taste.length > 0

const emptySkill = (slug: string, title?: string, path?: string): SkillEntry => ({
  slug,
  title: title?.trim() || displayTitle(slug),
  path: path?.trim() || "",
  customTitle: Boolean(title?.trim()),
  customPath: Boolean(path?.trim()),
  thesis: "",
  boundary: "",
  framings: [],
  situations: [],
  cues: [],
  leaps: [],
  taste: [],
  flaggedKeys: [],
  winces: [],
  files: [],
  salienceLines: 0,
  mechanicsLines: 0,
  salienceShare: 0,
})

const applyParsedFiles = (skill: SkillEntry, files: PromptDoc[]): SkillEntry => {
  const parsed = parseSkillDocs(skill.slug, skill.title, files)
  const flaggedSet = new Set(skill.flaggedKeys)
  const annotatedFiles: PromptDoc[] = files.map((doc) => ({
    file: doc.file,
    lines: doc.lines,
    text: doc.text,
    ...(parsed.fileKinds[doc.file] ? { kinds: parsed.fileKinds[doc.file] } : {}),
  }))

  return {
    ...skill,
    thesis: parsed.thesis,
    boundary: parsed.boundary,
    framings: parsed.framings.map((f) => ({ ...f, flagged: flaggedSet.has(flagKey("framing", f.id)) })),
    situations: parsed.situations,
    cues: parsed.cues.map((c) => ({ ...c, flagged: flaggedSet.has(flagKey("cue", c.id)) })),
    leaps: parsed.leaps.map((l) => ({ ...l, flagged: flaggedSet.has(flagKey("leap", l.id)) })),
    taste: parsed.taste.map((t) => ({ ...t, flagged: flaggedSet.has(flagKey("taste", t.id)) })),
    files: annotatedFiles,
    salienceLines: parsed.salienceLines,
    mechanicsLines: parsed.mechanicsLines,
    salienceShare: parsed.salienceShare,
  }
}

const parseSource = (raw: unknown, label: string): { ok: true; value?: SourceAnchor } | { ok: false; error: string } => {
  if (raw === undefined || raw === null) return { ok: true, value: undefined }
  if (!isRecord(raw)) return { ok: false, error: `${label}.source must be an object with { file, line?, quote? }` }

  const file = str(raw.file)

  if (!file) return { ok: false, error: `${label}.source.file must be a non-empty string` }

  let line: number | undefined

  if (raw.line !== undefined) {
    if (typeof raw.line !== "number" || !Number.isInteger(raw.line) || raw.line < 1) {
      return { ok: false, error: `${label}.source.line must be a positive integer` }
    }
    line = raw.line
  }

  let quote: string | undefined

  if (raw.quote !== undefined) {
    if (typeof raw.quote !== "string") return { ok: false, error: `${label}.source.quote must be a string` }
    const trimmed = raw.quote.trim()

    if (trimmed) quote = trimmed
  }

  return {
    ok: true,
    value: {
      file,
      ...(line !== undefined ? { line } : {}),
      ...(quote !== undefined ? { quote } : {}),
    },
  }
}

type SectionRange = { heading: string; line: number; endLine: number; text: string }

const parseSkillSections = (text: string): SectionRange[] => {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  const total = text.length === 0 ? 0 : lines[lines.length - 1] === "" ? lines.length - 1 : lines.length
  const starts: { heading: string; line: number }[] = []
  let inFence = false
  let inFrontmatter = total > 0 && lines[0]?.trim() === "---"

  for (let i = 0; i < total; i += 1) {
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

    if (h2) {
      starts.push({ heading: h2[1]!.trim(), line: lineNo })
    }
  }

  return starts.map((section, idx) => {
    const nextStart = starts[idx + 1]
    const endLine = nextStart ? nextStart.line - 1 : total
    const slice = lines.slice(section.line - 1, endLine).join("\n")

    return { heading: section.heading, line: section.line, endLine, text: slice }
  })
}

const scanCentroidWords = (text: string): { words: string[]; firstLine: number } => {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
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

const computeWindowDensity = (skill: SkillEntry, windowDocs: readonly PromptDoc[]): number => {
  if (windowDocs.some((doc) => doc.kinds)) {
    let salient = 0
    let mechanics = 0

    for (const doc of windowDocs) {
      if (!doc.kinds) continue
      for (const kind of doc.kinds) {
        if (SALIENT_LINE_KINDS.has(kind)) salient += 1
        else if (kind === "mechanics") mechanics += 1
      }
    }

    const total = salient + mechanics

    return total > 0 ? salient / total : 1
  }

  if (skill.files.length === 0) return 1

  return skill.salienceShare / 100
}

const scoreLens = (
  skill: SkillEntry,
  scopeId: string,
  gate: GateKind,
  sourceFile: string | undefined,
  alwaysCount: number,
  rootBloated: boolean,
  deadHeadingFiles: ReadonlySet<string>,
): FramingMetrics => {
  const rootDoc = skill.files.find((doc) => doc.file === "SKILL.md")
  const refDoc = gate === "reference" && sourceFile && sourceFile !== "SKILL.md" ? skill.files.find((doc) => doc.file === sourceFile) : undefined
  const windowDocs = [rootDoc, refDoc].filter((doc): doc is PromptDoc => Boolean(doc))
  const windowLines = windowDocs.reduce((sum, doc) => sum + doc.lines, 0)
  const densityRatio = computeWindowDensity(skill, windowDocs)

  const scope = scopeOf(skill, scopeId)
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
  if (windowDocs.some((doc) => deadHeadingFiles.has(doc.file))) hygieneFactor -= 0.12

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

/** Computes all deterministic diagnostics, per-framing contrast metrics, and attention budget for a skill entry. */
export function analyzeSkill(skill: SkillEntry): { diagnostics: Diagnostic[]; budget: SkillBudget; mapped: boolean; framings: Framing[] } {
  const mapped = isMapped(skill)
  const diagnostics: Diagnostic[] = []
  const skillMd = skill.files.find((doc) => doc.file === "SKILL.md")
  const rootLines = skillMd?.lines ?? 0
  const gatedLines = skill.files.filter((doc) => doc.file !== "SKILL.md").reduce((sum, doc) => sum + doc.lines, 0)
  const allAnchors: SourceAnchor[] = [
    ...skill.framings.map((f) => f.source),
    ...skill.cues.map((c) => c.source),
    ...skill.leaps.map((l) => l.source),
    ...skill.taste.map((t) => t.source),
  ].filter((a): a is SourceAnchor => Boolean(a?.file))

  // 1. kv-leakage: 2+ framings loaded unconditionally.
  const alwaysFramings = skill.framings.filter((f) => f.gate === "always")

  if (alwaysFramings.length >= 2) {
    const first = alwaysFramings[0]?.source

    diagnostics.push({
      code: "kv-leakage",
      severity: "warn",
      summary: `${alwaysFramings.length} framings load unconditionally`,
      detail: `Colliding always-loaded framings (${alwaysFramings.map((f) => f.id).join(", ")}) contaminate KV attention when only one situation applies; gate situational framings behind a reference, lens, or baba.`,
      ...(first?.file ? { file: first.file } : {}),
      ...(first?.line !== undefined ? { line: first.line } : {}),
    })
  }

  // 2. root-bloat: SKILL.md exceeds 90 lines.
  if (skillMd && skillMd.lines > ROOT_LINE_BUDGET) {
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
  if (mapped && skill.cues.filter((c) => c.kind === "mute").length === 0) {
    diagnostics.push({
      code: "blind-prior",
      severity: "warn",
      summary: "No wince detectors (mute cues) declared",
      detail: "Foreground signals are mapped without disarming any false-positive LLM reflexes. Add mute cues naming plausible defaults this skill suppresses.",
    })
  }

  // 4 & 5. unanchored-taste and strawman-taste.
  for (const axis of skill.taste) {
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

  // 7. unmapped-sections: ## headings in SKILL.md without any SKILL.md source anchor or salient primitive line.
  let unmappedHeadings: UnmappedHeading[] = []

  if (mapped && skillMd) {
    const sections = parseSkillSections(skillMd.text)
    const rootAnchors = allAnchors.filter((a) => a.file === "SKILL.md")
    const kinds = skillMd.kinds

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

  // 8. dead-heading: ## headings that scope primitives using syntax-bucket labels (e.g. "## Salience field", "## Leaps & taste")
  // instead of naming the domain situation / moment when those operators fire.
  const primitiveAnchors: SourceAnchor[] = [
    ...skill.cues.map((c) => c.source),
    ...skill.leaps.map((l) => l.source),
    ...skill.taste.map((t) => t.source),
  ].filter((a): a is SourceAnchor => Boolean(a?.file))
  const deadHeadingFiles = new Set<string>()

  if (mapped) {
    for (const doc of skill.files) {
      const sections = parseSkillSections(doc.text)
      const docPrimitiveAnchors = primitiveAnchors.filter((a) => a.file === doc.file)

      for (const section of sections) {
        const clean = section.heading.replace(/\s+#+\s*$/, "").trim()

        if (!isDeadHeading(clean)) continue

        const holdsPrimitives = docPrimitiveAnchors.some(
          (a) => a.line !== undefined && a.line > section.line && a.line <= section.endLine,
        )

        if (!holdsPrimitives) continue

        deadHeadingFiles.add(doc.file)
        diagnostics.push({
          code: "dead-heading",
          severity: "warn",
          summary: `Heading "## ${clean}" names syntax buckets instead of a situation`,
          detail: `At ${doc.file}:${section.line}, "## ${clean}" repeats operator categories rather than scoping when its rules fire. Name the situational moment (e.g. "## When a reply pivots intent" or "## Below 640px sidekick width").`,
          file: doc.file,
          line: section.line,
        })
      }
    }
  }

  // 9. Per-framing active-window contrast & aperture-overload diagnostic.
  const rootBloated = Boolean(skillMd && skillMd.lines > ROOT_LINE_BUDGET)
  const scoredFramings: Framing[] = skill.framings.map((f) => ({
    ...f,
    metrics: scoreLens(skill, f.id, f.gate, f.source?.file, alwaysFramings.length, rootBloated, deadHeadingFiles),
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

  const unscopedMetrics = scopeOf(skill, UNSCOPED) ? scoreLens(skill, UNSCOPED, "always", "SKILL.md", alwaysFramings.length, rootBloated, deadHeadingFiles) : undefined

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
    const candidates = [...(withPrimitives.length > 0 ? withPrimitives : scoredFramings.map((f) => f.metrics!.contrast)), ...(unscopedMetrics ? [unscopedMetrics.contrast] : [])]

    contrast = candidates.length > 0 ? Math.min(...candidates) : skill.salienceShare
  }

  return {
    mapped,
    diagnostics,
    framings: scoredFramings,
    budget: {
      rootLines,
      gatedLines,
      mappedAnchors: allAnchors.length,
      unmappedHeadings,
      salienceLines: skill.salienceLines,
      mechanicsLines: skill.mechanicsLines,
      salienceShare: skill.salienceShare,
      contrast,
    },
  }
}

const projectSkill = (skill: SkillEntry) => {
  const { mapped, diagnostics, budget, framings } = analyzeSkill(skill)
  const openWinces = skill.winces.filter((w) => !w.resolvedBy).length
  const flagged =
    skill.framings.filter((f) => f.flagged).length +
    skill.cues.filter((c) => c.flagged).length +
    skill.leaps.filter((l) => l.flagged).length +
    skill.taste.filter((t) => t.flagged).length
  const warnings = diagnostics.filter((d) => d.severity === "warn").length
  const status: SkillStatus = !mapped && openWinces === 0 ? "draft" : warnings > 0 || openWinces > 0 || flagged > 0 ? "warn" : "ok"
  const counts: SkillCounts = {
    framings: skill.framings.length,
    attend: skill.cues.filter((c) => c.kind === "attend").length,
    mute: skill.cues.filter((c) => c.kind === "mute").length,
    leaps: skill.leaps.length,
    taste: skill.taste.length,
    openWinces,
    flagged,
    warnings,
  }

  return { mapped, diagnostics, budget, status, counts, framings }
}

const upsert = action({
  name: "upsert",
  description:
    "Write an unbound pre-file draft skill's salience map from JSON (spec=@-): " +
    "{ slug, title?, path?, thesis?, boundary?, framings?, cues?, leaps?, taste? }. " +
    "Refused for disk-backed skills — edit their Salience GFM markdown on disk instead.",
  subject: {},
  inputs: { spec: "string" },
  agentOnly: true,
  update: (m: Model, { spec }): Result => {
    let parsed: unknown

    try {
      parsed = JSON.parse(spec)
    } catch (error) {
      return { refused: `spec must be valid JSON: ${error instanceof Error ? error.message : String(error)}` }
    }

    if (!isRecord(parsed)) return { refused: "spec must be a JSON object with at least a kebab-case slug" }

    const slug = str(parsed.slug)

    if (!SLUG_RE.test(slug)) return { refused: 'slug must be lowercase kebab-case (e.g. "promptware"), matching /^[a-z0-9]+(?:-[a-z0-9]+)*$/' }

    const existing = m.skills[slug]
    const hasEmptyCustomPath = typeof parsed.path === "string" && parsed.path.trim() === ""

    if (existing && existing.files.length > 0 && !hasEmptyCustomPath) {
      const origin = `${existing.path || "disk"}/SKILL.md`

      return {
        refused:
          `skill "${slug}" is parsed deterministically from ${origin}: ` +
          "edit its Salience GFM markdown on disk instead of calling upsert (upsert is only for unbound drafts without disk files)",
      }
    }

    const flaggedKeys = existing?.flaggedKeys ?? []
    const flaggedSet = new Set(flaggedKeys)

    for (const f of existing?.framings ?? []) if (f.flagged) flaggedSet.add(flagKey("framing", f.id))
    for (const c of existing?.cues ?? []) if (c.flagged) flaggedSet.add(flagKey("cue", c.id))
    for (const l of existing?.leaps ?? []) if (l.flagged) flaggedSet.add(flagKey("leap", l.id))
    for (const t of existing?.taste ?? []) if (t.flagged) flaggedSet.add(flagKey("taste", t.id))

    const framings: Framing[] = []

    if (parsed.framings !== undefined) {
      if (!Array.isArray(parsed.framings)) return { refused: "framings must be an array" }

      const used = new Set<string>()

      for (let i = 0; i < parsed.framings.length; i += 1) {
        const raw = parsed.framings[i]

        if (!isRecord(raw)) return { refused: `framings[${i}] must be an object` }

        const name = str(raw.name)
        const gate = str(raw.gate) as GateKind

        if (!name) return { refused: `framings[${i}].name must be a non-empty string` }
        if (!GATES.includes(gate)) return { refused: `framings[${i}].gate must be one of ${GATES.join(", ")}` }

        const src = parseSource(raw.source, `framings[${i}]`)

        if (!src.ok) return { refused: src.error }

        const id = nextId(str(raw.id) || name, used, `framing-${i + 1}`)

        framings.push({
          id,
          name,
          when: str(raw.when),
          stance: str(raw.stance),
          gate,
          ...(src.value ? { source: src.value } : {}),
          flagged: flaggedSet.has(flagKey("framing", id)),
        })
      }
    }

    const cues: Cue[] = []

    if (parsed.cues !== undefined) {
      if (!Array.isArray(parsed.cues)) return { refused: "cues must be an array" }

      const used = new Set<string>()

      for (let i = 0; i < parsed.cues.length; i += 1) {
        const raw = parsed.cues[i]

        if (!isRecord(raw)) return { refused: `cues[${i}] must be an object` }

        const kind = str(raw.kind) as CueKind
        const signal = str(raw.signal)

        if (!CUE_KINDS.includes(kind)) return { refused: `cues[${i}].kind must be one of ${CUE_KINDS.join(", ")}` }
        if (!signal) return { refused: `cues[${i}].signal must be a non-empty string` }

        const src = parseSource(raw.source, `cues[${i}]`)

        if (!src.ok) return { refused: src.error }

        const id = nextId(str(raw.id) || signal, used, `${kind}-${i + 1}`)
        const situation = str(raw.situation)

        cues.push({
          id,
          kind,
          framing: str(raw.framing),
          ...(situation ? { situation } : {}),
          signal,
          why: str(raw.why),
          ...(src.value ? { source: src.value } : {}),
          flagged: flaggedSet.has(flagKey("cue", id)),
        })
      }
    }

    const leaps: Leap[] = []

    if (parsed.leaps !== undefined) {
      if (!Array.isArray(parsed.leaps)) return { refused: "leaps must be an array" }

      const used = new Set<string>()

      for (let i = 0; i < parsed.leaps.length; i += 1) {
        const raw = parsed.leaps[i]

        if (!isRecord(raw)) return { refused: `leaps[${i}] must be an object` }

        const naive = str(raw.naive)
        const leap = str(raw.leap)

        if (!naive) return { refused: `leaps[${i}].naive must be a non-empty string` }
        if (!leap) return { refused: `leaps[${i}].leap must be a non-empty string` }

        const src = parseSource(raw.source, `leaps[${i}]`)

        if (!src.ok) return { refused: src.error }

        const id = nextId(str(raw.id) || leap, used, `leap-${i + 1}`)
        const situation = str(raw.situation)

        leaps.push({
          id,
          framing: str(raw.framing),
          ...(situation ? { situation } : {}),
          naive,
          leap,
          consequence: str(raw.consequence),
          ...(src.value ? { source: src.value } : {}),
          flagged: flaggedSet.has(flagKey("leap", id)),
        })
      }
    }

    const taste: TasteAxis[] = []

    if (parsed.taste !== undefined) {
      if (!Array.isArray(parsed.taste)) return { refused: "taste must be an array" }

      const used = new Set<string>()

      for (let i = 0; i < parsed.taste.length; i += 1) {
        const raw = parsed.taste[i]

        if (!isRecord(raw)) return { refused: `taste[${i}] must be an object` }

        const winner = str(raw.winner)
        const loser = str(raw.loser)

        if (!winner) return { refused: `taste[${i}].winner must be a non-empty string` }
        if (!loser) return { refused: `taste[${i}].loser must be a non-empty string` }

        const src = parseSource(raw.source, `taste[${i}]`)

        if (!src.ok) return { refused: src.error }

        const id = nextId(str(raw.id) || `${winner}-over-${loser}`, used, `taste-${i + 1}`)
        const situation = str(raw.situation)

        taste.push({
          id,
          framing: str(raw.framing),
          ...(situation ? { situation } : {}),
          winner,
          loser,
          reject: str(raw.reject),
          prefer: str(raw.prefer),
          ...(src.value ? { source: src.value } : {}),
          flagged: flaggedSet.has(flagKey("taste", id)),
        })
      }
    }

    const hasTitle = typeof parsed.title === "string" && parsed.title.trim().length > 0
    const hasPath = typeof parsed.path === "string" && parsed.path.trim().length > 0
    const nextPath = hasEmptyCustomPath ? "" : hasPath ? str(parsed.path) : (existing?.path ?? "")
    const pathChanged = Boolean(nextPath && nextPath !== existing?.path)
    const entry: SkillEntry = {
      slug,
      title: hasTitle ? str(parsed.title) : (existing?.title ?? displayTitle(slug)),
      path: nextPath,
      customTitle: hasTitle ? true : (existing?.customTitle ?? false),
      customPath: hasEmptyCustomPath ? false : hasPath ? true : (existing?.customPath ?? false),
      thesis: typeof parsed.thesis === "string" ? parsed.thesis.trim() : (existing?.thesis ?? ""),
      boundary: typeof parsed.boundary === "string" ? parsed.boundary.trim() : (existing?.boundary ?? ""),
      framings,
      situations: [],
      cues,
      leaps,
      taste,
      flaggedKeys: [...flaggedSet],
      winces: existing?.winces ?? [],
      files: [],
      salienceLines: 0,
      mechanicsLines: 0,
      salienceShare: 0,
    }

    return {
      model: { ...m, skills: { ...m.skills, [slug]: entry } },
      ...(pathChanged ? { commands: [{ kind: "read-skill-files", slug, path: nextPath }] } : {}),
    }
  },
})

const scan = action({
  name: "scan",
  description: "Rescan workspace skill directories and reload SKILL.md and references/*.md from disk.",
  subject: {},
  inputs: {},
  update: (m: Model): Result => ({
    model: m,
    commands: [{ kind: "scan-workspace" }],
  }),
})

const appendWince = (skill: SkillEntry, text: string, context: string, actor: string, judge: string, kind: WinceKind | undefined): SkillEntry => {
  const nextWinceId = skill.winces.reduce((max, item) => Math.max(max, item.id), 0) + 1

  return {
    ...skill,
    winces: [...skill.winces, { id: nextWinceId, text, context, actor, ...(judge && { judge }), ...(kind && { kind }), resolvedBy: "" }],
  }
}

const logWince = action({
  name: "log_wince",
  description: "Log a raw taste violation (wince) against a skill slug for later distillation; a judge names its framing in judge= and the form it lands as in kind=.",
  subject: {},
  inputs: {
    slug: "string",
    text: { type: "string", kind: "line" },
    context: { type: "string", kind: "line", optional: true },
    judge: { type: "string", kind: "line", optional: true },
    kind: { type: "string", choices: WINCE_KINDS, optional: true },
  },
  update: (m: Model, { slug, text, context, judge, kind }, call): Result => {
    const cleanSlug = slug.trim()
    const cleanText = text.trim()

    if (!SLUG_RE.test(cleanSlug)) return { refused: 'slug must be lowercase kebab-case (e.g. "promptware")' }
    if (!cleanText) return { refused: "wince text must not be empty" }

    const base = m.skills[cleanSlug] ?? emptySkill(cleanSlug)
    const next = appendWince(base, cleanText, (context ?? "").trim(), call.actor, (judge ?? "").trim(), kind)

    return { model: { ...m, skills: { ...m.skills, [cleanSlug]: next } } }
  },
})

const toggleFlagKey = (keys: string[], key: string): string[] =>
  keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]

const flag = action({
  name: "flag",
  description: "Toggle the designer's review flag on a framing, cue, leap, or taste axis by id.",
  subject: { slug: "string" },
  inputs: {
    section: { type: "string", choices: FLAG_SECTIONS },
    id: "string",
  },
  update: (m: Model, { slug, section, id }): Result => {
    const skill = m.skills[slug]

    if (!skill) return { refused: `skill "${slug}" was not found` }

    const targetId = id.trim()
    const key = flagKey(section, targetId)

    if (section === "framing") {
      if (!skill.framings.some((f) => f.id === targetId)) return { refused: `framing "${targetId}" was not found in "${slug}"` }

      return {
        model: {
          ...m,
          skills: {
            ...m.skills,
            [slug]: {
              ...skill,
              flaggedKeys: toggleFlagKey(skill.flaggedKeys, key),
              framings: skill.framings.map((f) => (f.id === targetId ? { ...f, flagged: !f.flagged } : f)),
            },
          },
        },
      }
    }

    if (section === "cue") {
      if (!skill.cues.some((c) => c.id === targetId)) return { refused: `cue "${targetId}" was not found in "${slug}"` }

      return {
        model: {
          ...m,
          skills: {
            ...m.skills,
            [slug]: {
              ...skill,
              flaggedKeys: toggleFlagKey(skill.flaggedKeys, key),
              cues: skill.cues.map((c) => (c.id === targetId ? { ...c, flagged: !c.flagged } : c)),
            },
          },
        },
      }
    }

    if (section === "leap") {
      if (!skill.leaps.some((l) => l.id === targetId)) return { refused: `leap "${targetId}" was not found in "${slug}"` }

      return {
        model: {
          ...m,
          skills: {
            ...m.skills,
            [slug]: {
              ...skill,
              flaggedKeys: toggleFlagKey(skill.flaggedKeys, key),
              leaps: skill.leaps.map((l) => (l.id === targetId ? { ...l, flagged: !l.flagged } : l)),
            },
          },
        },
      }
    }

    if (!skill.taste.some((t) => t.id === targetId)) return { refused: `taste axis "${targetId}" was not found in "${slug}"` }

    return {
      model: {
        ...m,
        skills: {
          ...m.skills,
          [slug]: {
            ...skill,
            flaggedKeys: toggleFlagKey(skill.flaggedKeys, key),
            taste: skill.taste.map((t) => (t.id === targetId ? { ...t, flagged: !t.flagged } : t)),
          },
        },
      },
    }
  },
})

const wince = action({
  name: "wince",
  description: "Log a new taste violation (wince) on this skill; a judge names its framing in judge= and the form it lands as in kind=.",
  subject: { slug: "string" },
  inputs: {
    text: { type: "string", kind: "line" },
    context: { type: "string", kind: "line", optional: true },
    judge: { type: "string", kind: "line", optional: true },
    kind: { type: "string", choices: WINCE_KINDS, optional: true },
  },
  update: (m: Model, { slug, text, context, judge, kind }, call): Result => {
    const skill = m.skills[slug]

    if (!skill) return { refused: `skill "${slug}" was not found` }

    const cleanText = text.trim()

    if (!cleanText) return { refused: "wince text must not be empty" }

    return {
      model: {
        ...m,
        skills: { ...m.skills, [slug]: appendWince(skill, cleanText, (context ?? "").trim(), call.actor, (judge ?? "").trim(), kind) },
      },
    }
  },
})

const resolveWince = action({
  name: "resolve_wince",
  description: 'Mark a wince as resolved (defaults by="distilled"; pass by="" to reopen).',
  subject: { slug: "string" },
  inputs: {
    id: "number",
    by: { type: "string", kind: "line", optional: true },
  },
  update: (m: Model, { slug, id, by }): Result => {
    const skill = m.skills[slug]

    if (!skill) return { refused: `skill "${slug}" was not found` }
    if (!skill.winces.some((w) => w.id === id)) return { refused: `wince #${id} was not found in "${slug}"` }

    const resolvedBy = by === undefined ? "distilled" : by.trim()

    return {
      model: {
        ...m,
        skills: {
          ...m.skills,
          [slug]: {
            ...skill,
            winces: skill.winces.map((w) => (w.id === id ? { ...w, resolvedBy } : w)),
          },
        },
      },
    }
  },
})

const remove = action({
  name: "remove",
  description: "Remove this skill from the microscope.",
  subject: { slug: "string" },
  inputs: {},
  update: (m: Model, { slug }): Result => {
    if (!m.skills[slug]) return { refused: `skill "${slug}" was not found` }

    const next = { ...m.skills }

    delete next[slug]

    return { model: { ...m, skills: next } }
  },
})

/** How many lines a source line is read with, on each side of it. */
const SOURCE_CONTEXT = 4

/** One primitive at its own route: the item, the framing it is read under, where it stands among that framing's, and its grounded line. */
const primitiveView = (m: Model, slug: string | undefined, section: Section, id: string | undefined) => {
  const skill = slug ? m.skills[slug] : undefined
  const found = skill && id ? primitiveOf(skill, section, id) : undefined

  if (!skill || !found) return undefined

  const key = framingKey(skill, found.item.framing)
  const scope = scopeOf(skill, key)
  const siblings = scope ? sequenceOf(scope) : []
  const index = siblings.findIndex((p) => p.section === section && p.item.id === found.item.id)
  const beside = (p: (typeof siblings)[number] | undefined) => (p ? { at: paths.primitive(skill.slug, p.section, p.item.id), headline: headlineOf(p) } : undefined)
  const source = found.item.source
  const grounds = skill.files.some((f) => f.file === source?.file)

  return {
    at: paths.primitive(skill.slug, section, found.item.id),
    up: { at: paths.framing(skill.slug, key), title: scope?.framing?.name ?? "Unscoped" },
    slug: skill.slug,
    section,
    kind: kindOf(found),
    [section]: found.item,
    position: { n: index + 1, of: siblings.length },
    previous: beside(siblings[index - 1]),
    next: beside(siblings[index + 1]),
    grounded: source && grounds ? { at: paths.source(skill.slug, source.file, source.line) } : undefined,
    flag: flag.bind({ slug: skill.slug }),
  }
}

const pages = view<Model, Command>([upsert, scan, logWince, flag, wince, resolveWince, remove, set, preview], {
  "/settings": settingsView,
  // The root of the baba's own paths: what it is, and where its places stand, which its page's switch offers. The shell
  // shows those places at its root, from its own list of them (host/runtime/places.ts), which a spec holds equal to this.
  "/": () => ({
    title: "Babavoss",
    how: "The root skill's baba: skills' promptware at /skills, the person's settings at /settings.",
    places: [
      { at: "/skills", title: "Skills" },
      { at: "/settings", title: "Settings" },
    ],
  }),
  "/skills": (m) => {
    const summaries: SkillSummary[] = Object.values(m.skills)
      .map((skill) => {
        const { mapped, status, counts, budget } = projectSkill(skill)

        return {
          at: `/skills/${skill.slug}`,
          slug: skill.slug,
          title: skill.title,
          path: skill.path,
          home: skill.path.startsWith("~/") && skill.slug !== "babavoss",
          thesis: skill.thesis,
          posture: (skill.framings.find((f) => f.gate === "always") ?? skill.framings[0])?.name ?? "",
          gates: skill.framings.map((f) => f.gate),
          mapped,
          draft: skill.files.length === 0,
          status,
          counts,
          budget: { rootLines: budget.rootLines, gatedLines: budget.gatedLines, salienceShare: budget.salienceShare, contrast: budget.contrast },
        }
      })
      .sort((a, b) => {
        if (a.mapped !== b.mapped) return a.mapped ? -1 : 1

        return a.slug.localeCompare(b.slug)
      })

    return {
      title: "Skills",
      how: HOW,
      project: m.project,
      skills: summaries,
      upsert: upsert.bind({}),
      scan: scan.bind({}),
      log_wince: logWince.bind({}),
    }
  },
  "/skills/:slug": (m, { slug }) => {
    const skill = slug ? m.skills[slug] : undefined

    if (!skill) return undefined

    const { mapped, diagnostics, budget, status, framings } = projectSkill(skill)

    return {
      at: `/skills/${skill.slug}`,
      slug: skill.slug,
      title: skill.title,
      path: skill.path,
      thesis: skill.thesis,
      boundary: skill.boundary,
      mapped,
      draft: skill.files.length === 0,
      status,
      budget,
      framings,
      situations: skill.situations,
      cues: skill.cues,
      leaps: skill.leaps,
      taste: skill.taste,
      winces: skill.winces,
      diagnostics,
      files: detail(skill.files),
      flag: flag.bind({ slug: skill.slug }),
      wince: wince.bind({ slug: skill.slug }),
      resolve_wince: resolveWince.bind({ slug: skill.slug }),
      remove: remove.bind({ slug: skill.slug }),
    }
  },
  "/skills/:slug/framings/:id": (m, { slug, id }) => {
    const skill = slug ? m.skills[slug] : undefined

    if (!skill || !id) return undefined

    const { framings } = projectSkill(skill)
    const scope = scopeOf({ ...skill, framings }, id)

    if (!scope) return undefined

    const groups = situationsOf(scope)

    return {
      at: paths.framing(skill.slug, scope.id),
      up: { at: paths.skill(skill.slug), title: skill.title },
      slug: skill.slug,
      framing: scope.framing ?? { id: UNSCOPED, name: "Unscoped", when: "", stance: "", gate: "always", flagged: false },
      situations: groups.map((g) => ({
        id: g.id,
        when: g.when,
        ...(g.source ? { source: g.source } : {}),
        items: g.primitives.map((p) => ({
          kind: kindOf(p),
          headline: headlineOf(p),
          at: paths.primitive(skill.slug, p.section, p.item.id),
        })),
      })),
      cues: scope.cues.map((c) => ({ ...c, at: paths.primitive(skill.slug, "cue", c.id) })),
      leaps: scope.leaps.map((l) => ({ ...l, at: paths.primitive(skill.slug, "leap", l.id) })),
      taste: scope.taste.map((t) => ({ ...t, at: paths.primitive(skill.slug, "taste", t.id) })),
      flag: flag.bind({ slug: skill.slug }),
    }
  },
  "/skills/:slug/cues/:id": (m, { slug, id }) => primitiveView(m, slug, "cue", id),
  "/skills/:slug/leaps/:id": (m, { slug, id }) => primitiveView(m, slug, "leap", id),
  "/skills/:slug/taste/:id": (m, { slug, id }) => primitiveView(m, slug, "taste", id),
  "/skills/:slug/rethink": (m, { slug }) => {
    const skill = slug ? m.skills[slug] : undefined

    if (!skill) return undefined

    return {
      at: paths.rethink(skill.slug),
      up: { at: paths.skill(skill.slug), title: skill.title },
      slug: skill.slug,
      diagnostics: analyzeSkill(skill).diagnostics,
      winces: skill.winces,
      flagged: flaggedOf(skill),
      flag: flag.bind({ slug: skill.slug }),
      wince: wince.bind({ slug: skill.slug }),
      resolve_wince: resolveWince.bind({ slug: skill.slug }),
    }
  },
  "/skills/:slug/source/:doc": (m, { slug, doc }) => {
    const skill = slug ? m.skills[slug] : undefined
    const file = skill && doc ? docOf(skill.files, doc) : undefined

    if (!skill || !file) return undefined

    return {
      at: paths.source(skill.slug, file.file),
      up: { at: paths.skill(skill.slug), title: skill.title },
      slug: skill.slug,
      file: file.file,
      lines: file.lines,
      files: skill.files.map((f) => ({ at: paths.source(skill.slug, f.file), file: f.file, lines: f.lines })),
      text: detail(file.text),
      kinds: detail(file.kinds ?? []),
    }
  },
  "/skills/:slug/source/:doc/:line": (m, { slug, doc, line }) => {
    const skill = slug ? m.skills[slug] : undefined
    const file = skill && doc ? docOf(skill.files, doc) : undefined
    const n = Number(line)

    if (!skill || !file || !/^\d+$/.test(line ?? "") || n < 1 || n > file.lines) return undefined

    const rows = file.text.replace(/\r\n/g, "\n").split("\n")
    const grounded = groundedAt(skill, file.file, n)
    const from = Math.max(1, n - SOURCE_CONTEXT)
    const to = Math.min(file.lines, n + SOURCE_CONTEXT)

    return {
      at: paths.source(skill.slug, file.file, n),
      up: grounded ? { at: groundedPath(skill.slug, grounded) } : { at: paths.skill(skill.slug), title: skill.title },
      slug: skill.slug,
      file: file.file,
      line: n,
      kind: file.kinds?.[n - 1] ?? "mechanics",
      text: rows[n - 1] ?? "",
      context: detail(rows.slice(from - 1, to).map((text, i) => ({ n: from + i, kind: file.kinds?.[from + i - 1] ?? "mechanics", text }))),
    }
  },
})

const heard = (m: Model, event: Event): Result => {
  if (event.kind === "none") return { model: m }
  if (event.kind === "settings-read") return heardSettings(m, event)

  if (event.kind === "workspace-synced") {
    const nextSkills: Record<string, SkillEntry> = {}
    const found = new Set(event.skills.map((skill) => skill.slug))

    // A skill read from a folder that is gone leaves: its winces stay, on a draft of its name; a draft or a custom path stays as it is.
    for (const [slug, skill] of Object.entries(m.skills)) {
      if (found.has(slug) || skill.customPath || skill.files.length === 0) nextSkills[slug] = skill
      else if (skill.winces.length > 0) nextSkills[slug] = { ...emptySkill(slug, skill.customTitle ? skill.title : undefined), winces: skill.winces }
    }

    for (const discovered of event.skills) {
      const existing = nextSkills[discovered.slug]

      if (!existing) {
        const base: SkillEntry = {
          slug: discovered.slug,
          title: discovered.title || displayTitle(discovered.slug),
          path: discovered.path,
          customTitle: false,
          customPath: false,
          thesis: "",
          boundary: "",
          framings: [],
          situations: [],
          cues: [],
          leaps: [],
          taste: [],
          flaggedKeys: [],
          winces: [],
          files: [],
          salienceLines: 0,
          mechanicsLines: 0,
          salienceShare: 0,
        }

        nextSkills[discovered.slug] = discovered.files.length > 0 ? applyParsedFiles(base, discovered.files) : base
      } else {
        const useDiscoveredFiles = !existing.customPath || !existing.path || existing.path === discovered.path
        const updated: SkillEntry = {
          ...existing,
          title: existing.customTitle ? existing.title : discovered.title || existing.title,
          path: existing.customPath ? existing.path : discovered.path,
        }

        if (useDiscoveredFiles && discovered.files.length > 0) {
          nextSkills[discovered.slug] = applyParsedFiles(updated, discovered.files)
        } else {
          nextSkills[discovered.slug] = updated
        }
      }
    }

    return {
      model: {
        project: event.project || m.project,
        skills: nextSkills,
        settings: m.settings,
      },
    }
  }

  if (event.kind === "skill-files-read") {
    const existing = m.skills[event.slug]

    if (!existing || existing.path !== event.path) return { model: m }

    const next = event.files.length > 0 ? applyParsedFiles(existing, event.files) : { ...existing, files: [] }

    return {
      model: {
        ...m,
        skills: {
          ...m.skills,
          [event.slug]: next,
        },
      },
    }
  }

  return { model: m }
}

const restoreSkill = (slug: string, raw: unknown): SkillEntry | null => {
  if (!isRecord(raw) || !SLUG_RE.test(slug)) return null

  const framings = Array.isArray(raw.framings) ? (raw.framings as Framing[]) : []
  const situations = Array.isArray(raw.situations) ? (raw.situations as Situation[]) : []
  const cues = Array.isArray(raw.cues) ? (raw.cues as Cue[]) : []
  const leaps = Array.isArray(raw.leaps) ? (raw.leaps as Leap[]) : []
  const taste = Array.isArray(raw.taste) ? (raw.taste as TasteAxis[]) : []
  const files = Array.isArray(raw.files) ? (raw.files as PromptDoc[]) : []
  const flaggedSet = new Set<string>(
    Array.isArray(raw.flaggedKeys) ? raw.flaggedKeys.filter((k): k is string => typeof k === "string") : [],
  )

  for (const f of framings) if (f.flagged) flaggedSet.add(flagKey("framing", f.id))
  for (const c of cues) if (c.flagged) flaggedSet.add(flagKey("cue", c.id))
  for (const l of leaps) if (l.flagged) flaggedSet.add(flagKey("leap", l.id))
  for (const t of taste) if (t.flagged) flaggedSet.add(flagKey("taste", t.id))

  const entry: SkillEntry = {
    slug,
    title: str(raw.title) || displayTitle(slug),
    path: str(raw.path),
    customTitle: Boolean(raw.customTitle),
    customPath: Boolean(raw.customPath),
    thesis: str(raw.thesis),
    boundary: str(raw.boundary),
    framings,
    situations,
    cues,
    leaps,
    taste,
    flaggedKeys: [...flaggedSet],
    winces: Array.isArray(raw.winces) ? (raw.winces as Wince[]) : [],
    files,
    salienceLines: typeof raw.salienceLines === "number" ? raw.salienceLines : 0,
    mechanicsLines: typeof raw.mechanicsLines === "number" ? raw.mechanicsLines : 0,
    salienceShare: typeof raw.salienceShare === "number" ? raw.salienceShare : 0,
  }

  return files.length > 0 ? applyParsedFiles(entry, files) : entry
}

export default baba<Model, Event, Command>({
  description:
    "The shell's own places: the person's settings at /settings, and at /skills a microscope over skill promptware: its situational framings and gates, " +
    "foreground signals vs wince detectors, leaps in judgement, and taste sacrifice pairs grounded against SKILL.md. " +
    "Use when changing settings, or designing, auditing, distilling, or evolving skill promptware.",
  init: () => ({ project: "", skills: {}, settings: DEFAULTS }),
  restore: (saved) => {
    if (!isRecord(saved)) return { project: "", skills: {}, settings: DEFAULTS }

    const skills: Record<string, SkillEntry> = {}

    if (isRecord(saved.skills)) {
      for (const [slug, raw] of Object.entries(saved.skills)) {
        const entry = restoreSkill(slug, raw)

        if (entry) skills[slug] = entry
      }
    }

    return { project: str(saved.project), skills, settings: settingsOf(saved.settings) }
  },
  start: () => [{ kind: "watch-workspace" }, { kind: "watch-settings" }],
  session: (command) => command.kind === "watch-workspace" || command.kind === "watch-settings",
  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : heard(m, message)),
  view: pages.view,
  run: async (command, send, signal) => {
    const root = projectDir()

    if (command.kind === "watch-settings") {
      const file = settingsFile()
      const stop = watchSettings(file, (settings) => send({ kind: "settings-read", settings }))

      send({ kind: "settings-read", settings: readSettings(file) })
      await new Promise<void>((done) => (signal.aborted ? done() : signal.addEventListener("abort", () => done(), { once: true })))
      stop()

      return
    }
    if (command.kind === "write-settings") {
      writeSettings(settingsFile(), command.settings, { durable: command.durable })

      return
    }

    if (command.kind === "watch-workspace") {
      await watchWorkspace(
        root,
        homedir(),
        (project, skills) => send({ kind: "workspace-synced", project, skills }),
        signal,
      )

      return
    }

    if (command.kind === "scan-workspace") {
      send({ kind: "workspace-synced", project: basename(root) || root, skills: scanWorkspaceSkills(root) })

      return
    }

    if (command.kind === "read-skill-files") {
      send({
        kind: "skill-files-read",
        slug: command.slug,
        path: command.path,
        files: readCustomSkillDir(root, command.path),
      })
    }
  },
  failed: () => ({ kind: "none" }),
})
