// Pure Salience GFM promptware analyzer computing framing metrics, line budgets, diagnostics, and microscope views

import { isDeadHeading, parseSkillDocs } from "./parser.ts"
import { displayTitle } from "./types.ts"
import type {
  Diagnostic,
  Framing,
  PromptDoc,
  SkillBudget,
  SkillDetailView,
  SkillStatus,
  SkillSummary,
  UnmappedHeading,
} from "./types.ts"
import { framingKey } from "./zoom.ts"

const ROOT_LINE_BUDGET = 120
const APERTURE_LIMIT = 14
const CENTROID_RE = /\b(best practices|clean code|high quality|production[- ]ready|robust|scalable|seamless|thoughtful|world[- ]class)\b/i

export interface AnalyzeSkillInput {
  readonly slug: string
  readonly title?: string
  readonly path: string
  readonly home: boolean
  readonly hasBaba: boolean
  readonly files: readonly PromptDoc[]
}

export interface AnalyzedSkill {
  readonly summary: SkillSummary
  readonly detail: SkillDetailView
}

function findUnmappedHeadings(files: readonly PromptDoc[], mappedFiles: ReadonlySet<string>): UnmappedHeading[] {
  const out: UnmappedHeading[] = []

  for (const doc of files) {
    const lines = doc.text.replace(/\r\n/g, "\n").split("\n")
    let inFence = false
    let inFm = lines[0]?.trim() === "---"

    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i]!.trim()

      if (inFm) {
        if (i > 0 && trimmed === "---") {
          inFm = false
        }
        continue
      }
      if (/^(```|~~~)/.test(trimmed)) {
        inFence = !inFence
        continue
      }
      if (inFence) {
        continue
      }
      const m = /^##\s+(.+)$/.exec(trimmed)

      if (m && !mappedFiles.has(doc.file)) {
        out.push({ heading: m[1]!.trim(), file: doc.file, line: i + 1 })
      }
    }
  }

  return out
}

export function analyzePromptSkill(input: AnalyzeSkillInput): AnalyzedSkill {
  const title = input.title?.trim() || displayTitle(input.slug)
  const parsed = parseSkillDocs(input.slug, title, [...input.files])
  const annotatedFiles: PromptDoc[] = input.files.map((doc) => ({
    file: doc.file,
    lines: doc.lines,
    text: doc.text,
    ...(parsed.fileKinds[doc.file] ? { kinds: parsed.fileKinds[doc.file] } : {}),
  }))

  const mappedDocFiles = new Set<string>()

  for (const item of [...parsed.framings, ...parsed.cues, ...parsed.leaps, ...parsed.taste]) {
    if (item.source?.file) {
      mappedDocFiles.add(item.source.file)
    }
  }

  const rootDoc = annotatedFiles.find((f) => f.file === "SKILL.md")
  const rootLines = rootDoc?.lines ?? 0
  const gatedLines = annotatedFiles.filter((f) => f.file !== "SKILL.md").reduce((acc, f) => acc + f.lines, 0)
  const unmappedHeadings = findUnmappedHeadings(annotatedFiles, mappedDocFiles)

  const mappedAnchors =
    parsed.framings.length + parsed.cues.length + parsed.leaps.length + parsed.taste.length
  const mapped = mappedAnchors > 0
  const draft = annotatedFiles.length === 0

  const mappedView = {
    slug: input.slug,
    framings: parsed.framings,
    situations: parsed.situations,
    cues: parsed.cues,
    leaps: parsed.leaps,
    taste: parsed.taste,
  }

  const enrichedFramings: Framing[] = parsed.framings.map((framing) => {
    const cues = parsed.cues.filter((c) => framingKey(mappedView, c.framing) === framing.id)
    const leaps = parsed.leaps.filter((l) => framingKey(mappedView, l.framing) === framing.id)
    const taste = parsed.taste.filter((t) => framingKey(mappedView, t.framing) === framing.id)
    const attend = cues.filter((c) => c.kind === "attend").length
    const mute = cues.filter((c) => c.kind === "mute").length
    const primitives = cues.length + leaps.length + taste.length
    const fileLines = framing.source?.file
      ? annotatedFiles.find((d) => d.file === framing.source!.file)?.lines ?? 0
      : rootLines

    return {
      ...framing,
      metrics: {
        primitives,
        attend,
        mute,
        suppress: mute,
        windowLines: fileLines,
        overloaded: primitives > APERTURE_LIMIT,
      },
    }
  })

  const diagnostics: Diagnostic[] = []

  if (rootLines > ROOT_LINE_BUDGET) {
    diagnostics.push({
      code: "root-bloat",
      severity: "warn",
      summary: `SKILL.md is ${rootLines} lines (budget ${ROOT_LINE_BUDGET})`,
      detail: "Move situation-specific material behind references/*.md gates so standing context stays sharp.",
      file: "SKILL.md",
      line: 1,
    })
  }

  const alwaysCount = enrichedFramings.filter((f) => f.gate === "always").length
  if (alwaysCount > 1) {
    diagnostics.push({
      code: "kv-leakage",
      severity: "warn",
      summary: `${alwaysCount} standing framings loaded at once`,
      detail: "Keep one standing framing in SKILL.md and place other lenses behind explicit situation gates.",
      file: "SKILL.md",
    })
  }

  for (const framing of enrichedFramings) {
    if (framing.metrics?.overloaded) {
      diagnostics.push({
        code: "aperture-overload",
        severity: "warn",
        summary: `Framing "${framing.name}" holds ${framing.metrics.primitives} primitives`,
        detail: `Split across finer situational gates so no active lens exceeds ${APERTURE_LIMIT} operators.`,
        ...(framing.source?.file ? { file: framing.source.file } : {}),
        ...(framing.source?.line ? { line: framing.source.line } : {}),
      })
    }
  }

  for (const doc of annotatedFiles) {
    const lines = doc.text.replace(/\r\n/g, "\n").split("\n")
    let inFence = false
    let inFm = lines[0]?.trim() === "---"

    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i]!.trim()

      if (inFm) {
        if (i > 0 && trimmed === "---") {
          inFm = false
        }
        continue
      }
      if (/^(```|~~~)/.test(trimmed)) {
        inFence = !inFence
        continue
      }
      if (inFence) {
        continue
      }
      const m = /^##\s+(.+)$/.exec(trimmed)

      if (m && isDeadHeading(m[1]!.trim())) {
        diagnostics.push({
          code: "dead-heading",
          severity: "note",
          summary: `Dead bucket heading "${m[1]!.trim()}"`,
          detail: "Rename the heading to a concrete domain situation instead of a syntax label.",
          file: doc.file,
          line: i + 1,
        })
      }
    }
  }

  for (const axis of parsed.taste) {
    if (!axis.reject && !axis.prefer) {
      diagnostics.push({
        code: "unanchored-taste",
        severity: "note",
        summary: `Taste axis "${axis.winner} > ${axis.loser}" has no concrete Reject/Prefer pair`,
        detail: "Anchor the sacrifice with an explicit Reject and Prefer contrast.",
        ...(axis.source?.file ? { file: axis.source.file } : {}),
        ...(axis.source?.line ? { line: axis.source.line } : {}),
      })
    }
  }

  for (const doc of annotatedFiles) {
    const lines = doc.text.replace(/\r\n/g, "\n").split("\n")

    for (let i = 0; i < lines.length; i += 1) {
      const m = CENTROID_RE.exec(lines[i]!)

      if (m) {
        diagnostics.push({
          code: "centroid-words",
          severity: "note",
          summary: `Generic centroid phrase "${m[1]}" in ${doc.file}:${i + 1}`,
          detail: "Replace vague quality adjectives with an observable cue or concrete trade-off.",
          file: doc.file,
          line: i + 1,
        })
        break
      }
    }
  }

  const warnings = diagnostics.filter((d) => d.severity === "warn").length
  const status: SkillStatus = draft ? "draft" : warnings > 0 ? "warn" : "ok"
  const standing = enrichedFramings.find((f) => f.gate === "always")
  const budget: SkillBudget = {
    rootLines,
    gatedLines,
    mappedAnchors,
    unmappedHeadings,
  }

  const summary: SkillSummary = {
    at: `/skills/${input.slug}`,
    slug: input.slug,
    title,
    path: input.path,
    home: input.home,
    hasBaba: input.hasBaba,
    thesis: parsed.thesis,
    posture: standing?.name ?? "",
    gates: enrichedFramings.map((f) => f.gate),
    mapped,
    draft,
    status,
    counts: {
      framings: enrichedFramings.length,
      attend: parsed.cues.filter((c) => c.kind === "attend").length,
      mute: parsed.cues.filter((c) => c.kind === "mute").length,
      leaps: parsed.leaps.length,
      taste: parsed.taste.length,
      openWinces: 0,
      flagged: 0,
      warnings,
    },
    budget: { rootLines, gatedLines },
  }

  const detail: SkillDetailView = {
    at: `/skills/${input.slug}`,
    slug: input.slug,
    title,
    path: input.path,
    hasBaba: input.hasBaba,
    thesis: parsed.thesis,
    boundary: parsed.boundary,
    mapped,
    draft,
    status,
    budget,
    framings: enrichedFramings,
    situations: parsed.situations,
    cues: parsed.cues,
    leaps: parsed.leaps,
    taste: parsed.taste,
    winces: [],
    diagnostics,
    files: annotatedFiles,
  }

  return { summary, detail }
}
