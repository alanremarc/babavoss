// Pure declarative ViewNode schema, state-to-props resolver, conditional evaluator, standard-library view catalog,
// and automatic widget size estimator for Canvas v2. Browser-safe (zero Node/React dependencies).

export const WIDGET_CHROMES = ["sheet", "note", "bare", "frame"] as const
export type WidgetChrome = (typeof WIDGET_CHROMES)[number]

export type StateCondition = {
  /** Dot-path into widget state (or board state via "board.<path>" or fallback). */
  state: string
  eq?: unknown
  neq?: unknown
  in?: unknown[]
  truthy?: boolean
  falsy?: boolean
}

export type ViewNode = {
  /** Standard-library view name (e.g. "Stack", "Diff", "BarList") or custom view ("custom/ConnectionPool"). */
  type: string
  /** Static JSON values or declarative state bindings ({ "$": "path" } / { "$board": "path" }). */
  props?: Record<string, unknown>
  /** Nested child component nodes. */
  children?: ViewNode[]
  /** Optional declarative visibility condition against widget/board state. */
  when?: StateCondition
}

export type StdlibCategory = "layout" | "text" | "data" | "interactive" | "media"

export type StdlibViewMeta = {
  type: string
  category: StdlibCategory
  description: string
  acceptsChildren?: boolean
  props: Record<string, string>
  defaultSize: { w: number; h: number }
}

