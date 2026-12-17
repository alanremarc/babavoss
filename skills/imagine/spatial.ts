// Pure 2D spatial layout math for Imagine: relative topology placement, overlap & edge-crossing audit, and deterministic push-apart resolution

export type BoardSource = "tracked" | "local"
export type Salience = "foreground" | "normal" | "background"
export type PlacementSide = "right" | "left" | "below" | "above"
export type WidgetKind = "note" | "metric" | "stack" | "table" | "barlist"
export type EdgeTone = "neutral" | "accent" | "warn" | "danger"

export interface WidgetNode {
  readonly id: string
  title: string
  kind: WidgetKind
  body: string
  salience: Salience
  x: number
  y: number
  w: number
  h: number
  link?: { readonly source: BoardSource; readonly slug: string }
}

export interface EdgeLink {
  readonly id: string
  readonly from: string
  readonly to: string
  label: string
  tone: EdgeTone
}

export interface BoardDocument {
  readonly source: BoardSource
  readonly slug: string
  title: string
  subtitle: string
  readonly widgets: WidgetNode[]
  readonly edges: EdgeLink[]
}

export interface OverlapPair {
  readonly a: string
  readonly b: string
}

export interface CrossingPair {
  readonly a: string
  readonly b: string
}

export interface LayoutAudit {
  readonly overlaps: readonly OverlapPair[]
  readonly crossings: readonly CrossingPair[]
  readonly foregroundCount: number
}

export function boardKey(source: BoardSource, slug: string): string {
  return `${source}/${slug}`
}

export function boardFilePath(source: BoardSource, slug: string): string {
  return source === "tracked" ? `canvases/${slug}.canvas.json` : `.local/canvases/${slug}.canvas.json`
}

export function defaultWidgetSize(kind: WidgetKind, body: string): { readonly w: number; readonly h: number } {
  const lines = Math.max(1, body.split(/\r?\n/).length)

  if (kind === "metric") {
    return { w: 200, h: 108 }
  }
  if (kind === "table") {
    return { w: 300, h: Math.min(260, 96 + lines * 24) }
  }
  if (kind === "barlist") {
    return { w: 260, h: Math.min(240, 88 + lines * 24) }
  }

  return { w: 248, h: Math.min(240, 88 + lines * 20) }
}

export function computeRelativePlacement(
  widgets: readonly WidgetNode[],
  anchorId: string | undefined,
  side: PlacementSide,
  w: number,
  h: number,
  gap = 56,
): { readonly x: number; readonly y: number } {
  if (!anchorId || widgets.length === 0) {
    return { x: 80, y: 80 }
  }
  const anchor = widgets.find((n) => n.id === anchorId)

  if (!anchor) {
    const maxRight = Math.max(...widgets.map((n) => n.x + n.w))

    return { x: Math.round(maxRight + gap), y: 80 }
  }

  if (side === "right") {
    return { x: Math.round(anchor.x + anchor.w + gap), y: anchor.y }
  }
  if (side === "left") {
    return { x: Math.round(anchor.x - w - gap), y: anchor.y }
  }
  if (side === "above") {
    return { x: anchor.x, y: Math.round(anchor.y - h - gap) }
  }

  return { x: anchor.x, y: Math.round(anchor.y + anchor.h + gap) }
}

function rectsOverlap(a: WidgetNode, b: WidgetNode, pad = 12): boolean {
  return (
    a.x < b.x + b.w + pad &&
    a.x + a.w + pad > b.x &&
    a.y < b.y + b.h + pad &&
    a.y + a.h + pad > b.y
  )
}

function segmentsCross(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const ccw = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (ry - py) * (qx - px) > (qy - py) * (rx - px)

  return ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
}

export function auditBoardLayout(widgets: readonly WidgetNode[], edges: readonly EdgeLink[]): LayoutAudit {
  const overlaps: OverlapPair[] = []

  for (let i = 0; i < widgets.length; i += 1) {
    for (let j = i + 1; j < widgets.length; j += 1) {
      if (rectsOverlap(widgets[i]!, widgets[j]!)) {
        overlaps.push({ a: widgets[i]!.id, b: widgets[j]!.id })
      }
    }
  }

  const byId = new Map(widgets.map((w) => [w.id, w]))
  const crossings: CrossingPair[] = []

  for (let i = 0; i < edges.length; i += 1) {
    const e1 = edges[i]!
    const a1 = byId.get(e1.from)
    const b1 = byId.get(e1.to)

    if (!a1 || !b1) {
      continue
    }
    for (let j = i + 1; j < edges.length; j += 1) {
      const e2 = edges[j]!
      if (e1.from === e2.from || e1.from === e2.to || e1.to === e2.from || e1.to === e2.to) {
        continue
      }
      const a2 = byId.get(e2.from)
      const b2 = byId.get(e2.to)

      if (!a2 || !b2) {
        continue
      }
      if (
        segmentsCross(
          a1.x + a1.w / 2,
          a1.y + a1.h / 2,
          b1.x + b1.w / 2,
          b1.y + b1.h / 2,
          a2.x + a2.w / 2,
          a2.y + a2.h / 2,
          b2.x + b2.w / 2,
          b2.y + b2.h / 2,
        )
      ) {
        crossings.push({ a: e1.id, b: e2.id })
      }
    }
  }

  const foregroundCount = widgets.filter((w) => w.salience === "foreground").length

  return { overlaps, crossings, foregroundCount }
}

export function resolveBoardOverlaps(widgets: WidgetNode[], gap = 28): number {
  let moved = 0

  for (let pass = 0; pass < 24; pass += 1) {
    let any = false

    for (let i = 0; i < widgets.length; i += 1) {
      for (let j = i + 1; j < widgets.length; j += 1) {
        const a = widgets[i]!
        const b = widgets[j]!

        if (!rectsOverlap(a, b, gap)) {
          continue
        }
        any = true
        const dx = (b.x + b.w / 2) - (a.x + a.w / 2)
        const dy = (b.y + b.h / 2) - (a.y + a.h / 2)
        const overlapX = (a.w + b.w) / 2 + gap - Math.abs(dx)
        const overlapY = (a.h + b.h) / 2 + gap - Math.abs(dy)

        if (overlapX <= overlapY) {
          const shift = Math.ceil(overlapX)
          b.x = Math.round(b.x + (dx >= 0 ? shift : -shift))
        } else {
          const shift = Math.ceil(overlapY)
          b.y = Math.round(b.y + (dy >= 0 ? shift : -shift))
        }
        moved += 1
      }
    }

    if (!any) {
      break
    }
  }

  return moved
}
