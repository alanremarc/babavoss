// Surface Composer — bird's-eye live surface inspector and composition viewer.
// Discovers every real surface declared in `baba.json` (or `.baba/surfaces/*`), excluding `composer` itself to avoid
// recursion, runs the chosen surface live inside a bird's-eye preview viewport, and receives quiet live React Fiber
// component-tree telemetry (`report_tree`) so both the person and authoring agents can inspect mounted frames, slots,
// kit primitives, and custom surface components.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { action, detail, surface, view, type Update } from "babavoss/core/index.ts"

export type PanelTab = "structure" | "surface" | "shell"
export type ViewportSize = "narrow" | "medium" | "wide"
export type PreviewMode = "inherit" | "light" | "dark"

export type TargetSurface = {
  id: string
  source: string
  description: string
  url: string
}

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
  target?: string
  targets: TargetSurface[]
  panelTab: PanelTab
  viewport: ViewportSize
  side: "left" | "right"
  previewMode: PreviewMode
  xray: boolean
  selectedNodeId?: string
  layoutFormula?: string
  treeSummary?: TreeSummary
  liveTree?: TreeSnapshotNode[]
  shellEvents: ShellEventEntry[]
  nextEventId: number
}

type Event = { kind: "targets"; targets: TargetSurface[] }
type Command = { kind: "watch-project" }

const defaultModel = (): Model => ({
  targets: [],
  panelTab: "structure",
  viewport: "wide",
  side: "left",
  previewMode: "inherit",
  xray: false,
  shellEvents: [],
  nextEventId: 1,
})

const selectTarget = action({
  name: "select_target",
  description: "choose which real project surface to preview and inspect",
  subject: {},
  inputs: { target: { type: "string", kind: "line" } },
  update: (m: Model, { target }): Update<Model, never> => {
    if (!m.targets.some((t) => t.id === target)) {
      const names = m.targets.map((t) => t.id).join(", ") || "none"

      return { refused: `unknown surface "${target}"; available: ${names}` }
    }

    return {
      model: { ...m, target, selectedNodeId: undefined, layoutFormula: undefined, liveTree: undefined, treeSummary: undefined },
    }
  },
})

