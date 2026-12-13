// Pure spatial geometry & diagram-quality engine for Canvas v2 boards: grid snapping, frame-aware AABB overlap
// validation, nearest free-slot suggestion, crowding / frame-straddle / edge-crossing diagnostics, cognitive-load
// hints, auto-resolve, SketchUp drafting inference, and curved/orthogonal connector geometry. Browser-safe.
import { estimateViewSize, type ViewNode, type WidgetChrome } from "./tree.ts"

export const DEFAULT_GRID = 20
export const MIN_GRID = 8
export const MAX_GRID = 80
export const MIN_WIDTH = 100
export const MIN_HEIGHT = 40

export const SALIENCE_LEVELS = ["background", "normal", "foreground"] as const
export type SalienceLevel = (typeof SALIENCE_LEVELS)[number]

export const ELEMENT_TONES = ["neutral", "accent", "success", "warning", "danger"] as const
export type ElementTone = (typeof ELEMENT_TONES)[number]

export const EDGE_STYLES = ["solid", "dashed", "branch"] as const
export type EdgeStyle = (typeof EDGE_STYLES)[number]

export const EDGE_ROUTES = ["curve", "ortho"] as const
export type EdgeRoute = (typeof EDGE_ROUTES)[number]

export const PLACE_RELATIONS = ["right", "left", "below", "above", "inside"] as const
export type PlaceRelation = (typeof PLACE_RELATIONS)[number]

export const PLACE_ALIGNS = ["start", "center", "end"] as const
export type PlaceAlign = (typeof PLACE_ALIGNS)[number]

export type Rect = {
  x: number
  y: number
  w: number
  h: number
}

export type SpatialWidget = Rect & {
  id: string
  chrome: WidgetChrome
  title: string
  tag?: string
  salience?: SalienceLevel
  link?: string
  tone: ElementTone
  z: number
  state?: Record<string, unknown>
  view?: ViewNode
}

export type SpatialEdge = {
  id: string
  from: string
  to: string
  label?: string
  style?: EdgeStyle
  route?: EdgeRoute
  tone?: ElementTone
}

export type SpatialBoard = {
  version: 2
  title: string
  grid: number
  state?: Record<string, unknown>
  widgets: SpatialWidget[]
  edges: SpatialEdge[]
}

export type OverlapIssue = {
  a: string
  b: string
  overlapX: number
  overlapY: number
  area: number
  suggested: { x: number; y: number }
}

export type CrowdIssue = {
  a: string
  b: string
  gap: number
}

export type StraddleIssue = {
  element: string
  frame: string
}

export type CrossingIssue = {
  edgeA: string
  edgeB: string
}

export type LayoutBounds = {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
}

export type LayoutReport = {
  grid: number
  count: number
  overlapCount: number
  overlaps: OverlapIssue[]
  crowded: CrowdIssue[]
  straddling: StraddleIssue[]
  crossings: CrossingIssue[]
  hints: string[]
  bounds: LayoutBounds | null
}

/** Clamps grid size into a clean step range. */
export function clampGrid(grid: number): number {
  if (!Number.isFinite(grid)) return DEFAULT_GRID

  return Math.max(MIN_GRID, Math.min(MAX_GRID, Math.round(grid)))
}

/** Snaps a single coordinate to the nearest multiple of `grid`. */
export function snapValue(value: number, grid: number): number {
  const step = clampGrid(grid)

  return Math.round(value / step) * step
}

/** Minimum legible dimensions per widget chrome & primary view type. */
export function minSizeFor(chrome?: WidgetChrome, viewType?: string): { w: number; h: number } {
  if (chrome === "frame") return { w: 180, h: 120 }
  if (viewType === "Pill") return { w: 100, h: 40 }
  if (viewType === "Heading" || chrome === "bare") return { w: 120, h: 40 }
  if (viewType === "Topic") return { w: 140, h: 60 }
  if (viewType === "Contrast") return { w: 260, h: 100 }
  if (viewType === "Sequence") return { w: 260, h: 140 }
  if (viewType === "Diff" || viewType === "Table" || viewType === "Html" || viewType === "Image") return { w: 220, h: 120 }

  return { w: 120, h: 60 }
}

/** Snaps a rectangle's position and size to `grid`, enforcing minimum legible dimensions. */
export function snapRect(rect: Rect, grid: number, enabled = true, chrome?: WidgetChrome, viewType?: string): { rect: Rect; snapped: boolean } {
  const min = minSizeFor(chrome, viewType)
  const rawW = Math.max(min.w, Math.round(rect.w))
  const rawH = Math.max(min.h, Math.round(rect.h))
  const rawX = Math.round(rect.x)
  const rawY = Math.round(rect.y)

  if (!enabled) {
    return { rect: { x: rawX, y: rawY, w: rawW, h: rawH }, snapped: false }
  }

  const x = snapValue(rawX, grid)
  const y = snapValue(rawY, grid)
  const w = Math.max(min.w, snapValue(rawW, grid))
  const h = Math.max(min.h, snapValue(rawH, grid))

  return {
    rect: { x, y, w, h },
    snapped: x !== rawX || y !== rawY || w !== rawW || h !== rawH,
  }
}

/** Computes exact AABB intersection between two rectangles, or null when disjoint (touching edges do not overlap). */
export function intersection(a: Rect, b: Rect): { overlapX: number; overlapY: number; area: number } | null {
  const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)

  if (overlapX <= 0 || overlapY <= 0) return null

  return { overlapX, overlapY, area: overlapX * overlapY }
}

/** Edge-to-edge Chebyshev/Euclidean gap between two disjoint rectangles (0 when touching or overlapping). */
export function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)))
  const dy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)))

  return Math.round(Math.hypot(dx, dy))
}

/** True when `inner` sits completely inside `outer`. */
export function containsRect(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
}

/** Frames act as grouping containers for content widgets, so overlap checks compare frames with frames and content with content. */
export function shouldCheckOverlap(a: SpatialWidget, b: SpatialWidget): boolean {
  if (a.id === b.id) return false

  return (a.chrome === "frame") === (b.chrome === "frame")
}

