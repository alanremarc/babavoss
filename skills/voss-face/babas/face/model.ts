// The portable vocabulary shared by the author and the dynamic baba.
export type Layout = {
  title?: string
  rail?: boolean
  span?: number
  minWidth?: number
  minHeight?: number
  priority?: number
  life?: "turn" | "replace" | "keep"
}
type Identity = Layout & { id: string }
/** With a `url` its label leads to a view in Voss or to a web page. */
export type Row = { label: string; detail?: string; value?: string; state?: string; url?: string }
export type StepState = "done" | "now" | "blocked" | "dropped"
/** Without a state it is still ahead. A phase has steps of its own and takes its state from them. */
export type Step = { id: string; label: string; detail?: string; state?: StepState; steps?: Omit<Step, "steps">[] }
export type Drawing = {
  width: number
  height: number
  alt: string
  paths: { d: string; ink?: "accent" | "muted"; fill?: boolean; weight?: number }[]
}
export type Leaf = Identity &
  (
    | { kind: "text" | "status" | "artifact" | "diagram"; body: string }
    | { kind: "progress"; value: number }
    | { kind: "viewport" }
    | { kind: "metric"; value: string; detail?: string }
    | { kind: "timeline"; rows: Row[]; current?: number }
    | { kind: "collection" | "comparison"; rows: Row[] }
    | { kind: "agenda"; steps: Step[] }
    | { kind: "drawing"; drawing: Drawing; caption?: string }
    | { kind: "baba"; url: string }
  )
export type Item = Leaf | (Identity & { kind: "source" })
export type Group = Identity & { kind: "group" | "deck"; items: Item[] }
export type Widget = Item | Group
export type Canvas = { format: 1; thread: string; revision: number; title?: string; focus?: string; widgets: Widget[] }

export const text = (id: string, body: string, options?: Layout): Leaf => ({ ...options, kind: "text", id, body })
export const status = (id: string, body: string, options?: Layout): Leaf => ({ ...options, kind: "status", id, body })
export const viewport = (id: string, options?: Layout): Leaf => ({ ...options, kind: "viewport", id })
export const metric = (id: string, value: string | number, options?: Layout & { detail?: string }): Leaf => ({
  ...options,
  kind: "metric",
  id,
  value: String(value),
})
export const progress = (id: string, value: number, options?: Layout): Leaf => ({
  ...options,
  kind: "progress",
  id,
  value,
})
export const artifact = (id: string, body: string, options?: Layout): Leaf => ({
  ...options,
  kind: "artifact",
  id,
  body,
})
export const timeline = (id: string, rows: Row[], options?: Layout & { current?: number }): Leaf => ({
  ...options,
  kind: "timeline",
  id,
  rows,
})
export const collection = (id: string, rows: Row[], options?: Layout): Leaf => ({
  ...options,
  kind: "collection",
  id,
  rows,
})
export const comparison = (id: string, rows: Row[], options?: Layout): Leaf => ({
  ...options,
  kind: "comparison",
  id,
  rows,
})
/** The body is a description in Mermaid. */
export const diagram = (id: string, body: string, options?: Layout): Leaf => ({ ...options, kind: "diagram", id, body })
export const agenda = (id: string, steps: Step[], options?: Layout): Leaf => ({ ...options, kind: "agenda", id, steps })
export const drawing = (id: string, drawing: Drawing, options?: Layout & { caption?: string }): Leaf => ({
  ...options,
  kind: "drawing",
  id,
  drawing,
})
export const baba = (id: string, url: string, options?: Layout): Leaf => ({ ...options, kind: "baba", id, url })
export const source = (id: string, options?: Layout): Item => ({ ...options, kind: "source", id })
export const group = (id: string, items: Item[], options?: Layout): Group => ({ ...options, kind: "group", id, items })
export const deck = (id: string, items: Item[], options?: Layout): Group => ({ ...options, kind: "deck", id, items })
export const label = (w: Widget) => w.title || w.id.replaceAll("-", " ")
export const members = (widgets: Widget[]) => widgets.flatMap((w): Widget[] => ("items" in w ? [w, ...w.items] : [w]))
export const validThread = (id: string) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id)
/** The composition is one document in the folder of the thread, and a widget may keep another under its own ID. */
export const composition = "face"
export const validId = (id: string) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,36}$/.test(id) && id !== composition
/** The phases and steps of an agenda in one list. */
export const allSteps = (steps: Step[]) => steps.flatMap((s): Step[] => [s, ...(s.steps ?? [])])
const slug = "[a-z0-9]+(?:-[a-z0-9]+)*"
const framed = new RegExp("^/" + slug + "(?:@" + slug + ")?/" + slug + "(?:[?][^#\\s\\\\]*)?$")
const leads = (url: string) =>
  string(url) && url.length <= 8192 && (framed.test(url) || (/^https?:\/\/\S+$/.test(url) && URL.canParse(url)))