const setPreview = action({
  name: "set_preview",
  description: "adjust bird's-eye preview controls (viewport, side, previewMode, xray, panelTab) without mutating the target surface",
  subject: {},
  inputs: {
    name: { type: "string", choices: ["viewport", "side", "previewMode", "xray", "panelTab"] },
    value: { type: "string", kind: "line" },
  },
  update: (m: Model, { name, value }): Update<Model, never> => {
    if (name === "viewport") {
      if (value !== "narrow" && value !== "medium" && value !== "wide") return { refused: "viewport must be narrow, medium, or wide" }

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
    if (name === "xray") return { model: { ...m, xray: value === "true" } }
    if (name === "panelTab") {
      if (value !== "structure" && value !== "surface" && value !== "shell") return { refused: "panelTab must be structure, surface, or shell" }

      return { model: { ...m, panelTab: value } }
    }

    return { refused: `unknown preview option "${name}"` }
  },
})

const selectNode = action({
  name: "select_node",
  description: "select a mounted component node by id to highlight it in the bird's-eye preview",
  quiet: true,
  subject: {},
  inputs: { nodeId: { type: "string", kind: "line" } },
  update: (m: Model, { nodeId }): Update<Model, never> => ({
    model: { ...m, selectedNodeId: nodeId.trim() || undefined },
  }),
})

const reportTree = action({
  name: "report_tree",
  description: "records the live mounted React component tree (frames, slots, kit, and custom components) inspected from the target surface",
  quiet: true,
  subject: {},
  inputs: {
    formula: "string",
    summaryJson: "string",
    treeJson: "string",
  },
  update: (m: Model, { formula, summaryJson, treeJson }): Update<Model, never> => {
    try {
      const summary = JSON.parse(summaryJson) as TreeSummary
      const tree = JSON.parse(treeJson) as TreeSnapshotNode[]

      if (!summary || !Array.isArray(tree)) return { refused: "invalid tree telemetry payload" }

      return { model: { ...m, layoutFormula: formula, treeSummary: summary, liveTree: tree } }
    } catch {
      return { refused: "tree telemetry must be valid JSON" }
    }
  },
})

const recordShellEvent = action({
  name: "record_shell_event",
  description: "records a Shell API preview event (notify, confirm, modal) observed during inspection",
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

const pages = view<Model, never>([selectTarget, setPreview, selectNode, reportTree, recordShellEvent], {
  "/": (m) => ({
    title: "Composer",
    ...(m.target && { target: m.target }),
    targets: m.targets,
    panelTab: m.panelTab,
    viewport: m.viewport,
    side: m.side,
    previewMode: m.previewMode,
    xray: m.xray,
    ...(m.layoutFormula && { layoutFormula: m.layoutFormula }),
    ...(m.selectedNodeId && { selectedNodeId: m.selectedNodeId }),
    ...(m.treeSummary && { treeSummary: m.treeSummary }),
    shellEvents: detail(m.shellEvents),
    tree: detail({ at: "/tree" }),
    select_target: selectTarget.bind({}),
    set_preview: setPreview.bind({}),
    select_node: selectNode.bind({}),
    report_tree: reportTree.bind({}),
    record_shell_event: recordShellEvent.bind({}),
  }),
  "/tree": (m) => ({
    ...(m.target && { target: m.target }),
    viewport: m.viewport,
    ...(m.layoutFormula && { layoutFormula: m.layoutFormula }),
    ...(m.selectedNodeId && { selectedNodeId: m.selectedNodeId }),
    summary: m.treeSummary ?? { total: 0, frames: 0, slots: 0, kit: 0, custom: 0, customNames: [] },
    nodes: m.liveTree ?? [],
  }),
})

function readPackageDescription(dir: string): string {
  const pkgFile = join(dir, "package.json")

  if (!existsSync(pkgFile)) return ""
  try {
    const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as { description?: string; baba?: { description?: string } }

    return pkg.baba?.description ?? pkg.description ?? ""
  } catch {
    return ""
  }
}

/** Discovers every real surface in the project (`baba.json` or `.baba/surfaces/*`), excluding `composer` to avoid recursion. */
export function discoverProjectSurfaces(projectRoot: string): TargetSurface[] {
  const manifestPath = join(projectRoot, "baba.json")
  const found = new Map<string, TargetSurface>()

  if (existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as { surfaces?: Record<string, string | { source: string; description?: string }> }

      for (const [name, spec] of Object.entries(parsed.surfaces ?? {})) {
        if (name === "composer") continue
        const source = typeof spec === "string" ? spec : spec.source
        const dir = resolve(projectRoot, source)
        const description = (typeof spec === "object" && spec.description) || readPackageDescription(dir)

        found.set(name, { id: name, source, description, url: `/_s/${name}/` })
      }
    } catch {}
  }

  const localDir = join(projectRoot, ".baba/surfaces")

  if (existsSync(localDir)) {
    try {
      for (const entry of readdirSync(localDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === "composer" || found.has(entry.name)) continue
        const dir = join(localDir, entry.name)

        if (!existsSync(join(dir, "src/serve.ts")) && !existsSync(join(dir, "src/surface.ts"))) continue
        found.set(entry.name, {
          id: entry.name,
          source: `./.baba/surfaces/${entry.name}`,
          description: readPackageDescription(dir),
          url: `/_s/${entry.name}/`,
        })
      }
    } catch {}
  }

  return [...found.values()].sort((a, b) => a.id.localeCompare(b.id))
}

export default surface<Model, Event, Command>({
  description:
    "Bird's-eye Surface Inspector & Live Preview: pick any surface in the project, run it live at 420px/720px/full width with X-Ray layout outlines, inspect its real mounted React component tree (frames, slots, kit, and custom components), view its live actions/facts, and test shell modals and notifications. Use when inspecting or composing a project's surfaces.",
  init: defaultModel,
  restore: (saved) => {
    const s = saved as Partial<Model> | undefined
    const d = defaultModel()

    if (!s || typeof s !== "object") return d

    const viewport = s.viewport === "narrow" || s.viewport === "medium" ? s.viewport : "wide"
    const side = s.side === "right" ? "right" : "left"
    const previewMode = s.previewMode === "light" || s.previewMode === "dark" ? s.previewMode : "inherit"
    const panelTab = s.panelTab === "surface" || s.panelTab === "shell" ? s.panelTab : "structure"

    return {
      ...d,
      ...(typeof s.target === "string" && s.target.trim() && { target: s.target.trim() }),
      panelTab,
      viewport,
      side,
      previewMode,
      xray: Boolean(s.xray),
    }
  },
  start: () => [{ kind: "watch-project" }],
  session: (c) => c.kind === "watch-project",
  update: (m, message) => {
    if (message.kind === "call") return pages.update(m, message)
    if (message.kind === "targets") {
      const target = m.target && message.targets.some((t) => t.id === m.target) ? m.target : message.targets[0]?.id

      return { model: { ...m, targets: message.targets, target }, quiet: true }
    }

    return { model: m }
  },
  view: pages.view,
  async run(_command, send, signal) {
    const projectRoot = dirname(Bun.fileURLToPath(new URL("../../../../baba.json", import.meta.url)))
    let last = ""
    const read = () => {
      const targets = discoverProjectSurfaces(projectRoot)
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
