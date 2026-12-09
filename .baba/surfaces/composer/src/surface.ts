// Surface Composer — an actual usable workbench for agents and humans to compose, run, and inspect real Baba Voss
// surfaces. Watches root `baba.json` to list every real surface (excluding itself to avoid recursion, while offering
// its own non-recursive `/sandbox` self-preview), hosts the live running surface inside a resizable viewport stage,
// and receives live React component tree telemetry (`quiet: true` `report_tree`) so agents can inspect mounted
// frames, slots, kit controls, and custom components at `/composer/tree`.
import { existsSync, readFileSync } from "node:fs"
import { action, detail, surface, view, type Update } from "babavoss/core/index.ts"
import {
  ADVANCED_FEATURES,
  CONTENT_LAYOUTS,
  contentOf,
  frameOf,
  FRAMES,
  HEADER_SPEC,
  SIDEBAR_LAYOUTS,
  sidebarOf,
  TOOLBAR_SPEC,
  type AdvancedFeatureId,
  type ContentId,
  type FrameId,
  type SidebarId,
  type SlotId,
} from "./recipes.ts"

export type PanelTab = "tree" | "compose" | "shell"
export type PreviewMode = "inherit" | "light" | "dark"

export type TreeSummary = {
  total: number
  frames: number
  slots: number
  kit: number
  custom: number
  customNames: string[]
}

export type TreeSnapshotNode = {
  id: string
  name: string
  kind: "frame" | "slot" | "kit" | "custom"
  props: Record<string, string | number | boolean>
  rect?: { x: number; y: number; width: number; height: number }
  children: TreeSnapshotNode[]
}

export type ShellEventEntry = {
  id: number
  kind: "notify" | "confirm" | "modal"
  source: string
  detail: string
  outcome?: string
}

export type Model = {
  target: string
  targets: string[]
  panelTab: PanelTab
  frame: FrameId
  sidebar: SidebarId
  content: ContentId
  features: Record<AdvancedFeatureId, boolean>
  headerDrill: boolean
  toolbarSelected: boolean
  viewport: "wide" | "narrow"
  side: "left" | "right"
  previewMode: PreviewMode
  focusedSlot: "frame" | SlotId
  selectedNodeId?: string
  treeSummary?: TreeSummary
  liveTree?: TreeSnapshotNode[]
  shellEvents: ShellEventEntry[]
  nextEventId: number
}

type Event = { kind: "targets"; targets: string[] }
type Command = { kind: "watch-manifest" }

const isFrame = (v: string): v is FrameId => FRAMES.some((f) => f.id === v)
const isSidebar = (v: string): v is SidebarId => SIDEBAR_LAYOUTS.some((s) => s.id === v)
const isContent = (v: string): v is ContentId => CONTENT_LAYOUTS.some((c) => c.id === v)
const isFeature = (v: string): v is AdvancedFeatureId => ADVANCED_FEATURES.some((f) => f.id === v)

const defaultModel = (): Model => ({
  target: "sandbox",
  targets: [],
  panelTab: "tree",
  frame: "split",
  sidebar: "tree",
  content: "stage",
  features: {
    sidebarTabs: true,
    fileMenu: true,
    nestedToolbar: true,
    contextMenu: true,
  },
  headerDrill: false,
  toolbarSelected: true,
  viewport: "wide",
  side: "left",
  previewMode: "inherit",
  focusedSlot: "content",
  shellEvents: [],
  nextEventId: 1,
})

export function formulaOf(m: Model): string {
  if (m.frame === "split") return `frame/split = sidebar/${m.sidebar} + header/bar + content/${m.content}`
  if (m.frame === "canvas") return `frame/canvas = content/stage + sidebar/${m.sidebar} + toolbar/floating`

  return `frame/sheet = header/bar + content/${m.content}`
}

const slotsOf = (m: Model): Record<string, string> => {
  if (m.frame === "split") return { sidebar: `sidebar/${m.sidebar}`, header: "header/bar", content: `content/${m.content}` }
  if (m.frame === "canvas") return { stage: "content/stage", panel: `sidebar/${m.sidebar}`, toolbar: "toolbar/floating" }

  return { header: "header/bar", content: `content/${m.content}` }
}

const availableTargets = (m: Model) => [
  { id: "sandbox", label: "Self (Advanced Sandbox)", url: "/_s/composer/sandbox", kind: "self" as const },
  ...m.targets.map((name) => ({ id: name, label: name, url: `/_s/${name}/`, kind: "surface" as const })),
]

