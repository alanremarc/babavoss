// Zoom grammar of a skill's pages: their five magnification levels, the route of each, and what a route's lens holds

import type { Cue, Framing, Leap, PromptDoc, Situation, SourceAnchor, TasteAxis } from "../../sdk/contracts/index.ts"
import { pathOfPlace } from "./studio-routes.ts"

export type Section = "cue" | "leap" | "taste"
export type Level = 1 | 2 | 3 | 4 | 5

/** The ladder, from the least magnification to the most: each level shows one grain and nothing finer. */
export const LEVEL_NAMES = ["Folder", "Skill", "Framing", "Primitive", "Source"] as const

/** The framing id that addresses primitives scoped to no framing. */
export const UNSCOPED = "unscoped"

export type Zoom =
  | { kind: "folder"; level: 1 }
  | { kind: "skill"; level: 2; slug: string }
  | { kind: "framing"; level: 3; slug: string; framing: string }
  | { kind: "rethink"; level: 3; slug: string }
  | { kind: "primitive"; level: 4; slug: string; section: Section; id: string }
  | { kind: "source"; level: 5; slug: string; doc: string; line?: number }

/** What a lens reads of a skill: the detail view carries it. */
export type Mapped = { slug: string; framings: Framing[]; situations?: Situation[]; cues: Cue[]; leaps: Leap[]; taste: TasteAxis[] }

export type Primitive = { section: "cue"; item: Cue } | { section: "leap"; item: Leap } | { section: "taste"; item: TasteAxis }

export type Scope = { id: string; framing?: Framing; situations: Situation[]; cues: Cue[]; leaps: Leap[]; taste: TasteAxis[] }

/** One situational moment inside a framing, with the sparse operators active when that moment holds. */
type SituationGroup = { id: string; when: string; source?: SourceAnchor; primitives: Primitive[] }

/** What a source line grounds: a framing or one primitive. */
export type Grounded = { kind: "framing"; id: string } | { kind: "primitive"; section: Section; id: string }

const SEGMENT: Record<Section, string> = { cue: "cues", leap: "leaps", taste: "taste" }
const SECTION: Record<string, Section> = { cues: "cue", leaps: "leap", taste: "taste" }