const collidesWithAny = (candidate: Rect, chrome: WidgetChrome, peers: readonly SpatialWidget[], gap: number): boolean => {
  for (const peer of peers) {
    if ((peer.chrome === "frame") !== (chrome === "frame")) continue

    const padded: Rect = {
      x: peer.x - gap,
      y: peer.y - gap,
      w: peer.w + gap * 2,
      h: peer.h + gap * 2,
    }

    if (intersection(candidate, padded)) return true
  }

  return false
}

/** Finds the closest non-overlapping grid-snapped position around `target`, leaving at least `gap` breathing room. */
export function findNearestFreeSlot(target: Rect, chrome: WidgetChrome, peers: readonly SpatialWidget[], grid: number, gap = grid): { x: number; y: number } {
  const step = clampGrid(grid)
  const originX = snapValue(target.x, step)
  const originY = snapValue(target.y, step)

  if (!collidesWithAny({ ...target, x: originX, y: originY }, chrome, peers, gap)) {
    return { x: originX, y: originY }
  }

  for (let ring = 1; ring <= 48; ring++) {
    const candidates: { x: number; y: number; dist: number }[] = []

    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue
        const x = originX + dx * step
        const y = originY + dy * step

        // Prefer rightward and downward expansion slightly so layouts read naturally left-to-right, top-to-bottom.
        const bias = (dx < 0 ? 0.25 : 0) + (dy < 0 ? 0.25 : 0)
        const dist = Math.hypot(dx, dy) + bias

        candidates.push({ x, y, dist })
      }
    }

    candidates.sort((a, b) => a.dist - b.dist)

    for (const c of candidates) {
      if (!collidesWithAny({ ...target, x: c.x, y: c.y }, chrome, peers, gap)) {
        return { x: c.x, y: c.y }
      }
    }
  }

  return { x: originX + target.w + step, y: originY }
}

/** Evaluates all overlaps for a specific widget against the rest of the board. */
export function overlapsFor(widget: SpatialWidget, all: SpatialWidget[], grid: number): { hits: OverlapIssue[]; suggested?: { x: number; y: number } } {
  const peers = all.filter((el) => el.id !== widget.id)
  const hits: OverlapIssue[] = []
  let suggested: { x: number; y: number } | undefined

  for (const other of peers) {
    if (!shouldCheckOverlap(widget, other)) continue
    const hit = intersection(widget, other)

    if (!hit) continue
    if (!suggested) suggested = findNearestFreeSlot(widget, widget.chrome, peers, grid)
    hits.push({
      a: other.id,
      b: widget.id,
      overlapX: hit.overlapX,
      overlapY: hit.overlapY,
      area: hit.area,
      suggested,
    })
  }

  return { hits, ...(suggested ? { suggested } : {}) }
}

type Point = { x: number; y: number }

const ccw = (a: Point, b: Point, c: Point): number => (c.y - a.y) * (b.x - a.x) - (b.y - a.y) * (c.x - a.x)

const segmentsCross = (a1: Point, a2: Point, b1: Point, b2: Point): boolean => {
  const d1 = ccw(a1, a2, b1)
  const d2 = ccw(a1, a2, b2)
  const d3 = ccw(b1, b2, a1)
  const d4 = ccw(b1, b2, a2)

  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** Detects non-adjacent connector pairs whose straight anchor chords cross each other. */
export function detectCrossings(edges: SpatialEdge[], widgets: SpatialWidget[]): CrossingIssue[] {
  const byId = new Map(widgets.map((el) => [el.id, el]))
  const chords: { edge: SpatialEdge; a: Point; b: Point }[] = []

  for (const edge of edges) {
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)

    if (!from || !to) continue
    const geom = connectorGeometry(from, to, edge.route ?? "curve")

    chords.push({ edge, a: geom.start, b: geom.end })
  }

  const crossings: CrossingIssue[] = []

  for (let i = 0; i < chords.length; i++) {
    const first = chords[i]!

    for (let j = i + 1; j < chords.length; j++) {
      const second = chords[j]!

      if (
        first.edge.from === second.edge.from ||
        first.edge.from === second.edge.to ||
        first.edge.to === second.edge.from ||
        first.edge.to === second.edge.to
      ) {
        continue
      }
      if (segmentsCross(first.a, first.b, second.a, second.b)) {
        crossings.push({ edgeA: first.edge.id, edgeB: second.edge.id })
      }
    }
  }

  return crossings
}

/** Finds content widgets that straddle a frame boundary (neither fully inside nor cleanly outside). */
export function detectStraddling(widgets: SpatialWidget[]): StraddleIssue[] {
  const frames = widgets.filter((el) => el.chrome === "frame")
  const content = widgets.filter((el) => el.chrome !== "frame")
  const issues: StraddleIssue[] = []

  for (const frame of frames) {
    for (const el of content) {
      if (intersection(frame, el) && !containsRect(frame, el)) {
        issues.push({ element: el.id, frame: frame.id })
      }
    }
  }

  return issues
}