const selectTarget = action({
  name: "select_target",
  description: "choose which live surface runs in the preview stage (sandbox or any project surface from baba.json)",
  subject: {},
  inputs: { target: { type: "string", kind: "line" } },
  update: (m: Model, { target }): Update<Model, never> => {
    const allowed = new Set(["sandbox", ...m.targets])

    if (!allowed.has(target)) return { refused: `unknown target "${target}"; available: ${[...allowed].join(", ")}` }

    return {
      model: { ...m, target, selectedNodeId: undefined, liveTree: undefined, treeSummary: undefined },
      notices: [{ text: `Previewing ${target === "sandbox" ? "Self (Advanced Sandbox)" : target}`, at: "/" }],
    }
  },
})

const setFrame = action({
  name: "set_frame",
  description: "pick the Layer 1 outer frame (split, canvas, or sheet) for the live sandbox blueprint",
  subject: {},
  inputs: { frame: { type: "string", choices: FRAMES.map((f) => f.id) } },
  update: (m: Model, { frame }): Update<Model, never> => {
    if (!isFrame(frame)) return { refused: `unknown frame "${frame}"` }

    const spec = frameOf(frame)
    const focusedSlot = m.focusedSlot === "frame" || spec.slots.includes(m.focusedSlot) ? m.focusedSlot : spec.slots[0]!

    return { model: { ...m, frame, focusedSlot } }
  },
})

const setSlot = action({
  name: "set_slot",
  description: "fill a Layer 2 slot (sidebar, panel, or content) with a layout from its namespace",
  subject: {},
  inputs: {
    slot: { type: "string", choices: ["sidebar", "panel", "content"] },
    layout: { type: "string", kind: "line" },
  },
  update: (m: Model, { slot, layout }): Update<Model, never> => {
    if (slot === "sidebar" || slot === "panel") {
      if (!isSidebar(layout)) return { refused: `sidebar layout must be one of ${SIDEBAR_LAYOUTS.map((s) => s.id).join(", ")}` }

      return { model: { ...m, sidebar: layout, focusedSlot: m.frame === "canvas" ? "panel" : "sidebar" } }
    }
    if (slot === "content") {
      if (!isContent(layout)) return { refused: `content layout must be one of ${CONTENT_LAYOUTS.map((c) => c.id).join(", ")}` }

      return { model: { ...m, content: layout, focusedSlot: "content" } }
    }

    return { refused: `slot "${slot}" has a fixed layout` }
  },
})

const setFeature = action({
  name: "set_feature",
  description: "toggle an advanced layout feature (sidebarTabs, fileMenu, nestedToolbar, contextMenu) in the live sandbox",
  subject: {},
  inputs: {
    feature: { type: "string", choices: ADVANCED_FEATURES.map((f) => f.id) },
    enabled: "boolean",
  },
  update: (m: Model, { feature, enabled }): Update<Model, never> => {
    if (!isFeature(feature)) return { refused: `unknown feature "${feature}"` }

    return { model: { ...m, features: { ...m.features, [feature]: enabled } } }
  },
})

const setOption = action({
  name: "set_option",
  description: "adjust viewport width, preview side, preview mode, panel tab, header drill-down, toolbar selection, or focused slot",
  subject: {},
  inputs: {
    name: { type: "string", choices: ["viewport", "side", "previewMode", "panelTab", "headerDrill", "toolbarSelected", "focusedSlot"] },
    value: { type: "string", kind: "line" },
  },
  update: (m: Model, { name, value }): Update<Model, never> => {
    if (name === "viewport") {
      if (value !== "wide" && value !== "narrow") return { refused: "viewport must be wide or narrow" }

      return { model: { ...m, viewport: value } }
    }
    if (name === "side") {
      if (value !== "left" && value !== "right") return { refused: "side must be left or right" }

      return { model: { ...m, side: value } }
    }
    if (name === "previewMode") {
      if (value !== "inherit" && value !== "light" && value !== "dark") return { refused: "previewMode must be inherit, light, or dark" }

      return { model: { ...m, previewMode: value } }
    }
    if (name === "panelTab") {
      if (value !== "tree" && value !== "compose" && value !== "shell") return { refused: "panelTab must be tree, compose, or shell" }

      return { model: { ...m, panelTab: value } }
    }
    if (name === "headerDrill") return { model: { ...m, headerDrill: value === "true" } }
    if (name === "toolbarSelected") return { model: { ...m, toolbarSelected: value === "true" } }
    if (name === "focusedSlot") {
      const valid: readonly string[] = ["frame", ...frameOf(m.frame).slots]

      if (!valid.includes(value)) return { refused: `focusedSlot for ${m.frame} must be one of ${valid.join(", ")}` }

      return { model: { ...m, focusedSlot: value as Model["focusedSlot"] } }
    }

    return { refused: `unknown option "${name}"` }
  },
})

