// Imagine: where the session heads, and the boards that picture it. Its two halves stand side by side in one model:
// the session's direction (direction.ts, session-owned, kept with the session) and declarative spatial boards
// (*.canvas.json, world-backed, read from disk, never kept) where every widget mounts a composable React view tree
// (built-in standard library + project custom *.tsx views) with reactive board/widget state, auto-sizing, relative
// placement, grouping frames, nested board links, directional connectors, and live layout diagnostics. The halves meet
// only at a rail step's picture: the board that pictures it.
import { action, surface, view, type Json, type Update } from "babavoss/core"
import { directionActions, directionView, EMPTY as NO_DIRECTION, restoreDirection, type Direction } from "./direction.ts"
import {
  isValidBoardName,
  scanBoards,
  scanCustomViews,
  sources,
  writeBoard,
  type BoardFile,
  type CustomViewFile,
  type Source,
} from "./files.ts"
import {
  analyzeLayout,
  autoSizeFor,
  clampGrid,
  computeFrameBounds,
  computeRelativePlacement,
  DEFAULT_GRID,
  detectCrossings,
  detectStraddling,
  EDGE_ROUTES,
  EDGE_STYLES,
  ELEMENT_TONES,
  formatPlacementFeedback,
  MAX_GRID,
  MIN_GRID,
  minSizeFor,
  overlapsFor,
  PLACE_ALIGNS,
  PLACE_RELATIONS,
  resolveAllOverlaps,
  SALIENCE_LEVELS,
  snapRect,
  type SpatialBoard,
  type SpatialWidget,
} from "./spatial.ts"
import {
  noteView,
  sanitizeViewNode,
  STDLIB_VIEWS,
  unknownViewTypes,
  WIDGET_CHROMES,
  type ViewNode,
  type WidgetChrome,
} from "./tree.ts"
import { compileCustomView, type CompiledCustomView } from "./views-compiler.ts"

type Model = {
  direction: Direction
  boards: BoardFile[]
  /** Whether the boards on disk were read since the surface started: until then a picture is neither found nor missing. */
  seen: boolean
  customViews: CustomViewFile[]
  compiled: Record<string, CompiledCustomView>
  feedback: Record<string, string>
  broken?: string
}

type Event =
  | { kind: "files"; boards: BoardFile[]; customViews: CustomViewFile[]; compiled: Record<string, CompiledCustomView>; broken?: string }
  | { kind: "failed"; error: string }
  | { kind: "saved" }

type Command =
  | { kind: "watch" }
  | { kind: "save_board"; source: Source; name: string; board: SpatialBoard }

const sourceChoices = { type: "string", choices: ["tracked", "local"] as const } as const
const chromeChoices = { type: "string", choices: WIDGET_CHROMES } as const
const toneChoices = { type: "string", choices: ELEMENT_TONES } as const
const edgeStyleChoices = { type: "string", choices: EDGE_STYLES } as const
const edgeRouteChoices = { type: "string", choices: EDGE_ROUTES } as const
const salienceChoices = { type: "string", choices: SALIENCE_LEVELS } as const
const relationChoices = { type: "string", choices: PLACE_RELATIONS } as const
const alignChoices = { type: "string", choices: PLACE_ALIGNS } as const
const asSource = (raw: string): Source | undefined => (raw === "tracked" || raw === "local" ? raw : undefined)

const boardAt = (source: Source, name: string) => `/boards/${source}/${name}`
const boardKey = (source: Source, name: string) => `${source}/${name}`

/** The board a call is made on, named by its path (`/boards/:source/:name`), or why there is none. */
const boardOn = (model: Model, path: string) => {
  const [, raw = "", name = ""] = /^\/boards\/([^/]+)\/([^/]+)$/.exec(path) ?? []
  const source = asSource(raw)

  if (!source) return `No board at ${path}`
  const found = findBoard(model, source, name)

  return found ? { source, name, found } : `No board at ${source}/${name}`
}

const parseJsonObject = (raw: string, label: string): { ok: true; value?: Record<string, unknown> } | { ok: false; error: string } => {
  if (!raw.trim()) return { ok: true }
  try {
    const parsed: unknown = JSON.parse(raw)

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: `${label} must be a JSON object` }
    }

    return { ok: true, value: parsed as Record<string, unknown> }
  } catch (err) {
    return { ok: false, error: `Invalid ${label} JSON: ${err instanceof Error ? err.message : String(err)}` }
  }
}

const parseViewInput = (
  viewJson: string,
  markdown: string,
  chrome: WidgetChrome,
): { ok: true; view?: ViewNode } | { ok: false; error: string } => {
  if (viewJson.trim()) {
    try {
      const parsed: unknown = JSON.parse(viewJson)
      const sanitized = sanitizeViewNode(parsed)

      if (!sanitized) return { ok: false, error: 'view must be a JSON object with a non-empty string "type"' }

      return { ok: true, view: sanitized }
    } catch (err) {
      return { ok: false, error: `Invalid view JSON: ${err instanceof Error ? err.message : String(err)}` }
    }
  }
  if (markdown.length > 0 || chrome === "note") {
    return { ok: true, view: noteView(markdown) }
  }

  return { ok: true }
}

