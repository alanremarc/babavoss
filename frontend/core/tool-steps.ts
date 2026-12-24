// The ways through a tool's pages: the steps down to the lens in view, one step per level, and its neighbours

import type { SkillDetailView } from "../../sdk/contracts/index.ts"
import {
  framingKey,
  headlineOf,
  kindOf,
  parseZoom,
  pathOf,
  paths,
  primitiveOf,
  scopeOf,
  sequenceOf,
  trailOf,
  UNSCOPED,
  type Level,
  type Primitive,
  type Zoom,
} from "./zoom.ts"

export interface Step {
  readonly level: Level
  readonly route: string
  readonly label: string
}

const ROOT_STEP: Step = { level: 1, route: "/", label: "Folder" }
const NOWHERE: ReadonlySet<string> = new Set()
const KIND_TITLE = { attend: "Attend cue", mute: "Mute cue", leap: "Leap", taste: "Taste axis" } as const

/** The steps from the folder down to the lens in view. */
export function stepsOf(zoom: Zoom, tool: SkillDetailView | undefined): readonly Step[] {
  return trailOf(zoom, tool).map((z): Step => {
    if (z.kind === "folder") {
      return ROOT_STEP
    }
    if (z.kind === "tool") {
      return { level: 2, route: pathOf(z), label: tool?.title ?? z.slug }
    }
    if (z.kind === "framing") {
      const f = tool?.framings.find((x) => x.id === z.framing)

      return { level: 3, route: pathOf(z), label: f?.name ?? (z.framing === UNSCOPED ? "Unscoped" : z.framing) }
    }
    if (z.kind === "rethink") {
      return { level: 3, route: pathOf(z), label: "Rethink" }
    }
    if (z.kind === "primitive") {
      const p = tool && primitiveOf(tool, z.section, z.id)

      return { level: 4, route: pathOf(z), label: p ? KIND_TITLE[kindOf(p)] : z.id }
    }

    return { level: 5, route: pathOf(z), label: z.line ? `${z.doc}:${z.line}` : z.doc }
  })
}

/** One step per level, first to last: those that were taken, and below them the first of what the tool holds. */
export function targetsOf(steps: readonly Step[], tool: SkillDetailView | undefined): readonly (Step | undefined)[] {
  const slots: (Step | undefined)[] = [undefined, undefined, undefined, undefined, undefined]

  for (const s of steps) {
    slots[s.level - 1] = s
  }
  if (tool) {
    if (!slots[2] && tool.framings[0]) {
      const f = tool.framings[0]
      slots[2] = { level: 3, route: paths.framing(tool.slug, f.id), label: f.name }
    }
    if (!slots[3] && tool.framings[0]) {
      const sc = scopeOf(tool, tool.framings[0].id)
      const firstP = sc && sequenceOf(sc)[0]

      if (firstP) {
        slots[3] = { level: 4, route: paths.primitive(tool.slug, firstP.section, firstP.item.id), label: headlineOf(firstP) }
      }
    }
    if (!slots[4] && tool.files[0]) {
      slots[4] = { level: 5, route: paths.source(tool.slug, tool.files[0].file), label: tool.files[0].file }
    }
  }

  return slots
}

/** The routes the person zoomed out of, so the rows that lead back there are marked. */
export function cameFromOf(previous: string | undefined, zoom: Zoom, tool: SkillDetailView | undefined): ReadonlySet<string> {
  if (!previous) {
    return NOWHERE
  }
  const prevZoom = parseZoom(previous)

  if (!prevZoom || prevZoom.level <= zoom.level) {
    return NOWHERE
  }

  return new Set([previous, ...trailOf(prevZoom, tool).map(pathOf)])
}

export interface PrimitivePlace {
  readonly primitive: Primitive
  readonly position: { readonly n: number; readonly of: number }
  /** The routes of the primitives before and after it under the same framing. */
  readonly previous: string | undefined
  readonly next: string | undefined
}

/** The primitive in view among those of its framing. */
export function primitivePlaceOf(zoom: Zoom, tool: SkillDetailView | undefined): PrimitivePlace | null {
  if (zoom.kind !== "primitive" || !tool) {
    return null
  }
  const p = primitiveOf(tool, zoom.section, zoom.id)

  if (!p) {
    return null
  }
  const sc = scopeOf(tool, framingKey(tool, p.item.framing))
  const seq = sc ? sequenceOf(sc) : [p]
  const idx = seq.findIndex((x) => x.section === p.section && x.item.id === p.item.id)
  const prevP = idx > 0 ? seq[idx - 1] : undefined
  const nextP = idx >= 0 && idx < seq.length - 1 ? seq[idx + 1] : undefined

  return {
    primitive: p,
    position: { n: Math.max(1, idx + 1), of: seq.length },
    previous: prevP ? paths.primitive(tool.slug, prevP.section, prevP.item.id) : undefined,
    next: nextP ? paths.primitive(tool.slug, nextP.section, nextP.item.id) : undefined,
  }
}