const selectNode = action({
  name: "select_node",
  description: "select a mounted component node by id to highlight it in the live surface preview",
  quiet: true,
  subject: {},
  inputs: { nodeId: { type: "string", kind: "line" } },
  update: (m: Model, { nodeId }): Update<Model, never> => ({
    model: { ...m, selectedNodeId: nodeId.trim() || undefined },
  }),
})

const reportTree = action({
  name: "report_tree",
  description: "records the live React component tree (frames, slots, kit, and custom components) inspected from the running iframe",
  quiet: true,
  subject: {},
  inputs: {
    summaryJson: "string",
    treeJson: "string",
  },
  update: (m: Model, { summaryJson, treeJson }): Update<Model, never> => {
    try {
      const summary = JSON.parse(summaryJson) as TreeSummary
      const tree = JSON.parse(treeJson) as TreeSnapshotNode[]

      if (!summary || !Array.isArray(tree)) return { refused: "invalid tree telemetry payload" }

      return { model: { ...m, treeSummary: summary, liveTree: tree } }
    } catch {
      return { refused: "tree telemetry must be valid JSON" }
    }
  },
})

const recordShellEvent = action({
  name: "record_shell_event",
  description: "records a Shell API preview event (notify, confirm, modal) triggered from Composer or the live preview surface",
  quiet: true,
  subject: {},
  inputs: {
    kind: { type: "string", choices: ["notify", "confirm", "modal"] },
    source: { type: "string", kind: "line" },
    detail: { type: "string", kind: "line" },
    outcome: { type: "string", kind: "line" },
  },
  update: (m: Model, { kind, source, detail: text, outcome }): Update<Model, never> => {
    const entry: ShellEventEntry = {
      id: m.nextEventId,
      kind: kind as ShellEventEntry["kind"],
      source,
      detail: text,
      ...(outcome.trim() && { outcome: outcome.trim() }),
    }

    return { model: { ...m, nextEventId: m.nextEventId + 1, shellEvents: [entry, ...m.shellEvents].slice(0, 20) } }
  },
})

const pages = view<Model, never>([selectTarget, setFrame, setSlot, setFeature, setOption, selectNode, reportTree, recordShellEvent], {
  "/": (m) => ({
    title: "Surface Composer",
    target: m.target,
    targets: availableTargets(m),
    panelTab: m.panelTab,
    formula: formulaOf(m),
    frame: m.frame,
    sidebar: m.sidebar,
    content: m.content,
    slots: slotsOf(m),
    features: m.features,
    viewport: m.viewport,
    side: m.side,
    previewMode: m.previewMode,
    headerDrill: m.headerDrill,
    toolbarSelected: m.toolbarSelected,
    focusedSlot: m.focusedSlot,
    ...(m.selectedNodeId && { selectedNodeId: m.selectedNodeId }),
    ...(m.treeSummary && { treeSummary: m.treeSummary }),
    shellEvents: detail(m.shellEvents),
    tree: detail({ at: "/tree" }),
    catalogue: detail({ at: "/catalogue" }),
    select_target: selectTarget.bind({}),
    set_frame: setFrame.bind({}),
    set_slot: setSlot.bind({}),
    set_feature: setFeature.bind({}),
    set_option: setOption.bind({}),
    select_node: selectNode.bind({}),
    report_tree: reportTree.bind({}),
    record_shell_event: recordShellEvent.bind({}),
  }),
  "/sandbox": (m) => ({
    title: "Composer Sandbox",
    frame: m.frame,
    sidebar: m.sidebar,
    content: m.content,
    features: m.features,
    headerDrill: m.headerDrill,
    toolbarSelected: m.toolbarSelected,
    side: m.side,
    set_option: setOption.bind({}),
    set_feature: setFeature.bind({}),
  }),
  "/tree": (m) => ({
    target: m.target,
    viewport: m.viewport,
    ...(m.selectedNodeId && { selectedNodeId: m.selectedNodeId }),
    summary: m.treeSummary ?? { total: 0, frames: 0, slots: 0, kit: 0, custom: 0, customNames: [] },
    nodes: m.liveTree ?? [],
  }),
  "/catalogue": () => ({
    frames: FRAMES.map((f) => ({ ...f, slots: [...f.slots] })),
    sidebar: SIDEBAR_LAYOUTS.map((s) => ({ ...s })),
    content: CONTENT_LAYOUTS.map((c) => ({ ...c })),
    advanced: ADVANCED_FEATURES.map((a) => ({ ...a })),
    header: { ...HEADER_SPEC },
    toolbar: { ...TOOLBAR_SPEC },
  }),
})

