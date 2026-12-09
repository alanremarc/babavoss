// Built-in Author surface — the shell's sole built-in surface for creating, deleting, and inspecting project surfaces.
// Lists every real surface in the project (`baba.json` or `.baba/surfaces/*`) excluding itself (`author`) to prevent
// recursion, runs the selected surface live in a bird's-eye preview viewport with X-Ray layout outlines and React Fiber
// component-tree telemetry (`/tree`), and provides `create` and `delete` actions to scaffold or remove surfaces directly.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { basename, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { action, detail, surface, view, type Update } from "../../../core/index.ts"
import { MANIFEST_FILE } from "../../../core/manifest.ts"
import { NAME, RESERVED, SURFACES_DIR } from "../../../core/provision.ts"

export type PanelTab = "structure" | "surface" | "shell"
export type ViewportSize = "narrow" | "medium" | "wide"
export type PreviewMode = "inherit" | "light" | "dark"

export type TargetSurface = {
  id: string
  source: string
  description: string
  url: string
  local: boolean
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
  busy?: string
  selectedNodeId?: string
  layoutFormula?: string
  treeSummary?: TreeSummary
  liveTree?: TreeSnapshotNode[]
  shellEvents: ShellEventEntry[]
  nextEventId: number
}

export type Event =
  | { kind: "targets"; targets: TargetSurface[] }
  | { kind: "created"; name: string; targets: TargetSurface[] }
  | { kind: "deleted"; name: string; removedFiles: boolean; targets: TargetSurface[] }
  | { kind: "failed"; why: string }

export type Command =
  | { kind: "watch-project" }
  | { kind: "create"; name: string; description: string }
  | { kind: "delete"; name: string }

const TEMPLATE = fileURLToPath(new URL("../../../../template", import.meta.url))
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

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

function isInsideLocalSurfaces(projectRoot: string, dir: string): boolean {
  const localRoot = resolve(projectRoot, ".baba", SURFACES_DIR)
  const resolved = resolve(dir)

  return resolved.startsWith(localRoot + sep)
}

/** Discovers every real surface in the project (`baba.json` or `.baba/surfaces/*`), excluding `author` to avoid recursion. */
export function discoverProjectSurfaces(projectRoot: string): TargetSurface[] {
  const manifestPath = join(projectRoot, MANIFEST_FILE)
  const found = new Map<string, TargetSurface>()

  if (existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as { surfaces?: Record<string, string | { source: string; description?: string }> }

      for (const [name, spec] of Object.entries(parsed.surfaces ?? {})) {
        if (name === "author" || RESERVED.includes(name)) continue
        const source = typeof spec === "string" ? spec : spec.source
        const dir = resolve(projectRoot, source)
        const description = (typeof spec === "object" && spec.description) || readPackageDescription(dir)

        found.set(name, {
          id: name,
          source,
          description,
          url: `/_s/${name}/`,
          local: isInsideLocalSurfaces(projectRoot, dir),
        })
      }
    } catch {}
  }

  const localDir = join(projectRoot, ".baba", SURFACES_DIR)

  if (existsSync(localDir)) {
    try {
      for (const entry of readdirSync(localDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === "author" || RESERVED.includes(entry.name) || found.has(entry.name)) continue
        const dir = join(localDir, entry.name)

        if (!existsSync(join(dir, "src/serve.ts")) && !existsSync(join(dir, "src/surface.ts"))) continue
        found.set(entry.name, {
          id: entry.name,
          source: `./.baba/${SURFACES_DIR}/${entry.name}`,
          description: readPackageDescription(dir),
          url: `/_s/${entry.name}/`,
          local: true,
        })
      }
    } catch {}
  }

  return [...found.values()].sort((a, b) => a.id.localeCompare(b.id))
}

/** Validates a new surface name against kebab-case and reserved rules; returns an error reason or undefined. */
export function validateSurfaceName(name: string): string | undefined {
  if (!name || !NAME.test(name) || RESERVED.includes(name)) {
    return `a surface's name must be lowercase kebab-case (e.g. month-close), and not ${RESERVED.join(", ")}`
  }

  return undefined
}

