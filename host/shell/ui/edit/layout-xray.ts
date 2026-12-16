// Pure DOM layout-X-Ray, route map, handle, and fact introspection helpers for Edit Mode.
// Queries mounted Kit `data-baba-layout` / `data-baba-layout-level` elements directly (zero React Fiber internals).
import type { InspectorRect } from "../../../../ui/kit/inspector.ts"

export type LayoutLevel = "L1" | "L2"

export const LEVEL_STYLE: Record<LayoutLevel, { badge: string; border: string }> = {
  L1: { badge: "bg-primary/15 text-primary", border: "border-primary/70" },
  L2: { badge: "bg-chart-2/15 text-foreground", border: "border-chart-2/70" },
}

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
