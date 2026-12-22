// Reads boards from blueprint state and from *.canvas.json files, and compares them

import type { BoardDocument, BoardSource, EdgeLink, WidgetNode } from "./spatial.ts"

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback
}

// Older canvas files describe a widget as a tree of views. Its words become the widget's body.
function wordsOf(view: unknown, title: string): string[] {
  if (!isRecord(view)) {
    return []
  }
  const props = isRecord(view.props) ? Object.values(view.props) : []
  const own = props.filter((value): value is string => typeof value === "string" && value.includes(" ") && value !== title)
  const children = Array.isArray(view.children) ? view.children.flatMap((child) => wordsOf(child, title)) : []

  return [...own, ...children]
}

function readWidget(raw: Record<string, unknown>, index: number): WidgetNode {
  const title = text(raw.title)

  return {
    ...raw,
    id: text(raw.id, `node-${index + 1}`),
    title,
    kind: text(raw.kind, "note"),
    body: text(raw.body, wordsOf(raw.view, title).join("\n")),
    salience: text(raw.salience, "normal"),
    x: Number(raw.x) || 0,
    y: Number(raw.y) || 0,
    w: Number(raw.w) || 248,
    h: Number(raw.h) || 108,
  } as WidgetNode
}

/** The board in `raw`, or null when it is not one. Fields this program does not know are kept. */
export function readBoard(raw: unknown, source: BoardSource, slug: string): BoardDocument | null {
  if (!isRecord(raw) || typeof raw.title !== "string") {
    return null
  }
  const widgets = Array.isArray(raw.widgets) ? raw.widgets.filter(isRecord) : []
  const edges = Array.isArray(raw.edges) ? raw.edges.filter(isRecord) : []

  return {
    ...raw,
    source,
    slug,
    title: raw.title,
    subtitle: text(raw.subtitle),
    widgets: widgets.map(readWidget),
    edges: edges.map((edge, i) => ({ ...edge, id: text(edge.id, `e-${i + 1}`), label: text(edge.label), tone: text(edge.tone, "neutral") }) as EdgeLink),
  }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }
  if (!isRecord(value)) {
    return value
  }

  return Object.keys(value)
    .sort()
    .map((key) => [key, canonical(value[key])])
}

/** Same content, wherever each board is kept. */
export function sameBoard(a: BoardDocument, b: BoardDocument): boolean {
  const content = ({ source: _source, slug: _slug, ...rest }: BoardDocument): string => JSON.stringify(canonical(rest))

  return content(a) === content(b)
}