/** Single source of truth for Canvas's built-in React view library (used for agent `/views` introspection & validation). */
export const STDLIB_VIEWS: readonly StdlibViewMeta[] = [
  // Layout
  {
    type: "Stack",
    category: "layout",
    description: "Flex container stacking child views vertically (default) or horizontally.",
    acceptsChildren: true,
    props: {
      direction: '"col" | "row" (default "col")',
      gap: "number px (default 10)",
      padding: "number px (default 0)",
      align: '"start" | "center" | "end" | "stretch"',
      justify: '"start" | "center" | "end" | "between"',
      fill: "boolean — expand to fill remaining height",
    },
    defaultSize: { w: 360, h: 220 },
  },
  {
    type: "Grid",
    category: "layout",
    description: "Multi-column CSS grid for metrics, comparisons, or small sub-cards.",
    acceptsChildren: true,
    props: {
      cols: "number 1..6 (default 2)",
      gap: "number px (default 10)",
      padding: "number px (default 0)",
    },
    defaultSize: { w: 440, h: 200 },
  },
  {
    type: "Split",
    category: "layout",
    description: "Two-pane horizontal or vertical split with optional ratio.",
    acceptsChildren: true,
    props: {
      direction: '"row" | "col" (default "row")',
      ratio: "number 0.2..0.8 for first pane (default 0.5)",
      gap: "number px (default 12)",
      padding: "number px (default 0)",
      divider: "boolean — show subtle hairline divider",
    },
    defaultSize: { w: 520, h: 260 },
  },
  {
    type: "Scroll",
    category: "layout",
    description: "Focus-gated scrollable viewport with a bottom fadeout indicator when unfocused.",
    acceptsChildren: true,
    props: {
      horizontal: "boolean (default false)",
      padding: "number px (default 14)",
    },
    defaultSize: { w: 360, h: 220 },
  },
  {
    type: "Tabs",
    category: "layout",
    description: "Tabbed view switching child views via local or bound state; each tab lists value & label matching child index.",
    acceptsChildren: true,
    props: {
      bind: 'state path to sync active tab (e.g. "tab" or "board.view")',
      defaultValue: "initial tab value if unbound",
      tabs: '{ value: string; label: string }[]',
      padding: "number px for panel (default 12)",
    },
    defaultSize: { w: 440, h: 240 },
  },

  // Text & Diagram
  {
    type: "Heading",
    category: "text",
    description: "Section title and optional subtitle (great inside bare widgets or top of a Stack).",
    props: {
      title: "string",
      subtitle: "string?",
      size: '"sm" | "md" | "lg" (default "md")',
      align: '"left" | "center" (default "left")',
    },
    defaultSize: { w: 520, h: 60 },
  },
  {
    type: "Text",
    category: "text",
    description: "Clean wrapping text paragraph or muted label.",
    props: {
      content: "string",
      tone: '"default" | "muted" | "accent" | "success" | "warning" | "danger"',
      size: '"xs" | "sm" | "md" (default "sm")',
      mono: "boolean",
      weight: '"normal" | "medium" | "semibold"',
    },
    defaultSize: { w: 280, h: 100 },
  },
  {
    type: "Markdown",
    category: "text",
    description: "Safe word-wrapping Markdown renderer (headings, lists, tasks, quotes, code fences, inline formatting). Double-click editable inside chrome='note'.",
    props: {
      content: "string (Markdown)",
      padding: "number px (default 0)",
    },
    defaultSize: { w: 260, h: 140 },
  },
  {
    type: "Badge",
    category: "text",
    description: "Compact status or tag badge.",
    props: {
      label: "string",
      tone: '"neutral" | "accent" | "success" | "warning" | "danger"',
    },
    defaultSize: { w: 140, h: 40 },
  },
  {
    type: "Callout",
    category: "text",
    description: "Highlighted insight, warning, or boundary block with subtle left border.",
    acceptsChildren: true,
    props: {
      title: "string?",
      body: "string?",
      tone: '"neutral" | "accent" | "success" | "warning" | "danger"',
    },
    defaultSize: { w: 340, h: 110 },
  },
  {
    type: "Divider",
    category: "text",
    description: "Subtle horizontal rule separating sections inside a Stack.",
    props: {
      label: "string?",
    },
    defaultSize: { w: 240, h: 20 },
  },
  {
    type: "Topic",
    category: "text",
    description: "Centered focal hub node for mind maps and overview diagrams.",
    props: {
      title: "string",
      subtitle: "string?",
      tag: "string?",
    },
    defaultSize: { w: 260, h: 110 },
  },
  {
    type: "Pill",
    category: "text",
    description: "Compact rounded leaf/label node with a status dot, label, and optional tag.",
    props: {
      label: "string",
      tag: "string?",
      tone: '"neutral" | "accent" | "success" | "warning" | "danger"',
    },
    defaultSize: { w: 180, h: 40 },
  },

  // Data & Evidence
  {
    type: "Metric",
    category: "data",
    description: "Single crisp KPI / measurement readout with label, value, and optional delta/hint.",
    props: {
      label: "string",
      value: "string | number",
      delta: "string?",
      hint: "string?",
      tone: '"neutral" | "accent" | "success" | "warning" | "danger"',
    },
    defaultSize: { w: 180, h: 90 },
  },
  {
    type: "KeyValue",
    category: "data",
    description: "Compact key/value facts table for metadata, config, or inspection details.",
    props: {
      items: '{ key: string; value: string | number | boolean; mono?: boolean; tone?: string }[]',
    },
    defaultSize: { w: 300, h: 160 },
  },
  {
    type: "Table",
    category: "data",
    description: "Sortable data table accepting structured columns/rows OR a markdown table string; clicking a row can write to state via bindRow.",
    props: {
      columns: '{ key: string; label: string; align?: "left" | "right" | "center"; mono?: boolean }[]?',
      rows: 'Record<string, string | number | boolean>[]?',
      markdown: "string? (alternative to columns/rows)",
      bindRow: 'state path to write clicked row key (e.g. "board.selectedCommit")',
      rowKey: "column key written to bindRow (defaults to first column)",
    },
    defaultSize: { w: 460, h: 220 },
  },
  {
    type: "BarList",
    category: "data",
    description: "Horizontal ranked bar chart for file churn, latencies, counts, or proportions.",
    props: {
      items: '{ label: string; value: number; max?: number; meta?: string; tone?: "neutral" | "accent" | "success" | "warning" | "danger"; muted?: boolean }[]',
      padding: "number px (default 14)",
    },
    defaultSize: { w: 440, h: 160 },
  },
  {
    type: "Diff",
    category: "data",
    description: "Unified/split code diff viewer with line numbers and click-to-bookmark lines.",
    props: {
      diff: "string (unified diff with ---/+++/@@/+/- lines)",
      mode: '"unified" | "split" (default "unified")',
      bindMode: "optional state path syncing unified/split mode",
    },
    defaultSize: { w: 520, h: 280 },
  },
  {
    type: "Code",
    category: "data",
    description: "Monospace code or log block with focus-gated scrolling.",
    props: {
      code: "string",
      language: "string?",
    },
    defaultSize: { w: 420, h: 200 },
  },
  {
    type: "Sequence",
    category: "data",
    description: "Step-by-step causal walkthrough with prev/next scrubber and Step/All toggle.",
    props: {
      steps: '{ title: string; detail?: string; evidence?: string }[]?',
      body: "string? (legacy [Step] ... --- format)",
      bindStep: "optional state path syncing active step index",
    },
    defaultSize: { w: 520, h: 240 },
  },
  {
    type: "Contrast",
    category: "data",
    description: "Two-state framing comparison (Assumed vs Actual, Before vs After) with Side/Flip mode.",
    props: {
      before: '{ label?: string; text: string }?',
      after: '{ label?: string; text: string }?',
      body: "string? (legacy [Before] ... --- [After] format)",
      mode: '"side" | "flip" (default "side")',
    },
    defaultSize: { w: 460, h: 160 },
  },

  // Interactive Controls
  {
    type: "Segmented",
    category: "interactive",
    description: "Compact pill switcher bound to widget or board state.",
    props: {
      bind: 'state path (e.g. "mode" or "board.filter")',
      options: '{ value: string; label: string }[]',
    },
    defaultSize: { w: 260, h: 48 },
  },
  {
    type: "Toggle",
    category: "interactive",
    description: "Boolean switch bound to widget or board state.",
    props: {
      bind: "state path",
      label: "string",
    },
    defaultSize: { w: 200, h: 44 },
  },
  {
    type: "Select",
    category: "interactive",
    description: "Dropdown selector bound to widget or board state.",
    props: {
      bind: "state path",
      label: "string?",
      options: '{ value: string; label: string }[]',
    },
    defaultSize: { w: 220, h: 48 },
  },
  {
    type: "Button",
    category: "interactive",
    description: "Action button that sets a state path or navigates to a linked board.",
    props: {
      label: "string",
      variant: '"default" | "secondary" | "outline" | "ghost"',
      set: "state path to write on click",
      value: "value to assign to `set`",
      link: "board path to open on click (e.g. /boards/local/deep-dive)",
    },
    defaultSize: { w: 140, h: 44 },
  },

  // Media & Escape Hatch
  {
    type: "Image",
    category: "media",
    description: "Mounted image URL or inline <svg> markup rendered with clean framing.",
    props: {
      src: "string (URL, data URI, or inline <svg>)",
      alt: "string?",
    },
    defaultSize: { w: 380, h: 240 },
  },
  {
    type: "Html",
    category: "media",
    description: "Sandboxed HTML/CSS/SVG escape hatch themed with host tokens; prefer stdlib or custom/*.tsx when possible.",
    props: {
      html: "string",
    },
    defaultSize: { w: 460, h: 260 },
  },
] as const