/** Reads declared surface names from project root `baba.json`, excluding `composer` to avoid recursion. */
export function discoverManifestTargets(manifestPath: string): string[] {
  if (!existsSync(manifestPath)) return []
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as { surfaces?: Record<string, unknown> }

    if (!parsed.surfaces || typeof parsed.surfaces !== "object") return []

    return Object.keys(parsed.surfaces)
      .filter((name) => name !== "composer")
      .sort()
  } catch {
    return []
  }
}

export default surface<Model, Event, Command>({
  description:
    "Live Surface Composer & Component Tree Inspector: run any project surface (or a non-recursive self-preview sandbox with multi-tab sidebars, nested toolbars, file/context menus, modals, and notifications), inspect its real React component tree (frames, slots, kit, and custom components), and verify layouts at 420px sidekick width. Use when designing, composing, or inspecting a surface.",
  init: defaultModel,
  restore: (saved) => {
    const s = saved as Partial<Model> | undefined
    const d = defaultModel()

    if (!s || typeof s !== "object") return d

    const frame = typeof s.frame === "string" && isFrame(s.frame) ? s.frame : d.frame
    const sidebar = typeof s.sidebar === "string" && isSidebar(s.sidebar) ? s.sidebar : d.sidebar
    const content = typeof s.content === "string" && isContent(s.content) ? s.content : d.content
    const viewport = s.viewport === "narrow" ? "narrow" : "wide"
    const side = s.side === "right" ? "right" : "left"
    const previewMode = s.previewMode === "light" || s.previewMode === "dark" ? s.previewMode : "inherit"
    const panelTab = s.panelTab === "compose" || s.panelTab === "shell" ? s.panelTab : "tree"
    const spec = frameOf(frame)
    const focusedSlot = s.focusedSlot === "frame" || (typeof s.focusedSlot === "string" && spec.slots.includes(s.focusedSlot as SlotId)) ? (s.focusedSlot as Model["focusedSlot"]) : spec.slots[0]!
    const f = (s.features ?? {}) as Partial<Record<AdvancedFeatureId, boolean>>

    return {
      ...d,
      target: typeof s.target === "string" && s.target.trim() ? s.target : "sandbox",
      panelTab,
      frame,
      sidebar,
      content,
      features: {
        sidebarTabs: f.sidebarTabs !== false,
        fileMenu: f.fileMenu !== false,
        nestedToolbar: f.nestedToolbar !== false,
        contextMenu: f.contextMenu !== false,
      },
      headerDrill: Boolean(s.headerDrill),
      toolbarSelected: s.toolbarSelected !== false,
      viewport,
      side,
      previewMode,
      focusedSlot,
    }
  },
  start: () => [{ kind: "watch-manifest" }],
  session: (c) => c.kind === "watch-manifest",
  update: (m, message) => {
    if (message.kind === "call") return pages.update(m, message)
    if (message.kind === "targets") {
      const nextTarget = message.targets.includes(m.target) ? m.target : "sandbox"

      return { model: { ...m, targets: message.targets, target: nextTarget }, quiet: true }
    }

    return { model: m }
  },
  view: pages.view,
  async run(_command, send, signal) {
    const manifestPath = Bun.fileURLToPath(new URL("../../../../baba.json", import.meta.url))
    let last = ""
    const read = () => {
      const targets = discoverManifestTargets(manifestPath)
      const serialized = JSON.stringify(targets)

      if (serialized === last) return
      last = serialized
      send({ kind: "targets", targets })
    }

    await new Promise<void>((done) => {
      if (signal.aborted) return done()
      read()
      const timer = setInterval(read, 1500)

      signal.addEventListener(
        "abort",
        () => {
          clearInterval(timer)
          done()
        },
        { once: true },
      )
    })
  },
  failed: () => ({ kind: "targets", targets: [] }),
})

export { contentOf, frameOf, sidebarOf }