/** Scaffolds a new standalone surface package under `.baba/surfaces/<name>/` and registers it in root `baba.json`. */
export function createProjectSurface(projectRoot: string, name: string, description = ""): { dir: string; targets: TargetSurface[] } {
  const invalid = validateSurfaceName(name)

  if (invalid) throw new Error(invalid)

  const surfacesDir = join(projectRoot, ".baba", SURFACES_DIR)
  const dir = join(surfacesDir, name)

  if (existsSync(dir)) throw new Error(`surface "${name}" already exists at .baba/${SURFACES_DIR}/${name}`)

  const manifestPath = join(projectRoot, MANIFEST_FILE)
  let manifest: Record<string, unknown> = {}

  if (existsSync(manifestPath)) {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>
    const existing = (manifest.surfaces ?? {}) as Record<string, unknown>

    if (name in existing) throw new Error(`surface "${name}" is already declared in ${MANIFEST_FILE}`)
  }

  mkdirSync(surfacesDir, { recursive: true })
  cpSync(TEMPLATE, dir, { recursive: true, filter: (from) => !basename(from).startsWith(".") })

  const trimmed = description.trim()
  const pkgFile = join(dir, "package.json")

  if (existsSync(pkgFile)) {
    const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as Record<string, unknown>

    pkg.name = name
    if (trimmed) {
      pkg.description = trimmed
      const babaMeta = (pkg.baba && typeof pkg.baba === "object" ? pkg.baba : {}) as Record<string, unknown>

      pkg.baba = { ...babaMeta, description: trimmed }
    }
    writeFileSync(pkgFile, json(pkg))
  }

  const surfaceFile = join(dir, "src/surface.ts")

  if (trimmed && existsSync(surfaceFile)) {
    const code = readFileSync(surfaceFile, "utf8")
    const updated = code.replace(/description:\s*"[^"]*"/, `description: ${JSON.stringify(trimmed)}`)

    if (updated !== code) writeFileSync(surfaceFile, updated)
  }

  const currentSurfaces =
    manifest.surfaces && typeof manifest.surfaces === "object" && !Array.isArray(manifest.surfaces)
      ? ({ ...(manifest.surfaces as Record<string, unknown>) } as Record<string, unknown>)
      : {}

  currentSurfaces[name] = `./.baba/${SURFACES_DIR}/${name}`
  writeFileSync(manifestPath, json({ ...manifest, surfaces: currentSurfaces }))

  return { dir, targets: discoverProjectSurfaces(projectRoot) }
}

/** Unregisters `<name>` from `baba.json` and deletes `.baba/surfaces/<name>/` if it lives inside the project. */
export function deleteProjectSurface(projectRoot: string, name: string): { removedFiles: boolean; targets: TargetSurface[] } {
  if (name === "author" || RESERVED.includes(name)) throw new Error(`cannot delete built-in or reserved surface "${name}"`)

  const existing = discoverProjectSurfaces(projectRoot).find((t) => t.id === name)

  if (!existing) throw new Error(`unknown surface "${name}"`)

  const manifestPath = join(projectRoot, MANIFEST_FILE)

  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>

    if (manifest.surfaces && typeof manifest.surfaces === "object" && !Array.isArray(manifest.surfaces)) {
      const next = { ...(manifest.surfaces as Record<string, unknown>) }

      delete next[name]
      writeFileSync(manifestPath, json({ ...manifest, surfaces: next }))
    }
  }

  const targetDir = resolve(projectRoot, existing.source)
  let removedFiles = false

  if (isInsideLocalSurfaces(projectRoot, targetDir) && existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true })
    removedFiles = true
  }

  return { removedFiles, targets: discoverProjectSurfaces(projectRoot) }
}

const defaultModel = (projectRoot?: string): Model => {
  const targets = projectRoot ? discoverProjectSurfaces(projectRoot) : []

  return {
    ...(targets[0] && { target: targets[0].id }),
    targets,
    panelTab: "structure",
    viewport: "wide",
    side: "left",
    previewMode: "inherit",
    xray: false,
    shellEvents: [],
    nextEventId: 1,
  }
}

const createSurface = action({
  name: "create",
  description: "scaffold a new standalone surface package in .baba/surfaces/NAME and register it in baba.json",
  subject: {},
  inputs: {
    name: { type: "string", kind: "line" },
    description: { type: "string", kind: "line" },
  },
  update: (m: Model, { name, description }): Update<Model, Command> => {
    const clean = name.trim()
    const invalid = validateSurfaceName(clean)

    if (invalid) return { refused: invalid }
    if (m.busy) return { refused: `busy (${m.busy}); wait a moment` }
    if (m.targets.some((t) => t.id === clean)) return { refused: `surface "${clean}" already exists` }

    return {
      model: { ...m, busy: `creating ${clean}` },
      commands: [{ kind: "create", name: clean, description: description.trim() }],
    }
  },
})

const deleteSurface = action({
  name: "delete",
  description: "remove a surface from baba.json and delete its local .baba/surfaces/NAME folder (external paths are only unregistered)",
  subject: {},
  inputs: {
    name: { type: "string", kind: "line" },
  },
  update: (m: Model, { name }): Update<Model, Command> => {
    const clean = name.trim()

    if (clean === "author" || RESERVED.includes(clean)) return { refused: `cannot delete built-in or reserved surface "${clean}"` }
    if (m.busy) return { refused: `busy (${m.busy}); wait a moment` }
    if (!m.targets.some((t) => t.id === clean)) {
      const names = m.targets.map((t) => t.id).join(", ") || "none"

      return { refused: `unknown surface "${clean}"; available: ${names}` }
    }

    return {
      model: { ...m, busy: `deleting ${clean}` },
      commands: [{ kind: "delete", name: clean }],
    }
  },
})

