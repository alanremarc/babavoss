// Phase 1 Surface VM logic for the imagine skill: spatial boards, relative topology, overlap audit/resolve, nested board links, and canvas file sync

import type { ActResult, HandleDescriptor, HostCapabilityClient, SurfaceGlobal, ViewSnapshot } from "../../src/contracts/index.ts"
import {
  auditBoardLayout,
  boardFilePath,
  boardKey,
  computeRelativePlacement,
  defaultWidgetSize,
  resolveBoardOverlaps,
  type BoardDocument,
  type BoardSource,
  type EdgeLink,
  type EdgeTone,
  type PlacementSide,
  type Salience,
  type WidgetKind,
  type WidgetNode,
} from "./spatial.ts"

interface ImagineState {
  activeBoardKey: string | null
  history: string[]
  boards: Record<string, BoardDocument>
}

const VALID_SOURCES = new Set<string>(["tracked", "local"])
const VALID_SIDES = new Set<string>(["right", "left", "below", "above"])
const VALID_SALIENCE = new Set<string>(["foreground", "normal", "background"])
const VALID_KINDS = new Set<string>(["note", "metric", "stack", "table", "barlist"])
const VALID_TONES = new Set<string>(["neutral", "accent", "warn", "danger"])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function defaultState(): ImagineState {
  return { activeBoardKey: null, history: [], boards: {} }
}

