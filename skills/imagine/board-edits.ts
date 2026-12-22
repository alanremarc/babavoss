// Pure edits of one board: placing, moving, connecting and linking widgets

import type { ActResult } from "../../sdk/contracts/index.ts"
import {
  boardKey,
  computeRelativePlacement,
  defaultWidgetSize,
  resolveBoardOverlaps,
  type BoardDocument,
  type EdgeLink,
  type EdgeTone,
  type PlacementSide,
  type Salience,
  type WidgetKind,
  type WidgetNode,
} from "./spatial.ts"

const VALID_SIDES = new Set<string>(["right", "left", "below", "above"])
const VALID_SALIENCE = new Set<string>(["foreground", "normal", "background"])
const VALID_KINDS = new Set<string>(["note", "metric", "stack", "table", "barlist"])
const VALID_TONES = new Set<string>(["neutral", "accent", "warn", "danger"])

export const BOARD_EDITS = new Set(["place_near", "move_widget", "remove_widget", "connect", "link_board", "resolve_overlaps"])

export function slugify(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** Changes `board` in place, or leaves it as it was and says why. `boards` is every board a link may point to. */
export function editBoard(
  board: BoardDocument,
  action: string,
  data: Readonly<Record<string, unknown>>,
  boards: Readonly<Record<string, BoardDocument>>,
): ActResult {
  const activeKey = boardKey(board.source, board.slug)

  if (action === "place_near") {
    const title = typeof data.title === "string" ? data.title.trim() : ""

    if (!title) {
      return { ok: false, status: 422, reason: "title is required" }
    }
    const rawKind = typeof data.kind === "string" && VALID_KINDS.has(data.kind) ? data.kind : "note"
    const kind = rawKind as WidgetKind
    const body = typeof data.body === "string" ? data.body : ""
    const rawSalience = typeof data.salience === "string" && VALID_SALIENCE.has(data.salience) ? data.salience : "normal"
    const salience = rawSalience as Salience
    const rawSide = typeof data.side === "string" && VALID_SIDES.has(data.side) ? data.side : "right"
    const side = rawSide as PlacementSide
    const autoSize = defaultWidgetSize(kind, body)
    const w = typeof data.w === "number" && data.w > 0 ? Math.round(data.w) : autoSize.w
    const h = typeof data.h === "number" && data.h > 0 ? Math.round(data.h) : autoSize.h
    const anchor = typeof data.anchor === "string" && data.anchor.trim() ? data.anchor.trim() : undefined
    const pos = computeRelativePlacement(board.widgets, anchor, side, w, h)
    const baseId = slugify(typeof data.id === "string" && data.id.trim() ? data.id : title) || `node-${board.widgets.length + 1}`
    let id = baseId
    let n = 2

    while (board.widgets.some((node) => node.id === id)) {
      id = `${baseId}-${n}`
      n += 1
    }
    const widget: WidgetNode = {
      id,
      title,
      kind,
      body,
      salience,
      x: pos.x,
      y: pos.y,
      w,
      h,
    }
    board.widgets.push(widget)

    return { ok: true, route: `/boards/${activeKey}`, summary: `placed widget ${id} (${pos.x},${pos.y})` }
  }

  if (action === "move_widget") {
    const id = typeof data.id === "string" ? data.id.trim() : ""
    const widget = board.widgets.find((w) => w.id === id)

    if (!widget) {
      return { ok: false, status: 422, reason: `widget "${id}" not found` }
    }
    if (typeof data.x === "number") {
      widget.x = Math.round(data.x)
    }
    if (typeof data.y === "number") {
      widget.y = Math.round(data.y)
    }
    if (typeof data.w === "number" && data.w >= 120) {
      widget.w = Math.round(data.w)
    }
    if (typeof data.h === "number" && data.h >= 64) {
      widget.h = Math.round(data.h)
    }
    if (typeof data.salience === "string" && VALID_SALIENCE.has(data.salience)) {
      widget.salience = data.salience as Salience
    }

    return { ok: true, route: `/boards/${activeKey}`, summary: `updated widget ${id}` }
  }

  if (action === "remove_widget") {
    const id = typeof data.id === "string" ? data.id.trim() : ""
    const idx = board.widgets.findIndex((w) => w.id === id)

    if (idx === -1) {
      return { ok: false, status: 422, reason: `widget "${id}" not found` }
    }
    board.widgets.splice(idx, 1)
    for (let i = board.edges.length - 1; i >= 0; i -= 1) {
      if (board.edges[i]!.from === id || board.edges[i]!.to === id) {
        board.edges.splice(i, 1)
      }
    }

    return { ok: true, route: `/boards/${activeKey}`, summary: `removed widget ${id}` }
  }

  if (action === "connect") {
    const from = typeof data.from === "string" ? data.from.trim() : ""
    const to = typeof data.to === "string" ? data.to.trim() : ""

    if (!from || !to || from === to) {
      return { ok: false, status: 422, reason: "distinct from and to widget ids are required" }
    }
    if (!board.widgets.some((w) => w.id === from) || !board.widgets.some((w) => w.id === to)) {
      return { ok: false, status: 422, reason: `both "${from}" and "${to}" must exist on board ${activeKey}` }
    }
    const label = typeof data.label === "string" ? data.label.trim() : ""
    const tone = typeof data.tone === "string" && VALID_TONES.has(data.tone) ? (data.tone as EdgeTone) : "neutral"
    const edge: EdgeLink = {
      id: `e-${from}-${to}-${board.edges.length + 1}`,
      from,
      to,
      label,
      tone,
    }
    board.edges.push(edge)

    return { ok: true, route: `/boards/${activeKey}`, summary: `connected ${from} -> ${to}` }
  }

  if (action === "link_board") {
    const widgetId = typeof data.widget === "string" ? data.widget.trim() : ""
    const targetKey = typeof data.target === "string" ? data.target.trim() : ""
    const widget = board.widgets.find((w) => w.id === widgetId)
    const target = boards[targetKey]

    if (!widget) {
      return { ok: false, status: 422, reason: `widget "${widgetId}" not found` }
    }
    if (!target) {
      return { ok: false, status: 422, reason: `target board "${targetKey}" must exist before linking` }
    }
    widget.link = { source: target.source, slug: target.slug }

    return { ok: true, route: `/boards/${activeKey}`, summary: `linked ${widgetId} -> ${targetKey}` }
  }

  if (action === "resolve_overlaps") {
    const moved = resolveBoardOverlaps(board.widgets)

    return { ok: true, route: `/boards/${activeKey}`, summary: `resolved overlaps (${moved} adjustments)` }
  }

  return { ok: false, status: 422, reason: `unknown action "${action}"` }
}