const boardRow = (item: BoardFile) => {
  const report = analyzeLayout(item.board.widgets, item.board.grid, item.board.edges)
  const links = [...new Set(item.board.widgets.map((el) => el.link).filter((link): link is string => Boolean(link)))]

  return {
    at: boardAt(item.source, item.name),
    source: item.source,
    name: item.name,
    title: item.board.title,
    file: `${sources[item.source]}/${item.name}.canvas.json`,
    widgets: report.count,
    overlaps: report.overlapCount,
    ...(links.length > 0 ? { links } : {}),
  }
}

const resolveBoardTarget = (model: Model, raw: string): string | undefined => {
  const trimmed = raw.trim()

  if (!trimmed) return undefined
  // "/canvas/" is the prefix of the retired Canvas surface: it keeps links in boards made there working.
  const prefix = ["/imagine/", "/canvas/"].find((p) => trimmed.startsWith(p))
  const normalized = prefix ? trimmed.slice(prefix.length - 1) : trimmed

  for (const item of model.boards) {
    const route = boardAt(item.source, item.name)

    if (normalized === route || normalized === `${item.source}/${item.name}` || normalized === item.name) return route
  }

  return undefined
}

const findBoard = (model: Model, source: string | undefined, name: string | undefined) =>
  model.boards.find((item) => item.source === source && item.name === name)

const replaceBoard = (model: Model, source: Source, name: string, nextBoard: SpatialBoard, feedbackText?: string): Model => {
  const exists = model.boards.some((b) => b.source === source && b.name === name)
  const boards = exists
    ? model.boards.map((b) => (b.source === source && b.name === name ? { source, name, board: nextBoard } : b))
    : [...model.boards, { source, name, board: nextBoard }].sort((a, b) => a.name.localeCompare(b.name))
  const feedback = feedbackText !== undefined ? { ...model.feedback, [boardKey(source, name)]: feedbackText } : model.feedback

  return { ...model, boards, feedback }
}

const createBoard = action({
  name: "create_board",
  description:
    "creates a new v2 declarative spatial board (*.canvas.json) in local (.local/canvases) or tracked (canvases) storage; pass state='' for empty board state",
  subject: {},
  inputs: {
    source: sourceChoices,
    name: "string",
    title: "string",
    state: "string",
  },
  update(model: Model, { source, name, title, state }): Update<Model, Command> {
    const clean = name.trim().toLowerCase()

    if (!isValidBoardName(clean)) return { refused: "Board name must be lowercase kebab-case (e.g. system-map)" }
    if (findBoard(model, source, clean)) return { refused: `Board "${clean}" already exists in ${sources[source]}` }

    const parsedState = parseJsonObject(state, "state")

    if (!parsedState.ok) return { refused: parsedState.error }

    const board: SpatialBoard = {
      version: 2,
      title: title.trim() || clean.replaceAll("-", " "),
      grid: DEFAULT_GRID,
      ...(parsedState.value && Object.keys(parsedState.value).length > 0 ? { state: parsedState.value } : {}),
      widgets: [],
      edges: [],
    }

    return {
      model: replaceBoard(model, source, clean, board, `Created v2 board "${board.title}" (${sources[source]}/${clean}.canvas.json)`),
      commands: [{ kind: "save_board", source, name: clean, board }],
    }
  },
})