function slugify(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export function createImagineSurface(host?: HostCapabilityClient | (() => HostCapabilityClient | undefined)): SurfaceGlobal {
  let state: ImagineState = defaultState()

  function getHost(): HostCapabilityClient | undefined {
    if (typeof host === "function") {
      return host()
    }
    if (host) {
      return host
    }
    if (typeof window !== "undefined") {
      return window.__surfaceHost
    }

    return undefined
  }

  function linksOf(targetKey: string): { readonly outgoing: string[]; readonly incoming: string[] } {
    const board = state.boards[targetKey]
    const outgoing = board
      ? [...new Set(board.widgets.filter((w) => w.link).map((w) => boardKey(w.link!.source, w.link!.slug)))]
      : []
    const incoming: string[] = []

    for (const [k, b] of Object.entries(state.boards)) {
      if (k !== targetKey && b.widgets.some((w) => w.link && boardKey(w.link.source, w.link.slug) === targetKey)) {
        incoming.push(k)
      }
    }

    return { outgoing, incoming }
  }

  function activeBoard(): BoardDocument | undefined {
    return state.activeBoardKey ? state.boards[state.activeBoardKey] : undefined
  }

  function buildHandles(active: BoardDocument | undefined): readonly HandleDescriptor[] {
    const handles: HandleDescriptor[] = [
      {
        name: "create_board",
        description: "Create a new spatial board (source: tracked in canvases/ or local in .local/canvases/)",
        params: {
          source: { type: "tracked|local", required: false, description: "Default: local" },
          name: { type: "string", required: true, description: "Kebab-case board slug" },
          title: { type: "string", required: true },
          subtitle: { type: "string", required: false },
        },
      },
      {
        name: "sync_boards",
        description: "Load *.canvas.json files from canvases/ and .local/canvases/ via host.fs.read",
      },
    ]

    if (Object.keys(state.boards).length > 0) {
      handles.push({
        name: "select_board",
        description: "Quietly open a board by key (<source>/<slug>) or empty string to return to picker",
        params: {
          board: { type: "string", required: true },
        },
      })
    }

    if (active) {
      handles.push(
        {
          name: "place_near",
          description: "Place a typed widget semantically near an anchor widget with automatic sizing when w=0 h=0",
          params: {
            id: { type: "string", required: false },
            title: { type: "string", required: true },
            kind: { type: "note|metric|stack|table|barlist", required: false },
            body: { type: "string", required: false },
            salience: { type: "foreground|normal|background", required: false },
            anchor: { type: "string", required: false, description: "Anchor widget id (empty for first widget)" },
            side: { type: "right|left|below|above", required: false },
            w: { type: "number", required: false },
            h: { type: "number", required: false },
          },
        },
        {
          name: "save_board",
          description: "Write active board JSON to canvases/ or .local/canvases/ via host.fs.write",
        },
      )

      if (active.widgets.length > 0) {
        handles.push(
          {
            name: "move_widget",
            description: "Move or resize an existing widget",
            params: {
              id: { type: "string", required: true },
              x: { type: "number", required: false },
              y: { type: "number", required: false },
              w: { type: "number", required: false },
              h: { type: "number", required: false },
              salience: { type: "foreground|normal|background", required: false },
            },
          },
          {
            name: "remove_widget",
            description: "Remove a widget and its connected edges",
            params: { id: { type: "string", required: true } },
          },
          {
            name: "connect",
            description: "Connect two widgets with a labeled directed edge",
            params: {
              from: { type: "string", required: true },
              to: { type: "string", required: true },
              label: { type: "string", required: false },
              tone: { type: "neutral|accent|warn|danger", required: false },
            },
          },
          {
            name: "link_board",
            description: "Link a widget to an existing nested child board",
            params: {
              widget: { type: "string", required: true },
              target: { type: "string", required: true, description: "Target board key (<source>/<slug>)" },
            },
          },
          {
            name: "resolve_overlaps",
            description: "Deterministically push overlapping widgets apart to achieve zero-collision geometry",
          },
        )
      }
    }

    return handles
  }

  return {
    view(route: string): ViewSnapshot {
      const normalized = route.startsWith("/") ? route : `/${route}`
      const parts = normalized.split("/").filter(Boolean)
      let current = activeBoard()

      if (parts[0] === "boards" && parts[1] && parts[2]) {
        const key = `${parts[1]}/${parts[2]}`

        if (state.boards[key]) {
          current = state.boards[key]
        }
      }

      const boardSummaries = Object.entries(state.boards)
        .map(([key, b]) => {
          const refs = linksOf(key)

          return {
            key,
            source: b.source,
            slug: b.slug,
            title: b.title,
            subtitle: b.subtitle,
            file: boardFilePath(b.source, b.slug),
            widgets: b.widgets.length,
            edges: b.edges.length,
            outgoing: refs.outgoing,
            incoming: refs.incoming,
          }
        })
        .sort((a, b) => a.key.localeCompare(b.key))

      const activeKey = current ? boardKey(current.source, current.slug) : null
      const activeDetail = current
        ? {
            key: activeKey,
            source: current.source,
            slug: current.slug,
            title: current.title,
            subtitle: current.subtitle,
            file: boardFilePath(current.source, current.slug),
            widgets: current.widgets,
            edges: current.edges,
            layout: auditBoardLayout(current.widgets, current.edges),
            links: linksOf(activeKey!),
          }
        : null

      return {
        route: activeKey ? `/boards/${activeKey}` : "/",
        title: current ? `Imagine: ${current.title}` : `Imagine (${boardSummaries.length} boards)`,
        facts: {
          activeBoardKey: activeKey,
          history: state.history,
          boards: boardSummaries,
          active: activeDetail,
        },
        handles: buildHandles(current),
        links: boardSummaries.map((b) => `/boards/${b.key}`),
      }
    },

    async act(handle: string, payload?: unknown): Promise<ActResult> {
      const data = isRecord(payload) ? payload : {}

      if (handle === "create_board") {
        const sourceRaw = typeof data.source === "string" ? data.source.trim().toLowerCase() : "local"

        if (!VALID_SOURCES.has(sourceRaw)) {
          return { ok: false, status: 422, reason: `invalid source "${sourceRaw}" (expected tracked|local)` }
        }
        const source = sourceRaw as BoardSource
        const slug = slugify(typeof data.name === "string" ? data.name : "")
        const title = typeof data.title === "string" ? data.title.trim() : ""

        if (!slug || !title) {
          return { ok: false, status: 422, reason: "name (slug) and title are required" }
        }
        const key = boardKey(source, slug)

        if (state.boards[key]) {
          return { ok: false, status: 422, reason: `board "${key}" already exists` }
        }
        const board: BoardDocument = {
          source,
          slug,
          title,
          subtitle: typeof data.subtitle === "string" ? data.subtitle.trim() : "",
          widgets: [],
          edges: [],
        }
        state.boards[key] = board
        state.activeBoardKey = key

        return { ok: true, route: `/boards/${key}`, summary: `created board ${key}` }
      }

      if (handle === "select_board") {
        const raw = typeof data.board === "string" ? data.board.trim() : ""

        if (!raw) {
          state.activeBoardKey = null
          state.history = []

          return { ok: true, quiet: true, route: "/", summary: "returned to board picker" }
        }
        if (!state.boards[raw]) {
          return { ok: false, status: 422, reason: `board "${raw}" not found` }
        }
        if (state.activeBoardKey && state.activeBoardKey !== raw) {
          if (state.history[state.history.length - 1] === raw) {
            state.history.pop()
          } else {
            state.history.push(state.activeBoardKey)
          }
        }
        state.activeBoardKey = raw

        return { ok: true, quiet: true, route: `/boards/${raw}`, summary: `opened board ${raw}` }
      }

      if (handle === "sync_boards") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" }
        }
        let loaded = 0

        for (const [dir, source] of [
          ["canvases", "tracked"],
          [".local/canvases", "local"],
        ] as const) {
          let entries: readonly string[] = []

          try {
            const list = await bridge.fs.read({ path: dir, listDir: true })
            entries = list.entries ?? []
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)

            if (msg.toLowerCase().includes("denied") || msg.toLowerCase().includes("grant")) {
              return { ok: false, status: 422, reason: msg }
            }
            continue
          }

          for (const file of entries) {
            if (!file.endsWith(".canvas.json")) {
              continue
            }
            try {
              const read = await bridge.fs.read({ path: `${dir}/${file}` })
              const parsed = JSON.parse(read.content ?? "{}") as unknown

              if (isRecord(parsed) && typeof parsed.title === "string") {
                const slug = file.replace(/\.canvas\.json$/, "")
                const key = boardKey(source, slug)
                state.boards[key] = {
                  source,
                  slug,
                  title: parsed.title,
                  subtitle: typeof parsed.subtitle === "string" ? parsed.subtitle : "",
                  widgets: Array.isArray(parsed.widgets) ? (parsed.widgets as WidgetNode[]) : [],
                  edges: Array.isArray(parsed.edges) ? (parsed.edges as EdgeLink[]) : [],
                }
                loaded += 1
              }
            } catch {
              // Skip invalid canvas JSON
            }
          }
        }

        return { ok: true, route: state.activeBoardKey ? `/boards/${state.activeBoardKey}` : "/", summary: `synced ${loaded} boards from workspace` }
      }

      const board = activeBoard()

      if (!board) {
        return { ok: false, status: 422, reason: "no active board — call create_board or select_board first" }
      }

      const activeKey = boardKey(board.source, board.slug)

      if (handle === "save_board") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.write unavailable" }
        }
        const path = boardFilePath(board.source, board.slug)
        try {
          await bridge.fs.write({ path, content: `${JSON.stringify(board, null, 2)}\n` })

          return { ok: true, route: `/boards/${activeKey}`, summary: `saved ${path}` }
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) }
        }
      }

      if (handle === "place_near") {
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

      if (handle === "move_widget") {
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

      if (handle === "remove_widget") {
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

      if (handle === "connect") {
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

      if (handle === "link_board") {
        const widgetId = typeof data.widget === "string" ? data.widget.trim() : ""
        const targetKey = typeof data.target === "string" ? data.target.trim() : ""
        const widget = board.widgets.find((w) => w.id === widgetId)
        const target = state.boards[targetKey]

        if (!widget) {
          return { ok: false, status: 422, reason: `widget "${widgetId}" not found` }
        }
        if (!target) {
          return { ok: false, status: 422, reason: `target board "${targetKey}" must exist before linking` }
        }
        widget.link = { source: target.source, slug: target.slug }

        return { ok: true, route: `/boards/${activeKey}`, summary: `linked ${widgetId} -> ${targetKey}` }
      }

      if (handle === "resolve_overlaps") {
        const moved = resolveBoardOverlaps(board.widgets)

        return { ok: true, route: `/boards/${activeKey}`, summary: `resolved overlaps (${moved} adjustments)` }
      }

      return { ok: false, status: 422, reason: `unknown handle "${handle}"` }
    },

    dump(): unknown {
      return JSON.parse(JSON.stringify(state))
    },

    load(snapshot: unknown): void {
      if (!isRecord(snapshot) || !isRecord(snapshot.boards)) {
        state = defaultState()

        return
      }
      state = {
        activeBoardKey: typeof snapshot.activeBoardKey === "string" ? snapshot.activeBoardKey : null,
        history: Array.isArray(snapshot.history) ? snapshot.history.filter((x): x is string => typeof x === "string") : [],
        boards: JSON.parse(JSON.stringify(snapshot.boards)) as Record<string, BoardDocument>,
      }
    },
  }
}

if (typeof window !== "undefined") {
  window.__surface = createImagineSurface()

  if (!window.__SURFACE_HEADLESS) {
    void import("./ui/index.tsx").then(({ mountImagineUi }) => {
      mountImagineUi()
    })
  }
}