function size(n: number) {
  return Number.isInteger(n) && n > 0 && n <= 8192
}
const string = (s: unknown) => typeof s === "string"
function validSteps(steps: Step[]) {
  if (!Array.isArray(steps) || steps.some((s) => s?.steps !== undefined && (!Array.isArray(s.steps) || s.state)))
    return false
  const all = allSteps(steps)
  return (
    new Set(all.map((s) => s?.id)).size === all.length &&
    steps.every((s) => s.steps?.every((inner) => !("steps" in inner)) ?? true) &&
    all.every(
      (s) =>
        validId(s?.id) &&
        string(s.label) &&
        (s.detail === undefined || string(s.detail)) &&
        [undefined, "done", "now", "blocked", "dropped"].includes(s.state)
    )
  )
}
function validLeaf(w: Leaf) {
  switch (w.kind) {
    case "viewport":
      return true
    case "status":
    case "text":
    case "diagram":
    case "artifact":
      return string(w.body)
    case "metric":
      return string(w.value) && (w.detail === undefined || string(w.detail))
    case "progress":
      return Number.isFinite(w.value) && w.value >= 0 && w.value <= 1
    case "comparison":
    case "collection":
    case "timeline":
      return (
        Array.isArray(w.rows) &&
        (w.kind !== "timeline" ||
          w.current === undefined ||
          (Number.isInteger(w.current) && w.current >= 0 && w.current < w.rows.length)) &&
        w.rows.every(
          (r) =>
            string(r?.label) &&
            (r.url === undefined || leads(r.url)) &&
            [r.detail, r.value, r.state].every((v) => v === undefined || string(v))
        )
      )
    case "agenda":
      return validSteps(w.steps)
    case "drawing": {
      const d = w.drawing
      return (
        size(d?.width) &&
        size(d.height) &&
        string(d.alt) &&
        (w.caption === undefined || string(w.caption)) &&
        Array.isArray(d.paths) &&
        d.paths.every(
          (p) =>
            string(p?.d) &&
            [undefined, "accent", "muted"].includes(p.ink) &&
            (p.weight === undefined || Number.isFinite(p.weight))
        )
      )
    }
    case "baba":
      return string(w.url) && w.url.length <= 8192 && framed.test(w.url)
    default:
      return false
  }
}

export function readCanvas(raw: unknown, thread: string): Canvas {
  const c = raw as Canvas
  if (
    !validThread(thread) ||
    c?.format !== 1 ||
    c.thread !== thread ||
    (c.title !== undefined && !string(c.title)) ||
    !sizeOfRevision(c.revision) ||
    !Array.isArray(c.widgets)
  )
    throw Error("Invalid face for this thread")
  const ids = new Set<string>()
  function check(w: Widget, child: boolean) {
    if (!validId(w?.id) || ids.has(w.id)) throw Error("Invalid or repeated widget ID")
    ids.add(w.id)
    if (
      (w.title !== undefined && !string(w.title)) ||
      (w.rail !== undefined && typeof w.rail !== "boolean") ||
      (w.span !== undefined && (!size(w.span) || w.span > 4)) ||
      (w.minHeight !== undefined && !size(w.minHeight)) ||
      (w.minWidth !== undefined && !size(w.minWidth)) ||
      (w.priority !== undefined && !Number.isSafeInteger(w.priority)) ||
      ![undefined, "turn", "replace", "keep"].includes(w.life)
    )
      throw Error("Invalid layout for " + w.id)
    if (w.kind === "group" || w.kind === "deck") {
      if (child || !Array.isArray(w.items) || !w.items.length) throw Error("Expected items in " + w.id)
      for (const item of w.items) check(item, true)
    } else if ("items" in w || (w.kind !== "source" && !validLeaf(w))) throw Error("Invalid widget " + w.id)
  }
  for (const w of c.widgets) check(w, false)
  if (c.focus !== undefined && !ids.has(c.focus)) throw Error("Unknown focus")
  return c
}

function sizeOfRevision(n: number) {
  return Number.isSafeInteger(n) && n > 0
}

export function readSource(raw: unknown, id: string) {
  const w = raw as Leaf
  if (w?.id !== id || (w.title !== undefined && !string(w.title)) || !validLeaf(w))
    throw Error("Invalid source for " + id)
  return w
}