const selectTarget = action({
  name: "select_target",
  description: "choose which real project surface to preview and inspect",
  subject: {},
  inputs: { target: { type: "string", kind: "line" } },
  update: (m: Model, { target }): Update<Model, Command> => {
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
  update: (m: Model, { name, value }): Update<Model, Command> => {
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
  update: (m: Model, { nodeId }): Update<Model, Command> => ({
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
  update: (m: Model, { formula, summaryJson, treeJson }): Update<Model, Command> => {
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
  update: (m: Model, { kind, source, detail: text, outcome }): Update<Model, Command> => {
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

const pages = view<Model, Command>([createSurface, deleteSurface, selectTarget, setPreview, selectNode, reportTree, recordShellEvent], {
  "/": (m) => ({
    title: "Author",
    ...(m.target && { target: m.target }),
    ...(m.busy && { busy: m.busy }),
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
    create: createSurface.bind({}),
    ...(m.targets.length > 0 && { delete: deleteSurface.bind({}) }),
    ...(m.targets.length > 0 && { select_target: selectTarget.bind({}) }),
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

/** Creates the built-in Author surface scoped to `projectRoot` (defaults to current working directory). */
export function author(projectRoot?: string) {
  const root = () => projectRoot ?? process.cwd()

  return surface<Model, Event, Command>({
    description:
      "Author and inspect this project's surfaces: create new surfaces, delete surfaces, preview any surface live at 420px/720px/full width with X-Ray outlines, and inspect its live React component tree and handles. Use when creating, deleting, or inspecting surfaces.",
    init: () => defaultModel(projectRoot),
    restore: (saved) => {
      const s = saved as Partial<Model> | undefined
      const d = defaultModel(projectRoot)

      if (!s || typeof s !== "object") return d

      const viewport = s.viewport === "narrow" || s.viewport === "medium" ? s.viewport : "wide"
      const side = s.side === "right" ? "right" : "left"
      const previewMode = s.previewMode === "light" || s.previewMode === "dark" ? s.previewMode : "inherit"
      const panelTab = s.panelTab === "surface" || s.panelTab === "shell" ? s.panelTab : "structure"
      const savedTarget = typeof s.target === "string" && s.target.trim() ? s.target.trim() : undefined

      return {
        ...d,
        ...(savedTarget && (!d.targets.length || d.targets.some((t) => t.id === savedTarget)) ? { target: savedTarget } : {}),
        panelTab,
        viewport,
        side,
        previewMode,
        xray: Boolean(s.xray),
      }
    },
    start: () => (projectRoot ? [{ kind: "watch-project" }] : []),
    session: (c) => c.kind === "watch-project",
    working: (m) => Boolean(m.busy),
    update: (m, message): Update<Model, Command> => {
      if (message.kind === "call") return pages.update(m, message)
      if (message.kind === "targets") {
        const target = m.target && message.targets.some((t) => t.id === m.target) ? m.target : message.targets[0]?.id

        return { model: { ...m, targets: message.targets, target }, quiet: true }
      }
      if (message.kind === "created") {
        return {
          model: {
            ...m,
            busy: undefined,
            targets: message.targets,
            target: message.name,
            selectedNodeId: undefined,
            layoutFormula: undefined,
            liveTree: undefined,
            treeSummary: undefined,
          },
          notices: [{ text: `Created surface ${message.name} at .baba/${SURFACES_DIR}/${message.name}`, highlight: true }],
        }
      }
      if (message.kind === "deleted") {
        const nextTarget = m.target === message.name ? message.targets[0]?.id : m.target
        const verb = message.removedFiles ? "Deleted surface" : "Unregistered external surface"

        return {
          model: {
            ...m,
            busy: undefined,
            targets: message.targets,
            target: nextTarget,
            ...(m.target === message.name && { selectedNodeId: undefined, layoutFormula: undefined, liveTree: undefined, treeSummary: undefined }),
          },
          notices: [{ text: `${verb} ${message.name}`, highlight: true }],
        }
      }

      return {
        model: { ...m, busy: undefined },
        notices: [{ text: message.why, highlight: true }],
      }
    },
    view: pages.view,
    async run(command, send, signal) {
      if (command.kind === "create") {
        const { targets } = createProjectSurface(root(), command.name, command.description)

        send({ kind: "created", name: command.name, targets })

        return
      }
      if (command.kind === "delete") {
        const { removedFiles, targets } = deleteProjectSurface(root(), command.name)

        send({ kind: "deleted", name: command.name, removedFiles, targets })

        return
      }

      let last = ""
      const read = () => {
        const targets = discoverProjectSurfaces(root())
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
          { once: true }
        )
      })
    },
    failed: (_command, error) => ({ kind: "failed", why: error }),
  })
}

export default author()