export const STDLIB_MAP = new Map<string, StdlibViewMeta>(STDLIB_VIEWS.map((meta) => [meta.type, meta]))

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"])

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Reads a dot-separated path (e.g. "selected.sha") from an arbitrary state record. */
export function readPath(source: Record<string, unknown> | undefined, path: string): unknown {
  if (!source || !path) return undefined
  const parts = path.split(".")
  let cur: unknown = source

  for (const part of parts) {
    if (FORBIDDEN_KEYS.has(part) || !isPlainObject(cur)) return undefined
    cur = cur[part]
  }

  return cur
}

/** Immutably writes a dot-separated path into a state record, ignoring prototype-polluting keys. */
export function writePath(source: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const parts = path.split(".").filter(Boolean)

  if (parts.length === 0 || parts.some((p) => FORBIDDEN_KEYS.has(p))) return source
  const setAt = (obj: Record<string, unknown>, idx: number): Record<string, unknown> => {
    const key = parts[idx]!

    if (idx === parts.length - 1) return { ...obj, [key]: value }
    const existing = obj[key]
    const child = isPlainObject(existing) ? existing : {}

    return { ...obj, [key]: setAt(child, idx + 1) }
  }

  return setAt(source, 0)
}

/** Reads a state path from widget or board scope ("board.foo" forces board scope; otherwise widget falls back to board). */
export function lookupState(
  path: string,
  widgetState: Record<string, unknown>,
  boardState: Record<string, unknown>,
): unknown {
  if (path.startsWith("board.")) return readPath(boardState, path.slice(6))
  if (path.startsWith("widget.")) return readPath(widgetState, path.slice(7))
  const local = readPath(widgetState, path)

  return local !== undefined ? local : readPath(boardState, path)
}