/** Computes bounding box, overlaps, whitespace crowding, frame straddling, edge crossings, and readability hints. */
export function analyzeLayout(widgets: SpatialWidget[], grid: number, edges: SpatialEdge[] = []): LayoutReport {
  const step = clampGrid(grid)
  const overlaps: OverlapIssue[] = []
  const crowded: CrowdIssue[] = []
  const minGap = Math.max(12, Math.min(20, step))

  for (let i = 0; i < widgets.length; i++) {
    const a = widgets[i]!

    for (let j = i + 1; j < widgets.length; j++) {
      const b = widgets[j]!

      if (!shouldCheckOverlap(a, b)) continue
      const hit = intersection(a, b)

      if (hit) {
        const peers = widgets.filter((el) => el.id !== b.id)

        overlaps.push({
          a: a.id,
          b: b.id,
          overlapX: hit.overlapX,
          overlapY: hit.overlapY,
          area: hit.area,
          suggested: findNearestFreeSlot(b, b.chrome, peers, step),
        })
        continue
      }

      if (a.chrome !== "frame" && b.chrome !== "frame") {
        const gap = rectGap(a, b)

        if (gap < minGap) crowded.push({ a: a.id, b: b.id, gap })
      }
    }
  }

  const straddling = detectStraddling(widgets)
  const crossings = detectCrossings(edges, widgets)
  const hints: string[] = []
  const contentNodes = widgets.filter((el) => el.chrome !== "frame" && el.view?.type !== "Heading")
  const cognitiveLoad = contentNodes.reduce((sum, el) => sum + (el.view?.type === "Pill" ? 0.5 : 1), 0)

  if (cognitiveLoad > 15) {
    hints.push(`Board has ${contentNodes.length} widgets — consider splitting into focused linked boards (aim for ≤ 12 per question).`)
  }
  if (crossings.length > 0) {
    hints.push(`${crossings.length} connector crossing${crossings.length === 1 ? "" : "s"} (${crossings.map((c) => `${c.edgeA} × ${c.edgeB}`).slice(0, 3).join(", ")}) — reorder targets to untangle flow.`)
  }
  if (straddling.length > 0) {
    hints.push(`${straddling.length} widget${straddling.length === 1 ? "" : "s"} straddle a frame border (${straddling.map((s) => `${s.element} on ${s.frame}`).slice(0, 3).join(", ")}) — resize the frame or move cleanly inside/outside.`)
  }

  const foregroundCount = contentNodes.filter((el) => el.salience === "foreground").length

  if (contentNodes.length >= 4 && foregroundCount > Math.ceil(contentNodes.length * 0.5)) {
    hints.push(
      `${foregroundCount} of ${contentNodes.length} widgets are marked foreground — when everything stands out, nothing is salient (reserve foreground for the 1–3 pivotal shifts).`,
    )
  }

  const unlabeledArrows = edges.filter((e) => e.style !== "branch" && !e.label?.trim())

  if (unlabeledArrows.length > 0) {
    hints.push(`${unlabeledArrows.length} arrow${unlabeledArrows.length === 1 ? "" : "s"} lack verb labels — label relationships (e.g. "reads state", "HTTP/JSON") or use style="branch" for mind-map twigs.`)
  }

  let bounds: LayoutBounds | null = null

  if (widgets.length > 0) {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity

    for (const el of widgets) {
      if (el.x < minX) minX = el.x
      if (el.y < minY) minY = el.y
      if (el.x + el.w > maxX) maxX = el.x + el.w
      if (el.y + el.h > maxY) maxY = el.y + el.h
    }

    bounds = { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
  }

  return {
    grid: step,
    count: widgets.length,
    overlapCount: overlaps.length,
    overlaps,
    crowded,
    straddling,
    crossings,
    hints,
    bounds,
  }
}

/** Resolves all current overlaps deterministically by nudging later widgets onto nearest snapped free slots. */
export function resolveAllOverlaps(widgets: SpatialWidget[], grid: number): {
  widgets: SpatialWidget[]
  moved: { id: string; from: { x: number; y: number }; to: { x: number; y: number } }[]
} {
  const step = clampGrid(grid)
  const placed: SpatialWidget[] = []
  const moved: { id: string; from: { x: number; y: number }; to: { x: number; y: number } }[] = []

  for (const el of widgets) {
    const hasCollision = placed.some((other) => shouldCheckOverlap(el, other) && intersection(el, other) !== null)

    if (!hasCollision) {
      placed.push(el)
      continue
    }

    const free = findNearestFreeSlot(el, el.chrome, placed, step)

    moved.push({ id: el.id, from: { x: el.x, y: el.y }, to: free })
    placed.push({ ...el, x: free.x, y: free.y })
  }

  return { widgets: placed, moved }
}

/** Computes smooth curved (`curve`) or 90-degree orthogonal (`ortho`) SVG connector paths & label midpoints. */
export function connectorGeometry(
  from: Rect,
  to: Rect,
  route: EdgeRoute = "curve",
): { path: string; midX: number; midY: number; start: Point; end: Point } {
  const fx = from.x + from.w / 2
  const fy = from.y + from.h / 2
  const tx = to.x + to.w / 2
  const ty = to.y + to.h / 2
  const dx = tx - fx
  const dy = ty - fy
  const horizontal = Math.abs(dx) >= Math.abs(dy)

  let sx: number
  let sy: number
  let ex: number
  let ey: number

  if (horizontal) {
    const dir = dx >= 0 ? 1 : -1

    sx = dir > 0 ? from.x + from.w : from.x
    sy = fy
    ex = dir > 0 ? to.x : to.x + to.w
    ey = ty
  } else {
    const dir = dy >= 0 ? 1 : -1

    sx = fx
    sy = dir > 0 ? from.y + from.h : from.y
    ex = tx
    ey = dir > 0 ? to.y : to.y + to.h
  }

  if (route === "ortho") {
    const midX = Math.round((sx + ex) / 2)
    const midY = Math.round((sy + ey) / 2)
    const path = horizontal
      ? `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ey} L ${ex} ${ey}`
      : `M ${sx} ${sy} L ${sx} ${midY} L ${ex} ${midY} L ${ex} ${ey}`

    return { path, midX, midY, start: { x: sx, y: sy }, end: { x: ex, y: ey } }
  }

  let c1x: number
  let c1y: number
  let c2x: number
  let c2y: number

  if (horizontal) {
    const dir = dx >= 0 ? 1 : -1
    const bend = Math.max(36, Math.min(140, Math.abs(ex - sx) * 0.48))

    c1x = sx + dir * bend
    c1y = sy
    c2x = ex - dir * bend
    c2y = ey
  } else {
    const dir = dy >= 0 ? 1 : -1
    const bend = Math.max(36, Math.min(140, Math.abs(ey - sy) * 0.48))

    c1x = sx
    c1y = sy + dir * bend
    c2x = ex
    c2y = ey - dir * bend
  }

  return {
    path: `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`,
    midX: (sx + ex) / 2,
    midY: (sy + ey) / 2,
    start: { x: sx, y: sy },
    end: { x: ex, y: ey },
  }
}

/** Formats concise human- and agent-readable spatial feedback after placing or moving an element. */
export function formatPlacementFeedback(
  verb: "Placed" | "Moved",
  element: SpatialWidget,
  requested: Rect,
  snapped: boolean,
  hits: OverlapIssue[],
  suggested?: { x: number; y: number },
  straddledFrames: string[] = [],
): string {
  const pos = `(${element.x}, ${element.y}, ${element.w}×${element.h})`
  const snapNote = snapped ? ` [snapped from (${Math.round(requested.x)}, ${Math.round(requested.y)}, ${Math.round(requested.w)}×${Math.round(requested.h)})]` : ""
  const notes: string[] = []

  if (hits.length > 0) {
    const list = hits.map((h) => `"${h.a}" (${h.overlapX}×${h.overlapY}px)`).join(", ")
    const hint = suggested ? ` Suggested free slot: x=${suggested.x} y=${suggested.y}.` : ""

    notes.push(`Overlap warning: collides with ${list}.${hint}`)
  }
  if (straddledFrames.length > 0) {
    notes.push(`Frame border warning: straddles ${straddledFrames.map((f) => `"${f}"`).join(", ")} — expand the frame or move cleanly inside/outside.`)
  }
  if (notes.length === 0) {
    return `${verb} "${element.id}" at ${pos}${snapNote} — clear, no overlaps.`
  }

  return `${verb} "${element.id}" at ${pos}${snapNote}. ${notes.join(" ")}`
}

/** Advances a nested canvas breadcrumb trail when drilling from `from` to `to`, collapsing loops cleanly. */
export function pushTrail(trail: readonly string[], from: string, to: string): string[] {
  if (!from || !to || from === to) return [...trail]
  const loopIdx = trail.indexOf(to)

  if (loopIdx !== -1) return trail.slice(0, loopIdx)

  return trail[trail.length - 1] === from ? [...trail] : [...trail, from]
}

/** Resolves an ancestor breadcrumb chain for `target` from the board link graph (cycle-safe, shortest path). */
export function resolveAncestorTrail(target: string, linksByBoard: ReadonlyMap<string, readonly string[]>): string[] {
  const parents = new Map<string, string[]>()

  for (const [parent, targets] of linksByBoard) {
    for (const child of targets) {
      if (child === parent) continue
      const list = parents.get(child)

      if (list) list.push(parent)
      else parents.set(child, [parent])
    }
  }

  const visited = new Set<string>([target])
  const chain: string[] = []
  let cursor = target

  while (true) {
    const incoming = parents.get(cursor)

    if (!incoming || incoming.length === 0) break
    const next = incoming.find((p) => !visited.has(p))

    if (!next) break
    visited.add(next)
    chain.unshift(next)
    cursor = next
  }

  return chain
}

export type AlignmentGuide =
  | {
      kind: "edge" | "center" | "origin"
      orientation: "v" | "h"
      pos: number
      from: number
      to: number
      locked?: boolean
      acquired?: boolean
      refId?: string
    }
  | {
      kind: "gap"
      orientation: "h" | "v"
      start: number
      end: number
      cross: number
      size: number
    }
  | {
      kind: "size"
      dimension: "w" | "h"
      value: number
      refRect: Rect
      refId?: string
      acquired?: boolean
    }

export type InferenceResult = {
  rect: Rect
  guides: AlignmentGuide[]
  axisLock: "x" | "y" | null
  label?: string
}

const bandOverlap = (aStart: number, aEnd: number, bStart: number, bEnd: number, pad = 48): boolean =>
  aStart <= bEnd + pad && bStart <= aEnd + pad

const crossDistance = (aStart: number, aEnd: number, bStart: number, bEnd: number): number => {
  if (aEnd < bStart) return bStart - aEnd
  if (bEnd < aStart) return aStart - bEnd

  return 0
}

const DEFAULT_NEARBY_DISTANCE = 560

/**
 * SketchUp-inspired 2D drafting inference engine for moving an exhibit:
 * aligns edges, centers/midpoints, origin rails, and equal neighbor spacing (with optional Shift/arrow axis lock).
 * Strongly favors nearby widgets (`maxDistance`) while giving cursor-acquired references (`preferredIds`) full-board reach.
 */
export function inferMove(
  raw: Rect,
  origin: Rect,
  others: readonly SpatialWidget[],
  options: {
    enabled: boolean
    threshold?: number
    axisLock?: "x" | "y" | null
    preferredIds?: readonly string[]
    maxDistance?: number
  },
): InferenceResult {
  const threshold = options.threshold ?? 8
  const axisLock = options.axisLock ?? null
  const maxDistance = options.maxDistance ?? DEFAULT_NEARBY_DISTANCE
  const preferred = new Set(options.preferredIds ?? [])
  let x = Math.round(raw.x)
  let y = Math.round(raw.y)
  const w = Math.round(raw.w)
  const h = Math.round(raw.h)
  const guides: AlignmentGuide[] = []
  const labels: string[] = []

  if (axisLock === "x") {
    y = origin.y
    const midY = y + h / 2

    guides.push({
      kind: "origin",
      orientation: "h",
      pos: midY,
      from: Math.min(origin.x, x) - 80,
      to: Math.max(origin.x + w, x + w) + 80,
      locked: true,
    })
    labels.push("X rail")
  } else if (axisLock === "y") {
    x = origin.x
    const midX = x + w / 2

    guides.push({
      kind: "origin",
      orientation: "v",
      pos: midX,
      from: Math.min(origin.y, y) - 80,
      to: Math.max(origin.y + h, y + h) + 80,
      locked: true,
    })
    labels.push("Y rail")
  }

  if (!options.enabled) {
    return {
      rect: { x, y, w, h },
      guides,
      axisLock,
      ...(labels.length > 0 ? { label: labels.join(" · ") } : {}),
    }
  }

  type SnapCandidate = {
    delta: number
    score: number
    priority: number
    label: string
    build: (finalX: number, finalY: number) => AlignmentGuide[]
  }

  const pickBest = (candidates: SnapCandidate[]): SnapCandidate | null => {
    let best: SnapCandidate | null = null

    for (const cand of candidates) {
      if (Math.abs(cand.delta) > threshold) continue
      if (
        !best ||
        cand.score < best.score - 0.01 ||
        (Math.abs(cand.score - best.score) <= 0.01 && cand.priority > best.priority)
      ) {
        best = cand
      }
    }

    return best
  }

  // ── Horizontal (X) magnet inferences (vertical guide lines & horizontal equal spacing) ──
  let bestX: SnapCandidate | null = null

  if (axisLock !== "y") {
    const xCands: SnapCandidate[] = []

    // Soft origin vertical rail inference (like SketchUp's "On Green Axis").
    const originDx = origin.x - x

    if (Math.abs(originDx) <= Math.min(threshold, 6) && Math.abs(y - origin.y) > 8) {
      xCands.push({
        delta: originDx,
        score: Math.abs(originDx) + 1.5,
        priority: 1,
        label: "Column",
        build: (fx, fy) => [
          {
            kind: "origin",
            orientation: "v",
            pos: fx + w / 2,
            from: Math.min(origin.y, fy),
            to: Math.max(origin.y + h, fy + h),
          },
        ],
      })
    }

    // Peer vertical edges & centers: prioritize nearby widgets and cursor-acquired references.
    for (const p of others) {
      const isAcquired = preferred.has(p.id)
      const dist = crossDistance(y, y + h, p.y, p.y + p.h)

      if (!isAcquired && dist > maxDistance) continue
      const penalty = isAcquired ? 0 : (dist / Math.max(1, maxDistance)) * 3.5
      const pLeft = p.x
      const pRight = p.x + p.w
      const pCx = p.x + p.w / 2
      const checks: { delta: number; pos: number; kind: "edge" | "center"; prio: number; label: string }[] = [
        { delta: pLeft - x, pos: pLeft, kind: "edge", prio: 4, label: "Left" },
        { delta: pRight - (x + w), pos: pRight, kind: "edge", prio: 4, label: "Right" },
        { delta: pRight - x, pos: pRight, kind: "edge", prio: 2, label: "Flush" },
        { delta: pLeft - (x + w), pos: pLeft, kind: "edge", prio: 2, label: "Flush" },
        { delta: Math.round(pCx - (x + w / 2)), pos: pCx, kind: "center", prio: 3, label: "Center" },
      ]

      for (const c of checks) {
        if (Math.abs(c.delta) > threshold) continue
        xCands.push({
          delta: c.delta,
          score: Math.abs(c.delta) + penalty,
          priority: c.prio + (isAcquired ? 1 : 0),
          label: isAcquired ? `Ref ${c.label.toLowerCase()}` : c.label,
          build: (_fx, fy) => [
            {
              kind: c.kind,
              orientation: "v",
              pos: c.pos,
              from: Math.min(fy, p.y),
              to: Math.max(fy + h, p.y + p.h),
              refId: p.id,
              ...(isAcquired ? { acquired: true } : {}),
            },
          ],
        })
      }
    }

    // Horizontal equal-spacing inferences among peers in the same row band.
    const rowPeers = others.filter((p) => p.chrome !== "frame" && bandOverlap(y, y + h, p.y, p.y + p.h)).sort((a, b) => a.x - b.x)

    // 1. Centered evenly between left and right neighbors.
    for (let i = 0; i < rowPeers.length - 1; i++) {
      const left = rowPeers[i]!
      const right = rowPeers[i + 1]!
      const leftEdge = left.x + left.w
      const rightEdge = right.x

      if (rightEdge - leftEdge < w) continue
      const targetX = Math.round((leftEdge + rightEdge - w) / 2)
      const delta = targetX - x

      if (Math.abs(delta) <= threshold) {
        const gapSize = targetX - leftEdge

        xCands.push({
          delta,
          score: Math.abs(delta),
          priority: 5,
          label: `Gap ${gapSize}px`,
          build: (fx, fy) => {
            const cross = Math.round(fy + h / 2)

            return [
              { kind: "gap", orientation: "h", start: leftEdge, end: fx, cross, size: fx - leftEdge },
              { kind: "gap", orientation: "h", start: fx + w, end: rightEdge, cross, size: rightEdge - (fx + w) },
            ]
          },
        })
      }
    }

    // 2. Repeating an existing neighbor-to-neighbor gap on either side.
    for (let i = 0; i < rowPeers.length - 1; i++) {
      const a = rowPeers[i]!
      const b = rowPeers[i + 1]!
      const gap = b.x - (a.x + a.w)

      if (gap <= 4 || gap > 320) continue
      const afterB = b.x + b.w + gap
      const dAfter = afterB - x

      if (Math.abs(dAfter) <= threshold) {
        xCands.push({
          delta: dAfter,
          score: Math.abs(dAfter) + 0.2,
          priority: 4,
          label: `Gap ${gap}px`,
          build: (fx, fy) => {
            const cross = Math.round((Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2)

            return [
              { kind: "gap", orientation: "h", start: a.x + a.w, end: b.x, cross, size: gap },
              { kind: "gap", orientation: "h", start: b.x + b.w, end: fx, cross: Math.round(fy + h / 2), size: gap },
            ]
          },
        })
      }
      const beforeA = a.x - gap - w
      const dBefore = beforeA - x

      if (Math.abs(dBefore) <= threshold) {
        xCands.push({
          delta: dBefore,
          score: Math.abs(dBefore) + 0.2,
          priority: 4,
          label: `Gap ${gap}px`,
          build: (fx, fy) => {
            const cross = Math.round((Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2)

            return [
              { kind: "gap", orientation: "h", start: fx + w, end: a.x, cross: Math.round(fy + h / 2), size: gap },
              { kind: "gap", orientation: "h", start: a.x + a.w, end: b.x, cross, size: gap },
            ]
          },
        })
      }
    }

    bestX = pickBest(xCands)
    if (bestX) x += bestX.delta
  }

  // ── Vertical (Y) magnet inferences (horizontal guide lines & vertical equal spacing) ──
  let bestY: SnapCandidate | null = null

  if (axisLock !== "x") {
    const yCands: SnapCandidate[] = []

    const originDy = origin.y - y

    if (Math.abs(originDy) <= Math.min(threshold, 6) && Math.abs(x - origin.x) > 8) {
      yCands.push({
        delta: originDy,
        score: Math.abs(originDy) + 1.5,
        priority: 1,
        label: "Row",
        build: (fx, fy) => [
          {
            kind: "origin",
            orientation: "h",
            pos: fy + h / 2,
            from: Math.min(origin.x, fx),
            to: Math.max(origin.x + w, fx + w),
          },
        ],
      })
    }

    for (const p of others) {
      const isAcquired = preferred.has(p.id)
      const dist = crossDistance(x, x + w, p.x, p.x + p.w)

      if (!isAcquired && dist > maxDistance) continue
      const penalty = isAcquired ? 0 : (dist / Math.max(1, maxDistance)) * 3.5
      const pTop = p.y
      const pBottom = p.y + p.h
      const pCy = p.y + p.h / 2
      const checks: { delta: number; pos: number; kind: "edge" | "center"; prio: number; label: string }[] = [
        { delta: pTop - y, pos: pTop, kind: "edge", prio: 4, label: "Top" },
        { delta: pBottom - (y + h), pos: pBottom, kind: "edge", prio: 4, label: "Bottom" },
        { delta: pBottom - y, pos: pBottom, kind: "edge", prio: 2, label: "Flush" },
        { delta: pTop - (y + h), pos: pTop, kind: "edge", prio: 2, label: "Flush" },
        { delta: Math.round(pCy - (y + h / 2)), pos: pCy, kind: "center", prio: 3, label: "Middle" },
      ]

      for (const c of checks) {
        if (Math.abs(c.delta) > threshold) continue
        yCands.push({
          delta: c.delta,
          score: Math.abs(c.delta) + penalty,
          priority: c.prio + (isAcquired ? 1 : 0),
          label: isAcquired ? `Ref ${c.label.toLowerCase()}` : c.label,
          build: (fx) => [
            {
              kind: c.kind,
              orientation: "h",
              pos: c.pos,
              from: Math.min(fx, p.x),
              to: Math.max(fx + w, p.x + p.w),
              refId: p.id,
              ...(isAcquired ? { acquired: true } : {}),
            },
          ],
        })
      }
    }

    const colPeers = others.filter((p) => p.chrome !== "frame" && bandOverlap(x, x + w, p.x, p.x + p.w)).sort((a, b) => a.y - b.y)

    for (let i = 0; i < colPeers.length - 1; i++) {
      const top = colPeers[i]!
      const bottom = colPeers[i + 1]!
      const topEdge = top.y + top.h
      const bottomEdge = bottom.y

      if (bottomEdge - topEdge < h) continue
      const targetY = Math.round((topEdge + bottomEdge - h) / 2)
      const delta = targetY - y

      if (Math.abs(delta) <= threshold) {
        const gapSize = targetY - topEdge

        yCands.push({
          delta,
          score: Math.abs(delta),
          priority: 5,
          label: `Gap ${gapSize}px`,
          build: (fx, fy) => {
            const cross = Math.round(fx + w / 2)

            return [
              { kind: "gap", orientation: "v", start: topEdge, end: fy, cross, size: fy - topEdge },
              { kind: "gap", orientation: "v", start: fy + h, end: bottomEdge, cross, size: bottomEdge - (fy + h) },
            ]
          },
        })
      }
    }

    for (let i = 0; i < colPeers.length - 1; i++) {
      const a = colPeers[i]!
      const b = colPeers[i + 1]!
      const gap = b.y - (a.y + a.h)

      if (gap <= 4 || gap > 320) continue
      const belowB = b.y + b.h + gap
      const dBelow = belowB - y

      if (Math.abs(dBelow) <= threshold) {
        yCands.push({
          delta: dBelow,
          score: Math.abs(dBelow) + 0.2,
          priority: 4,
          label: `Gap ${gap}px`,
          build: (fx, fy) => {
            const cross = Math.round((Math.max(a.x, b.x) + Math.min(a.x + a.w, b.x + b.w)) / 2)

            return [
              { kind: "gap", orientation: "v", start: a.y + a.h, end: b.y, cross, size: gap },
              { kind: "gap", orientation: "v", start: b.y + b.h, end: fy, cross: Math.round(fx + w / 2), size: gap },
            ]
          },
        })
      }
      const aboveA = a.y - gap - h
      const dAbove = aboveA - y

      if (Math.abs(dAbove) <= threshold) {
        yCands.push({
          delta: dAbove,
          score: Math.abs(dAbove) + 0.2,
          priority: 4,
          label: `Gap ${gap}px`,
          build: (fx, fy) => {
            const cross = Math.round((Math.max(a.x, b.x) + Math.min(a.x + a.w, b.x + b.w)) / 2)

            return [
              { kind: "gap", orientation: "v", start: fy + h, end: a.y, cross: Math.round(fx + w / 2), size: gap },
              { kind: "gap", orientation: "v", start: a.y + a.h, end: b.y, cross, size: gap },
            ]
          },
        })
      }
    }

    bestY = pickBest(yCands)
    if (bestY) y += bestY.delta
  }

  if (bestX) {
    guides.push(...bestX.build(x, y))
    labels.push(bestX.label)
  }
  if (bestY) {
    guides.push(...bestY.build(x, y))
    labels.push(bestY.label)
  }

  return {
    rect: { x, y, w, h },
    guides,
    axisLock,
    ...(labels.length > 0 ? { label: labels.join(" · ") } : {}),
  }
}

/**
 * SketchUp-inspired 2D resize inference: snaps right/bottom edges to nearby peer edges or matches a neighbor's
 * exact width/height, with optional Shift aspect-ratio lock.
 */
export function inferResize(
  raw: Rect,
  origin: Rect,
  others: readonly SpatialWidget[],
  options: {
    enabled: boolean
    threshold?: number
    lockAspect?: boolean
    chrome: WidgetChrome
    viewType?: string
    preferredIds?: readonly string[]
    maxDistance?: number
  },
): InferenceResult {
  const min = minSizeFor(options.chrome, options.viewType)
  const threshold = options.threshold ?? 8
  const maxDistance = options.maxDistance ?? DEFAULT_NEARBY_DISTANCE
  const preferred = new Set(options.preferredIds ?? [])
  const x = Math.round(raw.x)
  const y = Math.round(raw.y)
  let w = Math.max(min.w, Math.round(raw.w))
  let h = Math.max(min.h, Math.round(raw.h))
  const guides: AlignmentGuide[] = []
  const labels: string[] = []

  if (options.lockAspect && origin.w > 0 && origin.h > 0) {
    const ratio = origin.w / origin.h

    if (Math.abs(w - origin.w) >= Math.abs(h - origin.h)) {
      h = Math.max(min.h, Math.round(w / ratio))
      w = Math.max(min.w, Math.round(h * ratio))
    } else {
      w = Math.max(min.w, Math.round(h * ratio))
      h = Math.max(min.h, Math.round(w / ratio))
    }
    labels.push("Aspect lock")
  }

  if (!options.enabled) {
    return { rect: { x, y, w, h }, guides, axisLock: null, ...(labels.length > 0 ? { label: labels.join(" · ") } : {}) }
  }

  // Right-edge alignment or equal-width match (nearby + cursor-acquired references).
  let bestW: { nextW: number; score: number; guide: AlignmentGuide; label: string } | null = null

  for (const p of others) {
    const isAcquired = preferred.has(p.id)
    const distY = crossDistance(y, y + h, p.y, p.y + p.h)

    if (!isAcquired && distY > maxDistance) continue
    const penalty = isAcquired ? 0 : (distY / Math.max(1, maxDistance)) * 3

    for (const targetEdge of [p.x, p.x + p.w, p.x + p.w / 2]) {
      const nextW = Math.round(targetEdge - x)
      const dist = Math.abs(nextW - w)
      const score = dist + penalty

      if (nextW >= min.w && dist <= threshold && (!bestW || score < bestW.score)) {
        bestW = {
          nextW,
          score,
          label: "Align right",
          guide: {
            kind: targetEdge === p.x + p.w / 2 ? "center" : "edge",
            orientation: "v",
            pos: targetEdge,
            from: Math.min(y, p.y),
            to: Math.max(y + h, p.y + p.h),
            refId: p.id,
            ...(isAcquired ? { acquired: true } : {}),
          },
        }
      }
    }
    const dw = Math.abs(p.w - w)
    const sizeScore = dw + penalty

    if (p.w >= min.w && dw <= threshold && (!bestW || sizeScore < bestW.score)) {
      bestW = {
        nextW: p.w,
        score: sizeScore,
        label: `= ${p.w}w`,
        guide: {
          kind: "size",
          dimension: "w",
          value: p.w,
          refRect: { x: p.x, y: p.y, w: p.w, h: p.h },
          refId: p.id,
          ...(isAcquired ? { acquired: true } : {}),
        },
      }
    }
  }

  if (bestW) {
    w = bestW.nextW
    guides.push(bestW.guide)
    labels.push(bestW.label)
  }

  // Bottom-edge alignment or equal-height match (nearby + cursor-acquired references).
  let bestH: { nextH: number; score: number; guide: AlignmentGuide; label: string } | null = null

  for (const p of others) {
    const isAcquired = preferred.has(p.id)
    const distX = crossDistance(x, x + w, p.x, p.x + p.w)

    if (!isAcquired && distX > maxDistance) continue
    const penalty = isAcquired ? 0 : (distX / Math.max(1, maxDistance)) * 3

    for (const targetEdge of [p.y, p.y + p.h, p.y + p.h / 2]) {
      const nextH = Math.round(targetEdge - y)
      const dist = Math.abs(nextH - h)
      const score = dist + penalty

      if (nextH >= min.h && dist <= threshold && (!bestH || score < bestH.score)) {
        bestH = {
          nextH,
          score,
          label: "Align bottom",
          guide: {
            kind: targetEdge === p.y + p.h / 2 ? "center" : "edge",
            orientation: "h",
            pos: targetEdge,
            from: Math.min(x, p.x),
            to: Math.max(x + w, p.x + p.w),
            refId: p.id,
            ...(isAcquired ? { acquired: true } : {}),
          },
        }
      }
    }
    const dh = Math.abs(p.h - h)
    const sizeScore = dh + penalty

    if (p.h >= min.h && dh <= threshold && (!bestH || sizeScore < bestH.score)) {
      bestH = {
        nextH: p.h,
        score: sizeScore,
        label: `= ${p.h}h`,
        guide: {
          kind: "size",
          dimension: "h",
          value: p.h,
          refRect: { x: p.x, y: p.y, w: p.w, h: p.h },
          refId: p.id,
          ...(isAcquired ? { acquired: true } : {}),
        },
      }
    }
  }

  if (bestH) {
    h = bestH.nextH
    guides.push(bestH.guide)
    labels.push(bestH.label)
  }

  return {
    rect: { x, y, w, h },
    guides,
    axisLock: null,
    ...(labels.length > 0 ? { label: labels.join(" · ") } : {}),
  }
}

const clampRange = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const roundStep = (n: number, step: number): number => Math.round(n / step) * step

export const computeBounds = (widgets: readonly SpatialWidget[]): LayoutBounds | null => {
  if (widgets.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const el of widgets) {
    minX = Math.min(minX, el.x)
    minY = Math.min(minY, el.y)
    maxX = Math.max(maxX, el.x + el.w)
    maxY = Math.max(maxY, el.y + el.h)
  }

  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

/**
 * Estimates well-proportioned CSS pixel dimensions for a widget from its declarative `view`, `chrome`, and `title`.
 * Any positive `explicit.w` or `explicit.h` is preserved while missing (`<= 0`) dimensions are computed to fit content.
 */
export function autoSizeFor(
  view: ViewNode | undefined,
  chrome: WidgetChrome,
  title = "",
  grid = DEFAULT_GRID,
  explicit?: { w?: number; h?: number },
): { w: number; h: number } {
  const min = minSizeFor(chrome, view?.type)
  const step = clampGrid(grid)
  const est = estimateViewSize(view, chrome, title)
  const hasW = explicit?.w !== undefined && explicit.w > 0
  const hasH = explicit?.h !== undefined && explicit.h > 0
  const w = hasW ? Math.round(explicit!.w!) : roundStep(est.w, step)
  const h = hasH ? Math.round(explicit!.h!) : roundStep(est.h, step)

  return {
    w: Math.max(min.w, w),
    h: Math.max(min.h, h),
  }
}

/**
 * Computes a clean, collision-free position relative to an existing `anchor` widget (or the open wall when omitted),
 * aligning start/center/end edges automatically so agents need zero raw pixel math.
 */
export function computeRelativePlacement(
  size: { w: number; h: number },
  chrome: WidgetChrome,
  widgets: readonly SpatialWidget[],
  options: {
    anchor?: SpatialWidget
    relation: PlaceRelation
    align: PlaceAlign
    gap: number
    grid: number
  },
): { rect: Rect; nudged: boolean } {
  const step = clampGrid(options.grid)
  const gap = options.gap > 0 ? Math.round(options.gap) : 40
  const { w, h } = size
  const { anchor, relation, align } = options

  const alignAlong = (anchorStart: number, anchorSpan: number, itemSpan: number): number => {
    if (align === "center") return Math.round(anchorStart + (anchorSpan - itemSpan) / 2)
    if (align === "end") return anchorStart + anchorSpan - itemSpan

    return anchorStart
  }

  let x = 40
  let y = 40

  if (!anchor) {
    const bounds = computeBounds(widgets)

    if (bounds) {
      if (bounds.width <= bounds.height * 1.35) {
        x = bounds.maxX + gap
        y = bounds.minY
      } else {
        x = bounds.minX
        y = bounds.maxY + gap
      }
    }
  } else if (relation === "right") {
    x = anchor.x + anchor.w + gap
    y = alignAlong(anchor.y, anchor.h, h)
  } else if (relation === "left") {
    x = anchor.x - gap - w
    y = alignAlong(anchor.y, anchor.h, h)
  } else if (relation === "below") {
    x = alignAlong(anchor.x, anchor.w, w)
    y = anchor.y + anchor.h + gap
  } else if (relation === "above") {
    x = alignAlong(anchor.x, anchor.w, w)
    y = anchor.y - gap - h
  } else {
    // "inside": place cleanly inside the anchor frame, clearing its header and existing children.
    const pad = Math.max(20, gap)
    const startX = anchor.x + pad
    const startY = anchor.y + pad + 24
    const innerMaxX = anchor.x + anchor.w - pad

    x = startX
    y = startY

    const probe: Rect = { x, y, w, h }
    const peers = widgets.filter((el) => el.id !== anchor.id)

    if (collidesWithAny(probe, chrome, peers, 16)) {
      let placed = false

      for (let rowY = startY; rowY <= anchor.y + anchor.h + h; rowY += step) {
        for (let colX = startX; colX + w <= Math.max(innerMaxX, startX + w); colX += step) {
          if (!collidesWithAny({ x: colX, y: rowY, w, h }, chrome, peers, 16)) {
            x = colX
            y = rowY
            placed = true
            break
          }
        }
        if (placed) break
      }
    }
  }

  const candidate: Rect = { x: Math.round(x), y: Math.round(y), w, h }

  if (relation === "inside" || !collidesWithAny(candidate, chrome, widgets, gap)) {
    return { rect: candidate, nudged: false }
  }

  const dirX = relation === "right" ? 1 : relation === "left" ? -1 : 0
  const dirY = relation === "below" ? 1 : relation === "above" ? -1 : 0

  if (dirX !== 0 || dirY !== 0) {
    for (let ring = 1; ring <= 40; ring++) {
      const probe: Rect = {
        x: candidate.x + dirX * ring * step,
        y: candidate.y + dirY * ring * step,
        w,
        h,
      }

      if (!collidesWithAny(probe, chrome, widgets, gap)) {
        return { rect: probe, nudged: true }
      }
    }
  }

  const free = findNearestFreeSlot(candidate, chrome, widgets, step)

  return { rect: { x: free.x, y: free.y, w, h }, nudged: true }
}

/** Computes a snug, non-straddling frame rect enclosing all `members` with clean padding and top label clearance. */
export function computeFrameBounds(members: readonly SpatialWidget[], padding = 40, grid = DEFAULT_GRID): Rect {
  const pad = clampRange(padding > 0 ? Math.round(padding) : 40, 20, 120)
  const step = clampGrid(grid)
  const bounds = computeBounds(members)

  if (!bounds) return { x: 40, y: 40, w: 480, h: 280 }
  const topPad = pad + 24
  const x = Math.floor((bounds.minX - pad) / step) * step
  const y = Math.floor((bounds.minY - topPad) / step) * step
  const right = Math.ceil((bounds.maxX + pad) / step) * step
  const bottom = Math.ceil((bounds.maxY + pad) / step) * step

  return {
    x,
    y,
    w: Math.max(minSizeFor("frame").w, right - x),
    h: Math.max(minSizeFor("frame").h, bottom - y),
  }
}

/** Returns widget IDs selected by a world-space marquee box (non-frames by intersection, frames by full containment). */
export function widgetsInMarquee(marquee: Rect, widgets: readonly SpatialWidget[]): string[] {
  const mRight = marquee.x + marquee.w
  const mBottom = marquee.y + marquee.h
  const hit: string[] = []

  for (const el of widgets) {
    const eRight = el.x + el.w
    const eBottom = el.y + el.h

    if (el.chrome === "frame") {
      if (el.x >= marquee.x && eRight <= mRight && el.y >= marquee.y && eBottom <= mBottom) hit.push(el.id)
    } else if (el.x < mRight && eRight > marquee.x && el.y < mBottom && eBottom > marquee.y) {
      hit.push(el.id)
    }
  }

  return hit
}