const place = action({
  name: "place",
  description:
    "places a declarative widget at (x, y) with a ViewNode JSON tree in `view` (or `markdown` shorthand for notes/cards). " +
    "Set w=0/h=0 to auto-size from the view tree. Read `/views` for all stdlib & custom/*.tsx views.",
  subject: {},
  inputs: {
    id: "string",
    chrome: chromeChoices,
    title: "string",
    view: "string",
    markdown: "string",
    state: "string",
    tag: "string",
    salience: salienceChoices,
    link: "string",
    x: "number",
    y: "number",
    w: "number",
    h: "number",
    tone: toneChoices,
    snap: "boolean",
  },
  update(model: Model, args, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const id = args.id.trim()

    if (!id) return { refused: "Widget id cannot be empty" }
    if (found.board.widgets.some((el) => el.id === id)) return { refused: `Widget "${id}" already exists — use set_view or move` }

    const parsedView = parseViewInput(args.view, args.markdown, args.chrome)

    if (!parsedView.ok) return { refused: parsedView.error }
    const parsedState = parseJsonObject(args.state, "state")

    if (!parsedState.ok) return { refused: parsedState.error }

    const sized = autoSizeFor(parsedView.view, args.chrome, args.title, found.board.grid, { w: args.w, h: args.h })
    const requested = { x: args.x, y: args.y, w: sized.w, h: sized.h }
    const { rect, snapped } = snapRect(requested, found.board.grid, args.snap, args.chrome, parsedView.view?.type)
    const maxZ = found.board.widgets.reduce((max, el) => Math.max(max, el.z), 0)
    const tag = args.tag.trim()
    const resolvedLink = args.link.trim() ? resolveBoardTarget(model, args.link) : undefined

    if (args.link.trim() && !resolvedLink) return { refused: `No target board matching "${args.link}"` }

    const widget: SpatialWidget = {
      id,
      chrome: args.chrome,
      ...rect,
      title: args.title.trim(),
      ...(tag ? { tag } : {}),
      ...(args.salience !== "normal" ? { salience: args.salience } : {}),
      ...(resolvedLink ? { link: resolvedLink } : {}),
      tone: args.tone,
      z: args.chrome === "frame" ? 0 : maxZ + 1,
      ...(parsedState.value && Object.keys(parsedState.value).length > 0 ? { state: parsedState.value } : {}),
      ...(parsedView.view ? { view: parsedView.view } : {}),
    }

    const nextBoard: SpatialBoard = { ...found.board, widgets: [...found.board.widgets, widget] }
    const { hits, suggested } = overlapsFor(widget, nextBoard.widgets, nextBoard.grid)
    const straddled = detectStraddling(nextBoard.widgets)
      .filter((s) => s.element === widget.id || s.frame === widget.id)
      .map((s) => (s.element === widget.id ? s.frame : s.element))
    const customTypes = new Set(model.customViews.map((v) => v.typeName))
    const unknown = unknownViewTypes(parsedView.view, customTypes)
    const baseFeedback = formatPlacementFeedback("Placed", widget, requested, snapped, hits, suggested, straddled)
    const feedback = unknown.length > 0 ? `${baseFeedback} Warning: unknown view types [${unknown.join(", ")}] — see /views.` : baseFeedback

    return {
      model: replaceBoard(model, source, name, nextBoard, feedback),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const placeNear = action({
  name: "place_near",
  description:
    "places a declarative widget relative to an existing anchor (right|left|below|above|inside) with automatic alignment, " +
    "collision avoidance, and auto-sizing (w=0, h=0). Every argument is required: pass an empty string, 0, or the first choice for what you do not need.",
  subject: {},
  inputs: {
    id: "string",
    chrome: chromeChoices,
    title: "string",
    view: "string",
    markdown: "string",
    state: "string",
    tag: "string",
    salience: salienceChoices,
    link: "string",
    tone: toneChoices,
    anchor: "string",
    relation: relationChoices,
    align: alignChoices,
    gap: "number",
    w: "number",
    h: "number",
  },
  update(model: Model, args, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const id = args.id.trim()

    if (!id) return { refused: "Widget id cannot be empty" }
    if (found.board.widgets.some((el) => el.id === id)) return { refused: `Widget "${id}" already exists — use set_view or move` }

    const anchorId = args.anchor.trim()
    const anchor = anchorId ? found.board.widgets.find((el) => el.id === anchorId) : undefined

    if (anchorId && !anchor) return { refused: `Anchor widget "${anchorId}" not found` }

    const parsedView = parseViewInput(args.view, args.markdown, args.chrome)

    if (!parsedView.ok) return { refused: parsedView.error }
    const parsedState = parseJsonObject(args.state, "state")

    if (!parsedState.ok) return { refused: parsedState.error }

    const resolvedLink = args.link.trim() ? resolveBoardTarget(model, args.link) : undefined

    if (args.link.trim() && !resolvedLink) return { refused: `No target board matching "${args.link}"` }

    const size = autoSizeFor(parsedView.view, args.chrome, args.title, found.board.grid, { w: args.w, h: args.h })
    const { rect, nudged } = computeRelativePlacement(size, args.chrome, found.board.widgets, {
      anchor,
      relation: args.relation,
      align: args.align,
      gap: args.gap > 0 ? args.gap : 40,
      grid: found.board.grid,
    })
    const maxZ = found.board.widgets.reduce((max, el) => Math.max(max, el.z), 0)
    const tag = args.tag.trim()
    const widget: SpatialWidget = {
      id,
      chrome: args.chrome,
      ...rect,
      title: args.title.trim(),
      ...(tag ? { tag } : {}),
      ...(args.salience !== "normal" ? { salience: args.salience } : {}),
      ...(resolvedLink ? { link: resolvedLink } : {}),
      tone: args.tone,
      z: args.chrome === "frame" ? 0 : maxZ + 1,
      ...(parsedState.value && Object.keys(parsedState.value).length > 0 ? { state: parsedState.value } : {}),
      ...(parsedView.view ? { view: parsedView.view } : {}),
    }

    const nextBoard: SpatialBoard = { ...found.board, widgets: [...found.board.widgets, widget] }
    const { hits, suggested } = overlapsFor(widget, nextBoard.widgets, nextBoard.grid)
    const straddled = detectStraddling(nextBoard.widgets)
      .filter((s) => s.element === widget.id || s.frame === widget.id)
      .map((s) => (s.element === widget.id ? s.frame : s.element))
    const relNote = anchor ? ` ${args.relation} "${anchor.id}" (align=${args.align}${nudged ? ", nudged clear" : ""})` : " on open wall"
    const feedback = `${formatPlacementFeedback("Placed", widget, rect, false, hits, suggested, straddled)} —${relNote}.`

    return {
      model: replaceBoard(model, source, name, nextBoard, feedback),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const setView = action({
  name: "set_view",
  description:
    "updates a widget's declarative `view` tree (JSON) or `markdown` shorthand, `state`, `title`, `tag`, `chrome`, `salience`, `tone`, " +
    "or `link` in place (pass empty string to leave unchanged)",
  subject: {},
  inputs: {
    id: "string",
    view: "string",
    markdown: "string",
    state: "string",
    title: "string",
    tag: "string",
    chrome: "string",
    salience: "string",
    tone: "string",
    link: "string",
  },
  update(model: Model, args, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const target = found.board.widgets.find((el) => el.id === args.id)

    if (!target) return { refused: `Widget "${args.id}" not found` }

    let nextChrome: WidgetChrome = target.chrome

    if (args.chrome.trim()) {
      if (!(WIDGET_CHROMES as readonly string[]).includes(args.chrome.trim())) {
        return { refused: `Invalid chrome "${args.chrome}" — expected one of ${WIDGET_CHROMES.join(", ")}` }
      }
      nextChrome = args.chrome.trim() as WidgetChrome
    }

    let nextView = target.view

    if (args.view.trim()) {
      const parsed = parseViewInput(args.view, "", nextChrome)

      if (!parsed.ok) return { refused: parsed.error }
      nextView = parsed.view
    } else if (args.markdown.length > 0 || (nextChrome === "note" && !args.view.trim())) {
      nextView = noteView(args.markdown)
    }

    let nextState = target.state

    if (args.state.trim()) {
      const parsed = parseJsonObject(args.state, "state")

      if (!parsed.ok) return { refused: parsed.error }
      nextState = parsed.value && Object.keys(parsed.value).length > 0 ? parsed.value : undefined
    }

    let nextLink = target.link

    if (args.link.trim()) {
      const resolved = resolveBoardTarget(model, args.link)

      if (!resolved) return { refused: `No target board matching "${args.link}"` }
      nextLink = resolved
    }

    const nextTag = args.tag.trim() ? args.tag.trim() : target.tag
    const nextTitle = args.title.trim() ? args.title.trim() : target.title
    const nextTone = (ELEMENT_TONES as readonly string[]).includes(args.tone)
      ? (args.tone as SpatialWidget["tone"])
      : target.tone
    const nextSalience = (SALIENCE_LEVELS as readonly string[]).includes(args.salience)
      ? (args.salience as SpatialWidget["salience"])
      : target.salience

    const updated: SpatialWidget = {
      ...target,
      chrome: nextChrome,
      title: nextTitle,
      tone: nextTone,
      ...(nextTag ? { tag: nextTag } : {}),
      ...(nextSalience && nextSalience !== "normal" ? { salience: nextSalience } : {}),
      ...(nextLink ? { link: nextLink } : {}),
      ...(nextState ? { state: nextState } : {}),
      ...(nextView ? { view: nextView } : {}),
    }

    const nextBoard: SpatialBoard = {
      ...found.board,
      widgets: found.board.widgets.map((el) => (el.id === args.id ? updated : el)),
    }

    return {
      model: replaceBoard(model, source, name, nextBoard, `Updated widget "${args.id}"`),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const setStateAction = action({
  name: "set_state",
  description: "patches board-level state (pass id='') or a single widget's state (pass widget id) with a JSON object",
  subject: {},
  inputs: {
    id: "string",
    patch: "string",
    replace: "boolean",
  },
  update(model: Model, { id, patch, replace }, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const parsed = parseJsonObject(patch, "patch")

    if (!parsed.ok || !parsed.value) return { refused: parsed.ok ? "patch must be a JSON object" : parsed.error }

    const widgetId = id.trim()

    if (!widgetId) {
      const nextState = replace ? parsed.value : { ...(found.board.state ?? {}), ...parsed.value }
      const nextBoard: SpatialBoard = {
        ...found.board,
        ...(Object.keys(nextState).length > 0 ? { state: nextState } : {}),
      }

      if (Object.keys(nextState).length === 0) delete nextBoard.state

      return {
        model: replaceBoard(model, source, name, nextBoard, `Updated board state (${Object.keys(parsed.value).join(", ")})`),
        commands: [{ kind: "save_board", source, name, board: nextBoard }],
      }
    }

    const target = found.board.widgets.find((el) => el.id === widgetId)

    if (!target) return { refused: `Widget "${widgetId}" not found` }
    const nextState = replace ? parsed.value : { ...(target.state ?? {}), ...parsed.value }
    const updated: SpatialWidget = {
      ...target,
      ...(Object.keys(nextState).length > 0 ? { state: nextState } : {}),
    }

    if (Object.keys(nextState).length === 0) delete updated.state

    const nextBoard: SpatialBoard = {
      ...found.board,
      widgets: found.board.widgets.map((el) => (el.id === widgetId ? updated : el)),
    }

    return {
      model: replaceBoard(model, source, name, nextBoard, `Updated state on "${widgetId}"`),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const fitFrame = action({
  name: "fit_frame",
  description: "creates or resizes a grouping frame cleanly around comma-separated member widget IDs with padding and header clearance",
  subject: {},
  inputs: {
    id: "string",
    title: "string",
    members: "string",
    padding: "number",
    tag: "string",
    tone: toneChoices,
    link: "string",
  },
  update(model: Model, args, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const id = args.id.trim()

    if (!id) return { refused: "Frame id cannot be empty" }
    const memberIds = args.members
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)

    if (memberIds.length === 0) return { refused: "Specify at least one member widget id in members" }

    const members = memberIds
      .map((mid) => found.board.widgets.find((el) => el.id === mid))
      .filter((el): el is SpatialWidget => Boolean(el))

    if (members.length !== memberIds.length) {
      const missing = memberIds.filter((mid) => !found.board.widgets.some((el) => el.id === mid))

      return { refused: `Unknown member widget(s): ${missing.join(", ")}` }
    }

    const rect = computeFrameBounds(members, args.padding > 0 ? args.padding : 40, found.board.grid)
    const existing = found.board.widgets.find((el) => el.id === id)

    if (existing && existing.chrome !== "frame") return { refused: `Widget "${id}" exists and is not a frame` }

    const resolvedLink = args.link.trim() ? resolveBoardTarget(model, args.link) : existing?.link

    if (args.link.trim() && !resolvedLink) return { refused: `No target board matching "${args.link}"` }
    const tag = args.tag.trim() || existing?.tag

    const frame: SpatialWidget = {
      id,
      chrome: "frame",
      ...rect,
      title: args.title.trim() || existing?.title || id,
      ...(tag ? { tag } : {}),
      ...(resolvedLink ? { link: resolvedLink } : {}),
      tone: args.tone,
      z: 0,
    }
    const widgets = existing
      ? found.board.widgets.map((el) => (el.id === id ? frame : el))
      : [frame, ...found.board.widgets]
    const nextBoard: SpatialBoard = { ...found.board, widgets }
    const memberText = `${memberIds.length} member${memberIds.length === 1 ? "" : "s"}`
    const feedback = `${existing ? "Refit" : "Created"} frame "${id}" around ${memberText} at (${rect.x}, ${rect.y}, ${rect.w}×${rect.h}).`

    return {
      model: replaceBoard(model, source, name, nextBoard, feedback),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const move = action({
  name: "move",
  description: "moves and/or resizes a widget, snaps to grid when enabled, and reports overlap or straddle feedback",
  subject: {},
  inputs: {
    id: "string",
    x: "number",
    y: "number",
    w: "number",
    h: "number",
    snap: "boolean",
  },
  update(model: Model, { id, x, y, w, h, snap }, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const existing = found.board.widgets.find((el) => el.id === id)

    if (!existing) return { refused: `Widget "${id}" not found` }

    const min = minSizeFor(existing.chrome, existing.view?.type)
    const requested = { x, y, w: w > 0 ? Math.max(min.w, w) : existing.w, h: h > 0 ? Math.max(min.h, h) : existing.h }
    const { rect, snapped } = snapRect(requested, found.board.grid, snap, existing.chrome, existing.view?.type)
    const updated: SpatialWidget = { ...existing, ...rect }
    const nextBoard: SpatialBoard = {
      ...found.board,
      widgets: found.board.widgets.map((el) => (el.id === id ? updated : el)),
    }
    const { hits, suggested } = overlapsFor(updated, nextBoard.widgets, nextBoard.grid)
    const straddled = detectStraddling(nextBoard.widgets)
      .filter((s) => s.element === updated.id || s.frame === updated.id)
      .map((s) => (s.element === updated.id ? s.frame : s.element))
    const feedback = formatPlacementFeedback("Moved", updated, requested, snapped, hits, suggested, straddled)

    return {
      model: replaceBoard(model, source, name, nextBoard, feedback),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const moveMany = action({
  name: "move_many",
  description: "moves multiple widgets together in one atomic update (JSON array of { id, x, y })",
  subject: {},
  inputs: {
    moves: "string",
  },
  update(model: Model, { moves }, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at

    let parsed: unknown

    try {
      parsed = JSON.parse(moves)
    } catch {
      return { refused: "moves must be a JSON array of { id, x, y }" }
    }
    if (!Array.isArray(parsed) || parsed.length === 0) return { refused: "moves must be a non-empty array" }

    const byId = new Map<string, { x: number; y: number }>()

    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") return { refused: "Each move entry must be { id, x, y }" }
      const rec = entry as { id?: unknown; x?: unknown; y?: unknown }

      if (typeof rec.id !== "string" || typeof rec.x !== "number" || typeof rec.y !== "number") {
        return { refused: "Each move entry requires string id and finite numbers x, y" }
      }
      if (!Number.isFinite(rec.x) || !Number.isFinite(rec.y)) return { refused: "Move coordinates must be finite" }
      byId.set(rec.id, { x: Math.round(rec.x), y: Math.round(rec.y) })
    }

    const widgets = found.board.widgets.map((el) => {
      const target = byId.get(el.id)

      return target ? { ...el, x: target.x, y: target.y } : el
    })
    const nextBoard: SpatialBoard = { ...found.board, widgets }

    return {
      model: replaceBoard(model, source, name, nextBoard, `Moved ${byId.size} widgets`),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const removeWidget = action({
  name: "remove",
  description: "removes a widget and any edges connected to it",
  subject: {},
  inputs: { id: "string" },
  update(model: Model, { id }, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    if (!found.board.widgets.some((el) => el.id === id)) return { refused: `Widget "${id}" not found` }

    const nextBoard: SpatialBoard = {
      ...found.board,
      widgets: found.board.widgets.filter((el) => el.id !== id),
      edges: found.board.edges.filter((edge) => edge.from !== id && edge.to !== id),
    }

    return {
      model: replaceBoard(model, source, name, nextBoard, `Removed "${id}"`),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const connect = action({
  name: "connect",
  description: "connects two widgets with a curved or orthogonal edge (solid, dashed, or branch)",
  subject: {},
  inputs: {
    from: "string",
    to: "string",
    label: "string",
    style: edgeStyleChoices,
    route: edgeRouteChoices,
    tone: toneChoices,
  },
  update(model: Model, { from, to, label, style, route, tone }, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    if (from === to) return { refused: "Cannot connect a widget to itself" }
    if (!found.board.widgets.some((el) => el.id === from)) return { refused: `Source widget "${from}" not found` }
    if (!found.board.widgets.some((el) => el.id === to)) return { refused: `Target widget "${to}" not found` }

    const id = `${from}->${to}`
    const cleanLabel = label.trim()
    const edge = {
      id,
      from,
      to,
      ...(cleanLabel ? { label: cleanLabel } : {}),
      style,
      route,
      tone,
    }
    const exists = found.board.edges.some((e) => e.id === id)
    const edges = exists ? found.board.edges.map((e) => (e.id === id ? edge : e)) : [...found.board.edges, edge]
    const nextBoard: SpatialBoard = { ...found.board, edges }
    const crossings = detectCrossings(nextBoard.edges, nextBoard.widgets).filter((c) => c.edgeA === id || c.edgeB === id)
    const feedback =
      crossings.length > 0
        ? `Connected "${from}" -> "${to}" (crosses ${crossings.map((c) => (c.edgeA === id ? c.edgeB : c.edgeA)).join(", ")})`
        : `Connected "${from}" -> "${to}"`

    return {
      model: replaceBoard(model, source, name, nextBoard, feedback),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const disconnect = action({
  name: "disconnect",
  description: "removes a connector between two widgets",
  subject: {},
  inputs: { from: "string", to: "string" },
  update(model: Model, { from, to }, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const nextEdges = found.board.edges.filter((e) => !(e.from === from && e.to === to))

    if (nextEdges.length === found.board.edges.length) return { refused: `No connection from "${from}" to "${to}"` }

    const nextBoard: SpatialBoard = { ...found.board, edges: nextEdges }

    return {
      model: replaceBoard(model, source, name, nextBoard, `Disconnected "${from}" -> "${to}"`),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const linkWidget = action({
  name: "link",
  description: "links a widget to another board for nested drill-down with header breadcrumbs (pass empty target to unlink)",
  subject: {},
  inputs: { id: "string", target: "string" },
  update(model: Model, { id, target }, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const existing = found.board.widgets.find((el) => el.id === id)

    if (!existing) return { refused: `Widget "${id}" not found` }

    const selfAt = boardAt(source, name)
    const trimmed = target.trim()

    if (!trimmed) {
      const updated = { ...existing }

      delete updated.link
      const nextBoard: SpatialBoard = { ...found.board, widgets: found.board.widgets.map((el) => (el.id === id ? updated : el)) }

      return {
        model: replaceBoard(model, source, name, nextBoard, `Unlinked "${id}"`),
        commands: [{ kind: "save_board", source, name, board: nextBoard }],
      }
    }

    const resolved = resolveBoardTarget(model, trimmed)

    if (!resolved) return { refused: `No board found matching "${trimmed}"` }
    if (resolved === selfAt) return { refused: "Cannot link a board to itself" }

    const nextBoard: SpatialBoard = {
      ...found.board,
      widgets: found.board.widgets.map((el) => (el.id === id ? { ...el, link: resolved } : el)),
    }

    return {
      model: replaceBoard(model, source, name, nextBoard, `Linked "${id}" -> ${resolved}`),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const resolveOverlapsAction = action({
  name: "resolve_overlaps",
  description: "automatically nudges overlapping widgets onto nearest snapped free slots",
  subject: {},
  inputs: {},
  update(model: Model, _args, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const { widgets, moved } = resolveAllOverlaps(found.board.widgets, found.board.grid)

    if (moved.length === 0) return { refused: "Board already has zero overlaps" }

    const nextBoard: SpatialBoard = { ...found.board, widgets }
    const summary = moved.map((m) => `${m.id}->(${m.to.x},${m.to.y})`).join(", ")

    return {
      model: replaceBoard(model, source, name, nextBoard, `Resolved ${moved.length} overlap${moved.length === 1 ? "" : "s"}: ${summary}`),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const setGrid = action({
  name: "set_grid",
  description: "sets the board snap grid step in pixels (8..80)",
  subject: {},
  inputs: { grid: "number" },
  update(model: Model, { grid }, call): Update<Model, Command> {
    const at = boardOn(model, call.path)

    if (typeof at === "string") return { refused: at }
    const { source, name, found } = at
    const clamped = clampGrid(grid)

    if (clamped < MIN_GRID || clamped > MAX_GRID) return { refused: `Grid must be between ${MIN_GRID} and ${MAX_GRID}` }
    const nextBoard: SpatialBoard = { ...found.board, grid: clamped }

    return {
      model: replaceBoard(model, source, name, nextBoard, `Grid set to ${clamped}px`),
      commands: [{ kind: "save_board", source, name, board: nextBoard }],
    }
  },
})

const steer = directionActions<Model>()

const allActions = [
  ...Object.values(steer),
  createBoard,
  place,
  placeNear,
  setView,
  setStateAction,
  fitFrame,
  move,
  moveMany,
  removeWidget,
  connect,
  disconnect,
  linkWidget,
  resolveOverlapsAction,
  setGrid,
] as const

const pages = view<Model, Command>(allActions, {
  "/": (model) => ({
    title: "Imagine",
    how:
      "Where the session heads, and the boards that picture it. The direction is the session's one: root names it, records each turn the person steers in " +
      "their own words, rewrites what it understands and lays the rail, all before it answers; a rail step may name a board that already stands " +
      "(create_board first). A line the person marked off is theirs to change: take it up in the chat. Only the person finalizes and reopens. " +
      "Boards are declarative spatial boards (*.canvas.json v2) in canvases/ (tracked) and .local/canvases/ (local). " +
      "Every widget mounts a React ViewNode tree (stdlib + canvases/views/*.tsx). Read /views for the full component library and props. " +
      "A board's actions are called at its path, /boards/<source>/<name>, which names the board: they take no source or name.",
    ...directionView(model, steer),
    boards: model.boards.map(boardRow),
    customViews: model.customViews.map((v) => ({
      typeName: v.typeName,
      source: v.source,
      file: v.file,
      status: model.compiled[v.name]?.error ? "error" : "ready",
      ...(model.compiled[v.name]?.error ? { error: model.compiled[v.name]!.error } : {}),
    })),
    ...(model.broken ? { broken: model.broken } : {}),
    create_board: createBoard.bind({}),
  }),

  "/views": (model) => ({
    title: "Imagine View Library",
    how:
      "Pass any `type` below in a widget's `view` JSON tree (`{ type, props, children, when }`). " +
      'Bind reactive state into props with `{ "$": "key" }` or `{ "$board": "key" }`. ' +
      'Drop custom React components into `canvases/views/<Name>.tsx` or `.local/canvases/views/<Name>.tsx` and mount as `"custom/<Name>"`.',
    stdlib: STDLIB_VIEWS.map((v) => ({ ...v, props: { ...v.props }, defaultSize: { ...v.defaultSize } })),
    custom: model.customViews.map((v) => ({
      name: v.name,
      typeName: v.typeName,
      source: v.source,
      file: v.file,
      mtimeMs: v.mtimeMs,
      status: model.compiled[v.name]?.error ? "error" : "ready",
      ...(model.compiled[v.name]?.error ? { error: model.compiled[v.name]!.error } : {}),
    })),
  }),

  "/views/code/:name": (model, { name }) => {
    const found = model.customViews.find((v) => v.name === name)

    if (!found) return undefined
    const built = model.compiled[found.name]

    return {
      name: found.name,
      typeName: found.typeName,
      file: found.file,
      mtimeMs: built?.mtimeMs ?? found.mtimeMs,
      ...(built?.code ? { code: built.code } : {}),
      ...(built?.error ? { error: built.error } : {}),
    }
  },

  "/boards/:source/:name": (model, { source, name }) => {
    const item = findBoard(model, source, name)

    if (!item) return undefined
    const report = analyzeLayout(item.board.widgets, item.board.grid, item.board.edges)
    const lastFeedback = model.feedback[boardKey(item.source, item.name)]
    const customTypes = new Set(model.customViews.map((v) => v.typeName))
    const viewVersions: Record<string, number> = {}

    for (const v of model.customViews) viewVersions[v.typeName] = model.compiled[v.name]?.mtimeMs ?? v.mtimeMs

    const unknownViews = [
      ...new Set(item.board.widgets.flatMap((w) => unknownViewTypes(w.view, customTypes))),
    ]

    return {
      title: item.board.title,
      file: `${sources[item.source]}/${item.name}.canvas.json`,
      source: item.source,
      name: item.name,
      grid: item.board.grid,
      ...(item.board.state ? { state: item.board.state as Json } : {}),
      widgets: item.board.widgets as unknown as Json,
      edges: item.board.edges,
      layout: report,
      viewVersions,
      ...(unknownViews.length > 0 ? { unknownViews } : {}),
      ...(lastFeedback ? { lastFeedback } : {}),
      place: place.bind({}),
      place_near: placeNear.bind({}),
      set_view: setView.bind({}),
      set_state: setStateAction.bind({}),
      fit_frame: fitFrame.bind({}),
      move: move.bind({}),
      move_many: moveMany.bind({}),
      remove: removeWidget.bind({}),
      connect: connect.bind({}),
      disconnect: disconnect.bind({}),
      link: linkWidget.bind({}),
      resolve_overlaps: resolveOverlapsAction.bind({}),
      set_grid: setGrid.bind({}),
    }
  },
})

const empty = (direction: Direction = NO_DIRECTION): Model => ({ direction, boards: [], seen: false, customViews: [], compiled: {}, feedback: {} })

export default surface<Model, Event, Command>({
  description:
    "Where the session heads, and the boards that picture it: the session's direction (the change it heads for, how it turned, what root understands, " +
    "its rail and whose move it is) and declarative spatial boards (*.canvas.json) of positioned widgets with views, edges, drill-down links and " +
    "layout checks. Use to steer a session's work and to lay out in space what prose hides.",
  init: () => empty(),
  // The direction comes back as it was kept; the boards are read again from disk, never from what the session kept.
  restore: (saved) => empty(restoreDirection((saved as { direction?: unknown } | null)?.direction)),
  start: () => [{ kind: "watch" }],
  session: (command) => command.kind === "watch",
  view: pages.view,
  update(model, message) {
    if (message.kind === "call") return pages.update(model, message)
    if (message.kind === "saved") return { model }
    if (message.kind === "files") {
      return {
        model: {
          ...model,
          boards: message.boards,
          seen: true,
          customViews: message.customViews,
          compiled: message.compiled,
          broken: message.broken,
        },
      }
    }

    return {
      model: { ...model, broken: message.error },
    }
  },
  async run(command, send, signal) {
    const project = process.env.BABAVOSS_PROJECT_DIR ?? process.cwd()

    if (command.kind === "save_board") {
      writeBoard(project, command.source, command.name, command.board)
      send({ kind: "saved" })

      return
    }

    let lastSig = ""
    let reading = false
    const read = async () => {
      if (reading || signal.aborted) return
      reading = true
      try {
        let boards: BoardFile[] = []
        let customViews: CustomViewFile[] = []
        let broken: string | undefined

        try {
          boards = scanBoards(project)
          customViews = scanCustomViews(project)
        } catch (error) {
          broken = String(error)
        }

        const sig = JSON.stringify({
          boards,
          customViews: customViews.map((v) => ({ name: v.name, source: v.source, mtimeMs: v.mtimeMs })),
          broken,
        })

        if (sig === lastSig) return
        lastSig = sig

        const compiled: Record<string, CompiledCustomView> = {}

        await Promise.all(
          customViews.map(async (v) => {
            compiled[v.name] = await compileCustomView(v)
          }),
        )

        if (!signal.aborted) {
          send({ kind: "files", boards, customViews, compiled, ...(broken ? { broken } : {}) })
        }
      } finally {
        reading = false
      }
    }

    await new Promise<void>((done) => {
      if (signal.aborted) return done()
      void read()

      const timer = setInterval(() => void read(), 1000)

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
  failed: (_, error) => ({ kind: "failed", error }),
})