/** Deep-resolves declarative state bindings ({ "$": path }, { "$board": path }, { "$widget": path }) inside props. */
export function resolveProps(
  props: Record<string, unknown> | undefined,
  widgetState: Record<string, unknown>,
  boardState: Record<string, unknown>,
): Record<string, unknown> {
  if (!props) return {}

  const resolveValue = (val: unknown, depth: number): unknown => {
    if (depth > 16 || val === null || typeof val !== "object") return val
    if (Array.isArray(val)) return val.map((item) => resolveValue(item, depth + 1))

    const rec = val as Record<string, unknown>
    const keys = Object.keys(rec)

    if (keys.length === 1) {
      const k = keys[0]!
      const ref = rec[k]

      if (typeof ref === "string") {
        if (k === "$") return lookupState(ref, widgetState, boardState)
        if (k === "$board") return readPath(boardState, ref)
        if (k === "$widget") return readPath(widgetState, ref)
      }
    }

    const out: Record<string, unknown> = {}

    for (const [k, v] of Object.entries(rec)) out[k] = resolveValue(v, depth + 1)

    return out
  }

  const resolved: Record<string, unknown> = {}

  for (const [key, val] of Object.entries(props)) resolved[key] = resolveValue(val, 0)

  return resolved
}

/** Evaluates a declarative `when` condition against widget & board state. */
export function evaluateWhen(
  when: StateCondition | undefined,
  widgetState: Record<string, unknown>,
  boardState: Record<string, unknown>,
): boolean {
  if (!when) return true
  const val = lookupState(when.state, widgetState, boardState)

  if ("eq" in when && val !== when.eq) return false
  if ("neq" in when && val === when.neq) return false
  if (Array.isArray(when.in) && !when.in.includes(val)) return false
  if (when.truthy && !val) return false
  if (when.falsy && Boolean(val)) return false

  return true
}

const MAX_TREE_DEPTH = 24

const sanitizeCondition = (raw: unknown): StateCondition | undefined => {
  if (!isPlainObject(raw) || typeof raw.state !== "string" || !raw.state.trim()) return undefined
  const cond: StateCondition = { state: raw.state.trim() }

  if ("eq" in raw) cond.eq = raw.eq
  if ("neq" in raw) cond.neq = raw.neq
  if (Array.isArray(raw.in)) cond.in = raw.in
  if (raw.truthy === true) cond.truthy = true
  if (raw.falsy === true) cond.falsy = true

  return cond
}

/** Validates and normalizes an untrusted JSON object into a safe ViewNode tree (bounded depth). */
export function sanitizeViewNode(raw: unknown, depth = 0): ViewNode | null {
  if (depth > MAX_TREE_DEPTH || !isPlainObject(raw)) return null
  if (typeof raw.type !== "string" || !raw.type.trim()) return null

  const node: ViewNode = { type: raw.type.trim() }

  if (isPlainObject(raw.props) && Object.keys(raw.props).length > 0) {
    const cleanProps: Record<string, unknown> = {}

    for (const [k, v] of Object.entries(raw.props)) {
      if (!FORBIDDEN_KEYS.has(k)) cleanProps[k] = v
    }
    if (Object.keys(cleanProps).length > 0) node.props = cleanProps
  }

  if (Array.isArray(raw.children)) {
    const children = raw.children.map((c) => sanitizeViewNode(c, depth + 1)).filter((c): c is ViewNode => c !== null)

    if (children.length > 0) node.children = children
  }

  const when = sanitizeCondition(raw.when)

  if (when) node.when = when

  return node
}

/** Collects every unique view `type` string referenced anywhere in a ViewNode tree. */
export function collectViewTypes(node: ViewNode | undefined, out = new Set<string>()): Set<string> {
  if (!node) return out
  out.add(node.type)
  for (const child of node.children ?? []) collectViewTypes(child, out)

  return out
}

/** Returns unknown view type names referenced in a ViewNode tree against known stdlib + custom types. */
export function unknownViewTypes(node: ViewNode | undefined, customTypes: ReadonlySet<string>): string[] {
  const unknown: string[] = []

  for (const type of collectViewTypes(node)) {
    if (!STDLIB_MAP.has(type) && !customTypes.has(type)) unknown.push(type)
  }

  return unknown
}

/** Extracts plain markdown text from a sticky-note widget's ViewNode (for inline double-click editing). */
export function extractNoteMarkdown(view: ViewNode | undefined): string {
  if (!view) return ""
  if (view.type === "Markdown" || view.type === "Text") {
    return typeof view.props?.content === "string" ? view.props.content : ""
  }
  for (const child of view.children ?? []) {
    const found = extractNoteMarkdown(child)

    if (found) return found
  }

  return ""
}

/** Produces a clean Markdown ViewNode for a sticky note. */
export function noteView(content: string): ViewNode {
  return { type: "Markdown", props: { content } }
}

