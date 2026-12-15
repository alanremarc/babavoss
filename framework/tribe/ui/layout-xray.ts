// Pure DOM layout-X-Ray, route map, handle, fact and action-mark introspection helpers for Edit Mode.
// Queries mounted Kit `data-baba-layout` / `data-baba-layout-level` elements and `act` marks directly (zero React Fiber internals).
import { admit, type View } from "../../core/surface/view.ts"
import { ACT_MARK } from "../../kit/act.ts"
import type { InspectorRect } from "../../kit/inspector.ts"
import { readMark, type Acted } from "../../ui/act.ts"

export type LayoutLevel = "L1" | "L2"

export type LayoutNode = {
  id: string
  name: string
  level: LayoutLevel
  rect?: InspectorRect
}

export type RouteEntry = {
  path: string
  kind: "live" | "pattern"
}

export type OfferedHandle = {
  name: string
  description: string
  open: string[]
}

/** Queries real mounted Kit L1/L2 layout elements (`[data-baba-layout]`) and their rects from a document. */
export function scanLayoutNodes(doc: Document | null | undefined): LayoutNode[] {
  if (!doc || typeof doc.querySelectorAll !== "function") return []

  const elements = doc.querySelectorAll<HTMLElement>("[data-baba-layout]")
  const nodes: LayoutNode[] = []

  elements.forEach((el, idx) => {
    const name = el.getAttribute("data-baba-layout")?.trim()

    if (!name) return

    const rawLevel = el.getAttribute("data-baba-layout-level")
    const level: LayoutLevel = rawLevel === "L1" ? "L1" : "L2"
    let rect: InspectorRect | undefined

    if (typeof el.getBoundingClientRect === "function") {
      const r = el.getBoundingClientRect()

      if (r.width > 0 && r.height > 0) {
        rect = {
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
        }
      }
    }

    nodes.push({ id: `${name}:${idx}`, name, level, ...(rect && { rect }) })
  })

  return nodes
}

/** Derives a concise formula string from mounted L1/L2 layout nodes (e.g. `Frame.Split → Sidebar.Tree + Content.Prose`). */
export function deriveLayoutFormula(nodes: readonly LayoutNode[]): string {
  const frames: string[] = []
  const slots: string[] = []

  for (const node of nodes) {
    if (node.level === "L1") {
      if (!frames.includes(node.name)) frames.push(node.name)
    } else if (!slots.includes(node.name)) {
      slots.push(node.name)
    }
  }

  if (frames.length && slots.length) return `${frames.join(", ")} → ${slots.join(" + ")}`
  if (frames.length) return frames.join(", ")
  if (slots.length) return slots.join(" + ")

  return "Custom layout"
}

/** Picks the smallest target whose rect contains `(x, y)` for click-to-highlight in Edit Mode. */
export function pickTargetAtPoint<T extends { name: string; rect?: InspectorRect }>(
  targets: readonly T[],
  x: number,
  y: number
): (T & { rect: InspectorRect }) | undefined {
  let best: (T & { rect: InspectorRect }) | undefined
  let bestArea = Infinity

  for (const target of targets) {
    const r = target.rect

    if (!r) continue
    if (x < r.x || x > r.x + r.width || y < r.y || y > r.y + r.height) continue

    const area = r.width * r.height

    if (area <= bestArea) {
      bestArea = area
      best = target as T & { rect: InspectorRect }
    }
  }

  return best
}