/** A promptware file's one-segment key in a route: `SKILL` for SKILL.md, a reference's stem for references/NAME.md. */
function docKey(file: string): string {
  if (file === "SKILL.md") return "SKILL"

  const stem = (file.split("/").pop() ?? file).replace(/\.md$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-")

  return stem === "SKILL" ? "references-SKILL" : stem
}

export const docOf = <D extends Pick<PromptDoc, "file">>(files: readonly D[], key: string): D | undefined => files.find((doc) => docKey(doc.file) === key)

export const paths = {
  skill: (slug: string): string => `/-/skills/${slug}`,
  framing: (slug: string, id: string): string => `/-/skills/${slug}/framings/${id}`,
  rethink: (slug: string): string => `/-/skills/${slug}/rethink`,
  primitive: (slug: string, section: Section, id: string): string => `/-/skills/${slug}/${SEGMENT[section]}/${id}`,
  source: (slug: string, file: string, line?: number): string => `/-/skills/${slug}/source/${docKey(file)}${line === undefined ? "" : `/${line}`}`,
}

const decoded = (segment: string): string => {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** The lens a route addresses; undefined where the route has another shape. */
export function parseZoom(route: string): Zoom | undefined {
  const [root, ...parts] = pathOfPlace(route).split("/").filter(Boolean).map(decoded)

  if (root === undefined) return { kind: "folder", level: 1 }
  if (root !== "-" || parts[0] !== "skills" || parts.length < 2 || parts.length > 5) return undefined

  const slug = parts[1]!
  const [, , area, id, tail] = parts

  if (area === undefined) return { kind: "skill", level: 2, slug }
  if (area === "rethink" && id === undefined) return { kind: "rethink", level: 3, slug }
  if (id === undefined) return undefined
  if (area === "framings" && tail === undefined) return { kind: "framing", level: 3, slug, framing: id }
  if (SECTION[area] && tail === undefined) return { kind: "primitive", level: 4, slug, section: SECTION[area], id }
  if (area !== "source") return undefined
  if (tail === undefined) return { kind: "source", level: 5, slug, doc: id }

  const line = Number(tail)

  return /^\d+$/.test(tail) && line >= 1 ? { kind: "source", level: 5, slug, doc: id, line } : undefined
}

/** The route of a lens: `parseZoom` read back. */
export function pathOf(zoom: Zoom): string {
  if (zoom.kind === "folder") return "/"
  if (zoom.kind === "skill") return paths.skill(zoom.slug)
  if (zoom.kind === "framing") return paths.framing(zoom.slug, zoom.framing)
  if (zoom.kind === "rethink") return paths.rethink(zoom.slug)
  if (zoom.kind === "primitive") return paths.primitive(zoom.slug, zoom.section, zoom.id)

  return `/-/skills/${zoom.slug}/source/${zoom.doc}${zoom.line === undefined ? "" : `/${zoom.line}`}`
}

/** The framing a primitive is read under: its own where that names one of the skill's, else the unscoped lens. */
export const framingKey = (skill: Mapped, framing: string): string => (skill.framings.some((f) => f.id === framing) ? framing : UNSCOPED)

/** One framing's lens: the framing and the primitives scoped to it; undefined where the skill has no such lens. */
export function scopeOf(skill: Mapped, id: string): Scope | undefined {
  const framing = skill.framings.find((f) => f.id === id)

  if (!framing && id !== UNSCOPED) return undefined

  const within = (item: { framing: string }) => framingKey(skill, item.framing) === id
  const scope: Scope = {
    id,
    ...(framing ? { framing } : {}),
    situations: (skill.situations ?? []).filter(within),
    cues: skill.cues.filter(within),
    leaps: skill.leaps.filter(within),
    taste: skill.taste.filter(within),
  }

  return framing || scope.cues.length + scope.leaps.length + scope.taste.length > 0 ? scope : undefined
}

const byOperator = (cues: Cue[], leaps: Leap[], taste: TasteAxis[]): Primitive[] => [
  ...cues.filter((c) => c.kind === "attend").map((item): Primitive => ({ section: "cue", item })),
  ...cues.filter((c) => c.kind === "mute").map((item): Primitive => ({ section: "cue", item })),
  ...leaps.map((item): Primitive => ({ section: "leap", item })),
  ...taste.map((item): Primitive => ({ section: "taste", item })),
]

/** Groups a framing's primitives by situational moment (`## <When>`) in reading order, ordering operators within each moment. */
export function situationsOf(scope: Scope): SituationGroup[] {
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

  const hasUnscoped = [...scope.cues, ...scope.leaps, ...scope.taste].some((item) => !(item.situation ?? ""))

  if (hasUnscoped && !seen.has("")) orderedKeys.push("")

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

/** A lens's primitives in the order it is read: grouped by situational moment where moments are named, else attend → mute → leaps → taste. */
export function sequenceOf(scope: Scope): Primitive[] {
  const groups = situationsOf(scope)

  if (groups.some((g) => g.when !== "")) return groups.flatMap((g) => g.primitives)

  return byOperator(scope.cues, scope.leaps, scope.taste)
}

export function primitiveOf(skill: Mapped, section: Section, id: string): Primitive | undefined {
  if (section === "cue") {
    const item = skill.cues.find((c) => c.id === id)

    return item && { section, item }
  }
  if (section === "leap") {
    const item = skill.leaps.find((l) => l.id === id)

    return item && { section, item }
  }

  const item = skill.taste.find((t) => t.id === id)

  return item && { section, item }
}

/** A primitive in one line: a cue's signal, a leap's move, a taste axis's sacrifice. */
export const headlineOf = (p: Primitive): string =>
  p.section === "cue" ? p.item.signal : p.section === "leap" ? p.item.leap : `${p.item.winner} > ${p.item.loser}`

export const kindOf = (p: Primitive): "attend" | "mute" | "leap" | "taste" => (p.section === "cue" ? p.item.kind : p.section)

/** What the line of a file grounds, where a framing or a primitive is anchored at it. */
function groundedAt(skill: Mapped, file: string, line: number): Grounded | undefined {
  const at = (item: { source?: { file: string; line?: number } }) => item.source?.file === file && item.source.line === line
  const cue = skill.cues.find(at)

  if (cue) return { kind: "primitive", section: "cue", id: cue.id }

  const leap = skill.leaps.find(at)

  if (leap) return { kind: "primitive", section: "leap", id: leap.id }

  const taste = skill.taste.find(at)

  if (taste) return { kind: "primitive", section: "taste", id: taste.id }

  const framing = skill.framings.find(at)

  if (framing) return { kind: "framing", id: framing.id }

  const situation = (skill.situations ?? []).find(at)

  return situation && { kind: "framing", id: framingKey(skill, situation.framing) }
}

export const groundedPath = (slug: string, grounded: Grounded): string =>
  grounded.kind === "framing" ? paths.framing(slug, grounded.id) : paths.primitive(slug, grounded.section, grounded.id)

/** Every flagged framing and primitive of a skill, as the lens each is opened at. */
export function flaggedOf(skill: Mapped): { section: "framing" | Section; id: string; headline: string; at: string }[] {
  const primitive = (p: Primitive) => ({ section: p.section, id: p.item.id, headline: headlineOf(p), at: paths.primitive(skill.slug, p.section, p.item.id) })

  return [
    ...skill.framings.filter((f) => f.flagged).map((f) => ({ section: "framing" as const, id: f.id, headline: f.name, at: paths.framing(skill.slug, f.id) })),
    ...skill.cues.filter((c) => c.flagged).map((item) => primitive({ section: "cue", item })),
    ...skill.leaps.filter((l) => l.flagged).map((item) => primitive({ section: "leap", item })),
    ...skill.taste.filter((t) => t.flagged).map((item) => primitive({ section: "taste", item })),
  ]
}

/**
 * The lenses a zoom-out passes, from the folder down to the lens itself. A primitive stands under its framing, and a
 * source line under what it grounds; both are read from the skill, and stand under the skill alone where it is not known.
 */
export function trailOf(zoom: Zoom, skill?: Mapped & { files: readonly Pick<PromptDoc, "file">[] }): Zoom[] {
  const root: Zoom = { kind: "folder", level: 1 }

  if (zoom.kind === "folder") return [root]

  const top: Zoom = { kind: "skill", level: 2, slug: zoom.slug }

  if (zoom.kind === "skill") return [root, top]
  if (zoom.kind === "framing" || zoom.kind === "rethink") return [root, top, zoom]

  const under = (section: Section, id: string): Zoom[] => {
    const found = skill && primitiveOf(skill, section, id)
    const primitive: Zoom = { kind: "primitive", level: 4, slug: zoom.slug, section, id }

    return found ? [{ kind: "framing", level: 3, slug: zoom.slug, framing: framingKey(skill, found.item.framing) }, primitive] : [primitive]
  }

  if (zoom.kind === "primitive") return [root, top, ...under(zoom.section, zoom.id)]

  const file = skill && docOf(skill.files, zoom.doc)?.file
  const grounded = skill && file && zoom.line !== undefined ? groundedAt(skill, file, zoom.line) : undefined

  if (!grounded) return [root, top, zoom]
  if (grounded.kind === "framing") return [root, top, { kind: "framing", level: 3, slug: zoom.slug, framing: grounded.id }, zoom]

  return [root, top, ...under(grounded.section, grounded.id), zoom]
}

/** Picks the closest reachable magnification level (1..5) to `wanted`, breaking ties in the drag direction from `current`. */
export function snapLevel<T>(wanted: Level, current: Level, targets: readonly (T | undefined)[]): Level {
  if (targets[wanted - 1]) return wanted

  let best: Level = current
  let bestDist = 99

  for (let i = 0; i < targets.length; i += 1) {
    if (!targets[i]) continue

    const candidate = (i + 1) as Level
    const dist = Math.abs(candidate - wanted)
    const sameDirection = wanted >= current ? candidate >= current : candidate <= current

    if (dist < bestDist || (dist === bestDist && sameDirection)) {
      best = candidate
      bestDist = dist
    }
  }

  return best
}

/** How many primitives one framing's lens holds. */
export function countIn(skill: Mapped, id: string): number {
  const scope = scopeOf(skill, id)

  return scope ? sequenceOf(scope).length : 0
}