/** Checks whether a widget's view is a gallery-style primary exhibit (rendered with a quiet floating caption above it). */
export function usesGalleryCaption(view: ViewNode | undefined, chrome: WidgetChrome): boolean {
  if (chrome !== "sheet" || !view) return false

  return (
    view.type === "Diff" ||
    view.type === "Table" ||
    view.type === "Contrast" ||
    view.type === "Sequence" ||
    view.type === "Image" ||
    view.type === "Html" ||
    view.type === "Code" ||
    view.type === "BarList" ||
    view.type.startsWith("custom/")
  )
}

/** Checks whether a widget has an inspectable multi-part or dense exhibit worth opening in the Loupe modal. */
export function canInspectView(view: ViewNode | undefined, chrome: WidgetChrome): boolean {
  return chrome === "sheet" && Boolean(view) && view?.type !== "Topic" && view?.type !== "Pill"
}

const snap20 = (n: number) => Math.max(40, Math.ceil(n / 20) * 20)

/** Estimates comfortable widget dimensions from a declarative ViewNode tree (used when w <= 0 or h <= 0). */
export function estimateViewSize(view: ViewNode | undefined, chrome: WidgetChrome, title = ""): { w: number; h: number } {
  if (chrome === "frame") return { w: 480, h: 320 }
  if (!view) return { w: 260, h: 120 }

  const meta = STDLIB_MAP.get(view.type)
  const props = view.props ?? {}

  if (view.type === "Heading") {
    const t = typeof props.title === "string" ? props.title : title
    const s = typeof props.subtitle === "string" ? props.subtitle : ""
    const w = snap20(Math.max(360, Math.min(920, Math.max(t.length * 10, s.length * 6.5) + 40)))

    return { w, h: s ? 60 : 40 }
  }
  if (view.type === "Pill") {
    const label = typeof props.label === "string" ? props.label : title
    const tag = typeof props.tag === "string" ? props.tag : ""

    return { w: snap20(Math.max(120, Math.min(300, (label.length + tag.length) * 7.5 + 56))), h: 40 }
  }
  if (view.type === "Topic") {
    const sub = typeof props.subtitle === "string" ? props.subtitle : ""

    return { w: 260, h: sub ? 120 : 100 }
  }
  if (view.type === "Markdown" || view.type === "Text") {
    const text = typeof props.content === "string" ? props.content : ""
    const w = chrome === "note" ? 260 : 300
    const lines = text.split("\n").reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / 34)), 0)

    return { w, h: snap20(Math.max(100, Math.min(340, 56 + lines * 18))) }
  }
  if (view.type === "Diff") {
    const diff = typeof props.diff === "string" ? props.diff : ""
    const lines = diff ? diff.split("\n").length : 8

    return { w: 520, h: snap20(Math.max(180, Math.min(400, 44 + lines * 18))) }
  }
  if (view.type === "Table") {
    const rows = Array.isArray(props.rows)
      ? props.rows.length
      : typeof props.markdown === "string"
        ? Math.max(1, props.markdown.trim().split("\n").length - 2)
        : 4

    return { w: 480, h: snap20(Math.max(140, Math.min(340, 52 + rows * 30))) }
  }
  if (view.type === "BarList") {
    const count = Array.isArray(props.items) ? props.items.length : 4

    return { w: 460, h: snap20(Math.max(120, Math.min(320, 32 + count * 28))) }
  }
  if (view.type === "KeyValue") {
    const count = Array.isArray(props.items) ? props.items.length : 4

    return { w: 320, h: snap20(Math.max(120, Math.min(300, 28 + count * 28))) }
  }
  if (view.type === "Code") {
    const code = typeof props.code === "string" ? props.code : ""
    const lines = code ? code.split("\n").length : 6

    return { w: 420, h: snap20(Math.max(140, Math.min(340, 36 + lines * 18))) }
  }
  if (view.type === "Stack" || view.type === "Grid" || view.type === "Split" || view.type === "Tabs") {
    const childCount = view.children?.length ?? 0

    if (view.type === "Grid") {
      const cols = typeof props.cols === "number" && props.cols > 0 ? Math.min(6, props.cols) : 2
      const rows = Math.max(1, Math.ceil(childCount / cols))

      return { w: snap20(Math.min(680, cols * 200 + 40)), h: snap20(Math.max(140, Math.min(420, rows * 110 + 40))) }
    }
    if (view.type === "Stack" && props.direction === "row") {
      return { w: snap20(Math.max(360, Math.min(720, childCount * 180 + 40))), h: 160 }
    }

    return { w: meta?.defaultSize.w ?? 420, h: snap20(Math.max(160, Math.min(440, 60 + childCount * 80))) }
  }

  return meta ? { ...meta.defaultSize } : { w: 440, h: 260 }
}