const normalizeRoute = (raw: string): string => {
  const trimmed = raw.trim()

  if (!trimmed || trimmed === "/") return "/"
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`

  return withSlash.replace(/\/+$/, "") || "/"
}

const isPatternRoute = (path: string): boolean => path.includes(":") || path.includes("*")

function collectAtPaths(value: unknown, out: Set<string>): void {
  if (!value || typeof value !== "object") return
  if (Array.isArray(value)) {
    for (const item of value) collectAtPaths(item, out)

    return
  }

  const obj = value as Record<string, unknown>

  if (obj.kind === "handle") return
  if (typeof obj.at === "string" && obj.at.startsWith("/")) out.add(normalizeRoute(obj.at))
  for (const child of Object.values(obj)) collectAtPaths(child, out)
}

/**
 * Builds the surface's live route map from declared route patterns (from `SupervisedStatus.routes`) and every concrete
 * `at` path present in the surface's root `/` view.
 */
export function extractRouteMap(rootView: unknown, declaredRoutes?: readonly string[]): RouteEntry[] {
  const live = new Set<string>(["/"])
  const patterns = new Set<string>()

  for (const raw of declaredRoutes ?? []) {
    if (typeof raw !== "string" || !raw.trim()) continue
    const path = normalizeRoute(raw)

    if (isPatternRoute(path)) patterns.add(path)
    else live.add(path)
  }

  collectAtPaths(rootView, live)

  return [
    ...[...live].map((path): RouteEntry => ({ path, kind: "live" })),
    ...[...patterns].map((path): RouteEntry => ({ path, kind: "pattern" })),
  ]
}

/** Recursively extracts all offered action handles from a surface JSON view. */
export function extractHandles(value: unknown, out: OfferedHandle[] = []): OfferedHandle[] {
  if (!value || typeof value !== "object") return out
  if (Array.isArray(value)) {
    for (const item of value) extractHandles(item, out)

    return out
  }

  const obj = value as Record<string, unknown>

  if (obj.kind === "handle" && typeof obj.name === "string") {
    const open = obj.open && typeof obj.open === "object" ? Object.keys(obj.open as Record<string, unknown>) : []

    out.push({ name: obj.name, description: typeof obj.description === "string" ? obj.description : "", open })

    return out
  }
  for (const child of Object.values(obj)) extractHandles(child, out)

  return out
}

/** Returns a surface JSON view stripped of handle descriptors so only live facts remain. */
export function stripHandles(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripHandles)
  if (!value || typeof value !== "object") return value

  const obj = value as Record<string, unknown>

  if (obj.kind === "handle") return undefined

  return Object.fromEntries(
    Object.entries(obj).flatMap(([k, v]) => {
      const next = stripHandles(v)

      return next === undefined ? [] : [[k, next]]
    })
  )
}

/**
 * A control a page tied to an action with `act`: the action its mark names (null where the mark names none), the part of
 * its box the person can see, and whether any of it shows now. A box shows where the page's window and every scrolling
 * box around it let it: a row scrolled out of its list is out of view, though it lies inside the window. Only a control
 * in view is checked: a page may carry a thousand rows.
 */
export type MarkedControl = { id: string; mark: string; acted: Acted | null; rect?: InspectorRect; inView: boolean }

type Box = { left: number; top: number; right: number; bottom: number }

const boxOf = (r: { x: number; y: number; width: number; height: number }): Box => ({ left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height })
const within = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) })

/** Queries every mounted `act` mark (`[data-baba-act]`) and the part of its box in view, in document order. */
export function scanActMarks(doc: Document | null | undefined): MarkedControl[] {
  if (!doc || typeof doc.querySelectorAll !== "function") return []

  const page = doc.defaultView
  const screen: Box = { left: 0, top: 0, right: page?.innerWidth ?? Infinity, bottom: page?.innerHeight ?? Infinity }
  const clips = new Map<Element, Box | null>()
  const clipOf = (el: Element) => {
    if (!clips.has(el)) {
      const style = typeof page?.getComputedStyle === "function" ? page.getComputedStyle(el) : undefined
      const clipping = !!style && (style.overflowX !== "visible" || style.overflowY !== "visible")

      clips.set(el, clipping ? boxOf(el.getBoundingClientRect()) : null)
    }

    return clips.get(el) ?? null
  }

  return [...doc.querySelectorAll<HTMLElement>(`[${ACT_MARK}]`)].map((el, idx) => {
    const mark = el.getAttribute(ACT_MARK) ?? ""
    const r = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : undefined
    const whole = r && r.width > 0 && r.height > 0 ? boxOf(r) : undefined
    let seen = whole && within(whole, screen)

    for (let up = el.parentElement; seen && up && up !== doc.documentElement; up = up.parentElement) {
      const clip = clipOf(up)

      if (clip) seen = within(seen, clip)
    }

    const inView = !!seen && seen.right > seen.left && seen.bottom > seen.top
    const shown = inView ? seen : whole
    const rect = shown && {
      x: Math.round(shown.left),
      y: Math.round(shown.top),
      width: Math.round(shown.right - shown.left),
      height: Math.round(shown.bottom - shown.top),
    }

    return { id: `${mark}:${idx}`, mark, acted: readMark(mark), ...(rect && { rect }), inView }
  })
}

/**
 * Why a mark's action would be refused at its route, as the surface would refuse the click (its own `admit`): a misspelt
 * handle, a stale route, a bound subject left out, an argument of the wrong type; undefined where the route offers it.
 * `view` is the view at the mark's route, null where the route answers none, undefined while it is still being read.
 */
export function markFlag(control: Pick<MarkedControl, "mark" | "acted">, view: View | null | undefined): string | undefined {
  if (!control.acted) return `${control.mark} is not a mark act writes`
  if (view === undefined) return undefined
  if (view === null) return `no view at ${control.acted.route}`

  const admitted = admit(view, control.acted.route, control.acted.handle, control.acted.args)

  return typeof admitted === "string" ? admitted : undefined
}
