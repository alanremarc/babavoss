// Allocate a fixed stage in rows. A page break costs space only when a second page is needed.
import { shownSteps } from "./agenda.ts"
import type { Widget } from "./model.ts"

export type Box = { width: number; height: number }
export type Cell = { x: number; y: number; width: number; height: number }
export type Sheet = Map<string, Cell>
type Row = { items: { widget: Widget; span: number }[]; units: number; height: number; full: number }

/** Lines that a text takes between the margins of a tile, from the average width of its characters. */
const lines = (text: string, width: number, character: number) =>
  Math.ceil((text.length * character) / Math.max(120, width - 48))

/** The height a widget asks for when the canvas is divided into pages. A long list asks for its first rows. */
export function preferredHeight(w: Widget, width: number, rows = 6): number {
  if (w.minHeight && rows < Infinity) return w.minHeight
  switch (w.kind) {
    case "status":
      return 58 + Math.min(rows, lines(w.body, width, 9)) * 24
    case "text":
      return 58 + Math.min(rows, lines(w.body, width, 7)) * 20
    case "progress":
    case "metric":
      return 116
    case "baba":
      return 300
    case "diagram":
      return 260
    case "agenda": {
      const steps = shownSteps(w.steps).flatMap((p) => [p.step, ...p.steps])
      return steps
        .slice(0, rows * 2)
        .reduce((sum, { state, detail }) => sum + 25 + (state && detail ? 16 * lines(detail, width, 6.4) : 0), 74)
    }
    case "group":
      return 238
    case "deck":
      return 44 + Math.max(...w.items.map((item) => preferredHeight(item, width, rows)))
    case "timeline":
      return w.rows.slice(0, rows).reduce((sum, row, i) => {
        const past = w.current !== undefined && i < w.current
        return (
          sum +
          (past || !(row.value || row.state) ? 34 : 53) +
          (row.detail ? 2 + 16 * lines(row.detail, width, 6.4) : 0)
        )
      }, 60)
    case "comparison":
    case "collection":
      return w.rows
        .slice(0, rows)
        .reduce((sum, row) => sum + 29 + (row.detail ? 2 + 16 * lines(row.detail, width, 6.4) : 0), 60)
    default:
      return 178
  }
}

/** An embedded baba and a picture get better with size. Everything else is read at one size. */
const grows = (w: Widget): boolean =>
  ["baba", "diagram", "drawing"].includes(w.kind) || ("items" in w && w.items.some(grows))

// A fixed number of columns sets preferred widths. Rows keep the height of their content.
function pack(widgets: Widget[], box: Box, columns: number) {
  const rows: Row[] = []
  for (const widget of widgets) {
    const span = Math.min(
      columns,
      Math.max(widget.span ?? 1, Math.ceil(((widget.minWidth ?? 0) * columns) / box.width))
    )
    let row = rows.at(-1)
    if (!row || row.units + span > columns) {
      row = { items: [], units: 0, height: 0, full: 0 }
      rows.push(row)
    }
    row.items.push({ widget, span })
    row.units += span
    const width = (box.width * span) / columns
    row.height = Math.max(row.height, Math.min(box.height, preferredHeight(widget, width)))
    row.full = Math.max(row.full, row.height, preferredHeight(widget, width, Infinity))
  }
  const pages: Row[][] = []
  let total = 0
  for (const row of rows) {
    if (!pages.length || total + row.height > box.height) {
      pages.push([])
      total = 0
    }
    pages.at(-1)!.push(row)
    total += row.height
  }
  return pages.map((page) => {
    const cells: Sheet = new Map()
    // Free height first shows the rest of a cut list. What is left goes where size helps, or under the last row.
    let free = box.height - page.reduce((sum, row) => sum + row.height, 0)
    const hidden = page.reduce((sum, row) => sum + row.full - row.height, 0)
    const shown = Math.min(free, hidden)
    free -= shown
    const open = page.filter((row) => row.items.some(({ widget }) => grows(widget)))
    if (!open.length) open.push(page.at(-1)!)
    let top = 0
    for (const row of page) {
      const y = Math.round(top)
      top += row.height + (hidden && (shown * (row.full - row.height)) / hidden)
      if (open.includes(row)) top += free / open.length
      const height = Math.round(top) - y
      let left = 0
      for (const { widget, span } of row.items) {
        const x = Math.round((box.width * left) / row.units)
        left += span
        cells.set(widget.id, { x, y, width: Math.round((box.width * left) / row.units) - x, height })
      }
    }
    return cells
  })
}

export function fit(widgets: Widget[], box: Box): Sheet[] {
  if (!widgets.length || box.width <= 0 || box.height <= 0) return []
  const ordered = widgets.toSorted((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
  const rail = ordered.find((w) => w.rail)
  if (!rail || ordered.length === 1) return grid(ordered, box)
  const others = ordered.filter((w) => w !== rail)
  const width = Math.min(288, Math.max(248, Math.round(box.width * 0.3)))
  if (box.width - width < 270) return grid([{ ...rail, span: 4 }, ...others], box)
  const pages = grid(others, { ...box, width: box.width - width })
  for (const cells of pages) {
    for (const cell of cells.values()) cell.x += width
    // The first ID identifies this page. The shared rail cannot be its anchor.
    cells.set(rail.id, { x: 0, y: 0, width, height: box.height })
  }
  return pages
}

function grid(ordered: Widget[], box: Box) {
  const limit = Math.max(1, Math.min(4, Math.floor(box.width / (box.height < 400 ? 204 : 270))))
  const units = ordered.reduce((total, w) => total + (w.span ?? 1), 0)
  // Prefer cells about twice as wide as tall. Use a denser layout if it avoids another page.
  const ideal = Math.ceil(Math.sqrt((units * box.width) / (2 * box.height)))
  const choices = Array.from({ length: limit }, (_, i) => i + 1).sort(
    (a, b) => Math.abs(a - ideal) - Math.abs(b - ideal)
  )
  let best: Sheet[] = []
  for (const columns of choices) {
    const pages = pack(ordered, box, columns)
    if (!best.length || pages.length < best.length) best = pages
    if (pages.length === 1) break
  }
  return best
}
