// The worktree's two canvas directories (`canvases/` and `.local/canvases/`), read without following symlinks:
// discovers v2 declarative spatial boards (`*.canvas.json`) and custom React views (`views/*.tsx`) with safe atomic persistence.
import {
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import {
  clampGrid,
  DEFAULT_GRID,
  EDGE_ROUTES,
  EDGE_STYLES,
  ELEMENT_TONES,
  minSizeFor,
  SALIENCE_LEVELS,
  type EdgeRoute,
  type EdgeStyle,
  type ElementTone,
  type SalienceLevel,
  type SpatialBoard,
  type SpatialEdge,
  type SpatialWidget,
} from "./spatial.ts"
import { sanitizeViewNode, WIDGET_CHROMES, type WidgetChrome } from "./tree.ts"

export const sources = { tracked: "canvases", local: ".local/canvases" } as const
export type Source = keyof typeof sources
export type BoardFile = { source: Source; name: string; board: SpatialBoard }
export type CustomViewFile = {
  source: Source
  name: string
  typeName: string
  file: string
  fullPath: string
  mtimeMs: number
}

const BOARD_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.canvas\.json$/
const VIEW_NAME = /^[A-Za-z][A-Za-z0-9_-]*\.tsx$/
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const LIMIT = 1024 * 1024

const readSafeFile = (path: string): { content: string; mtimeMs: number } | null => {
  try {
    const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)

    try {
      const stat = fstatSync(file)

      if (!stat.isFile() || stat.size > LIMIT) return null

      const bytes = Buffer.alloc(stat.size + 1)
      let length = 0

      while (length < bytes.length) {
        const count = readSync(file, bytes, length, bytes.length - length, null)

        if (!count) break
        length += count
      }

      if (length !== stat.size) return null

      return { content: bytes.toString("utf8", 0, length), mtimeMs: stat.mtimeMs }
    } finally {
      closeSync(file)
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code

    if (code === "ENOENT" || code === "ELOOP") return null
    throw error
  }
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isChrome = (value: unknown): value is WidgetChrome => typeof value === "string" && (WIDGET_CHROMES as readonly string[]).includes(value)
const isTone = (value: unknown): value is ElementTone => typeof value === "string" && (ELEMENT_TONES as readonly string[]).includes(value)
const isEdgeStyle = (value: unknown): value is EdgeStyle => typeof value === "string" && (EDGE_STYLES as readonly string[]).includes(value)
const isEdgeRoute = (value: unknown): value is EdgeRoute => typeof value === "string" && (EDGE_ROUTES as readonly string[]).includes(value)
const isSalience = (value: unknown): value is SalienceLevel => typeof value === "string" && (SALIENCE_LEVELS as readonly string[]).includes(value)

const sanitizeStateRecord = (raw: unknown): Record<string, unknown> | undefined => {
  if (!isPlainObject(raw)) return undefined
  const out: Record<string, unknown> = {}

  for (const [k, v] of Object.entries(raw)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue
    out[k] = v
  }

  return Object.keys(out).length > 0 ? out : undefined
}

/** Parses and sanitizes a v2 `.canvas.json` declarative board payload, filling safe defaults for missing optional fields. */
export function parseBoard(raw: string, fallbackTitle: string): SpatialBoard | null {
  let parsed: unknown

  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }

  if (!isPlainObject(parsed)) return null

  const title = typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : fallbackTitle
  const grid = typeof parsed.grid === "number" ? clampGrid(parsed.grid) : DEFAULT_GRID
  const state = sanitizeStateRecord(parsed.state)
  const widgets: SpatialWidget[] = []
  const seenIds = new Set<string>()

  if (Array.isArray(parsed.widgets)) {
    parsed.widgets.forEach((item, idx) => {
      if (!isPlainObject(item)) return
      const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `widget-${idx + 1}`

      if (seenIds.has(id)) return
      seenIds.add(id)

      const chrome: WidgetChrome = isChrome(item.chrome) ? item.chrome : "sheet"
      const view = item.view ? sanitizeViewNode(item.view) ?? undefined : undefined
      const min = minSizeFor(chrome, view?.type)
      const x = typeof item.x === "number" && Number.isFinite(item.x) ? Math.round(item.x) : 0
      const y = typeof item.y === "number" && Number.isFinite(item.y) ? Math.round(item.y) : 0
      const w = typeof item.w === "number" && Number.isFinite(item.w) ? Math.max(min.w, Math.round(item.w)) : 260
      const h = typeof item.h === "number" && Number.isFinite(item.h) ? Math.max(min.h, Math.round(item.h)) : 140
      const tone: ElementTone = isTone(item.tone) ? item.tone : "neutral"
      const z = typeof item.z === "number" && Number.isFinite(item.z) ? Math.round(item.z) : chrome === "frame" ? 0 : idx + 1
      const tag = typeof item.tag === "string" && item.tag.trim() ? item.tag.trim() : undefined
      const salience = isSalience(item.salience) ? item.salience : undefined
      const link = typeof item.link === "string" && item.link.trim() ? item.link.trim() : undefined
      const widgetState = sanitizeStateRecord(item.state)

      widgets.push({
        id,
        chrome,
        x,
        y,
        w,
        h,
        title: typeof item.title === "string" ? item.title : "",
        ...(tag ? { tag } : {}),
        ...(salience && salience !== "normal" ? { salience } : {}),
        ...(link ? { link } : {}),
        tone,
        z,
        ...(widgetState ? { state: widgetState } : {}),
        ...(view ? { view } : {}),
      })
    })
  }

  const edges: SpatialEdge[] = []
  const seenEdges = new Set<string>()

  if (Array.isArray(parsed.edges)) {
    parsed.edges.forEach((item, idx) => {
      if (!isPlainObject(item)) return
      const from = typeof item.from === "string" ? item.from.trim() : ""
      const to = typeof item.to === "string" ? item.to.trim() : ""

      if (!from || !to || !seenIds.has(from) || !seenIds.has(to) || from === to) return
      const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `edge-${idx + 1}`

      if (seenEdges.has(id)) return
      seenEdges.add(id)

      edges.push({
        id,
        from,
        to,
        ...(typeof item.label === "string" && item.label.trim() ? { label: item.label.trim() } : {}),
        ...(isEdgeStyle(item.style) ? { style: item.style } : {}),
        ...(isEdgeRoute(item.route) ? { route: item.route } : {}),
        ...(isTone(item.tone) ? { tone: item.tone } : {}),
      })
    })
  }

  return {
    version: 2,
    title,
    grid,
    ...(state ? { state } : {}),
    widgets,
    edges,
  }
}

/** Validates a kebab-case board slug (single segment or slash-separated folder/slug). */
export function isValidBoardName(name: string): boolean {
  const parts = name.split("/")

  return parts.length > 0 && parts.every((part) => SLUG.test(part))
}

/** Atomically writes a spatial board file (`<name>.canvas.json`) under `canvases/` or `.local/canvases/`. */
export function writeBoard(project: string, source: Source, name: string, board: SpatialBoard): string {
  if (!isValidBoardName(name)) throw new Error(`Invalid board name "${name}": use lowercase kebab-case`)

  const root = realpathSync(project)
  const target = join(root, sources[source], `${name}.canvas.json`)

  mkdirSync(dirname(target), { recursive: true })
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`

  writeFileSync(tmp, `${JSON.stringify(board, null, 2)}\n`, "utf8")
  renameSync(tmp, target)

  return target
}

const walkSource = (
  directory: string,
  prefix: string,
  onEntry: (relName: string, fullPath: string) => void,
): void => {
  try {
    if (realpathSync(directory) !== directory) return
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return
    throw error
  }

  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(directory, entry.name)

    if (entry.isDirectory()) {
      if (entry.name === "views" || !SLUG.test(entry.name)) continue
      walkSource(full, prefix ? `${prefix}/${entry.name}` : entry.name, onEntry)
      continue
    }
    if (!entry.isFile()) continue
    onEntry(prefix ? `${prefix}/${entry.name}` : entry.name, full)
  }
}

/** Scans tracked and local canvas directories for v2 spatial boards (`*.canvas.json`). */
export function scanBoards(project: string): BoardFile[] {
  const root = realpathSync(project)
  const boards: BoardFile[] = []

  for (const [source, relative] of Object.entries(sources) as [Source, string][]) {
    const directory = join(root, relative)

    walkSource(directory, "", (relName, fullPath) => {
      const leaf = relName.split("/").pop() ?? ""

      if (!BOARD_NAME.test(leaf)) return
      const read = readSafeFile(fullPath)

      if (!read) return
      const name = relName.slice(0, -".canvas.json".length)
      const board = parseBoard(read.content, name.split("/").pop()!.replaceAll("-", " "))

      if (board) boards.push({ source, name, board })
    })
  }

  return boards
}

/**
 * Scans `canvases/views/*.tsx` (tracked) and `.local/canvases/views/*.tsx` (local) without following symlinks.
 * Each file registers as `custom/<Name>` (with local overriding tracked when both share the same name).
 */
export function scanCustomViews(project: string): CustomViewFile[] {
  const root = realpathSync(project)
  const byName = new Map<string, CustomViewFile>()

  for (const [source, relative] of Object.entries(sources) as [Source, string][]) {
    const viewsDir = join(root, relative, "views")

    try {
      if (realpathSync(viewsDir) !== viewsDir) continue
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue
      throw error
    }

    for (const entry of readdirSync(viewsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !VIEW_NAME.test(entry.name)) continue
      const fullPath = join(viewsDir, entry.name)
      const read = readSafeFile(fullPath)

      if (!read) continue
      const name = entry.name.slice(0, -".tsx".length)

      byName.set(name, {
        source,
        name,
        typeName: `custom/${name}`,
        file: `${relative}/views/${entry.name}`,
        fullPath,
        mtimeMs: Math.round(read.mtimeMs),
      })
    }
  }

  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}
