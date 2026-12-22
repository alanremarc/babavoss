// The imagine program: spatial boards, tracked ones in blueprint state and local ones in the baba's own state

import type { ActContext, ActionDescriptor, ActResult, BabaProgram, BabaView, HostCapabilityClient } from "../../sdk/contracts/index.ts"
import { hostRefusal } from "../../sdk/core/calls.ts"
import { BOARD_EDITS, editBoard, slugify } from "./board-edits.ts"
import { isRecord, readBoard, sameBoard } from "./boards.ts"
import { createSharedBoards } from "./shared-boards.ts"
import { auditBoardLayout, boardKey, type BoardDocument, type BoardSource } from "./spatial.ts"

interface ImagineState {
  activeBoardKey: string | null
  history: string[]
  /** Local boards. A baba saved by an older imagine also holds tracked ones, until an edit or `import_boards` moves them. */
  boards: Record<string, BoardDocument>
}

const VALID_SOURCES = new Set<string>(["tracked", "local"])
const CANVAS_FOLDERS = [
  ["canvases", "tracked"],
  [".local/canvases", "local"],
] as const

function defaultState(): ImagineState {
  return { activeBoardKey: null, history: [], boards: {} }
}

export function createImagineBlueprint(host?: HostCapabilityClient | (() => HostCapabilityClient | undefined)): BabaProgram {
  let state: ImagineState = defaultState()
  const shared = createSharedBoards(() => getHost()?.blueprint)

  function getHost(): HostCapabilityClient | undefined {
    if (typeof host === "function") {
      return host()
    }
    if (host) {
      return host
    }
    if (typeof window !== "undefined") {
      return window.__babaHost
    }

    return undefined
  }

  function allBoards(): Readonly<Record<string, BoardDocument>> {
    return { ...state.boards, ...shared.boards }
  }

  function linksOf(targetKey: string): { readonly outgoing: string[]; readonly incoming: string[] } {
    const boards = allBoards()
    const board = boards[targetKey]
    const outgoing = board
      ? [...new Set(board.widgets.filter((w) => w.link).map((w) => boardKey(w.link!.source, w.link!.slug)))]
      : []
    const incoming: string[] = []

    for (const [k, b] of Object.entries(boards)) {
      if (k !== targetKey && b.widgets.some((w) => w.link && boardKey(w.link.source, w.link.slug) === targetKey)) {
        incoming.push(k)
      }
    }

    return { outgoing, incoming }
  }

  /** The board a route names, else the open one. */
  function boardAt(route: string): BoardDocument | undefined {
    const [root, source, slug] = route.split("/").filter(Boolean)
    const boards = allBoards()

    return (root === "boards" ? boards[`${source}/${slug}`] : undefined) ?? boards[state.activeBoardKey ?? ""]
  }

  /** Tracked boards this baba holds and the project does not have, or has with other content. */
  function onlyHere(): BoardDocument[] {
    return Object.entries(state.boards)
      .filter(([key, board]) => board.source === "tracked" && !(shared.boards[key] && sameBoard(shared.boards[key], board)))
      .map(([, board]) => board)
  }

  async function readCanvasFiles(fs: HostCapabilityClient["fs"]): Promise<{ readonly found: BoardDocument[]; readonly unreadable: string[] }> {
    const found: BoardDocument[] = []
    const unreadable: string[] = []

    for (const [dir, source] of CANVAS_FOLDERS) {
      let entries: readonly string[]

      try {
        entries = (await fs.read({ path: dir, listDir: true, label: "List board files", kind: "read" })).entries ?? []
      } catch (err) {
        if (hostRefusal(err) !== null) {
          throw err
        }
        continue // no such folder
      }
      for (const file of entries.filter((name) => name.endsWith(".canvas.json"))) {
        const path = `${dir}/${file}`
        const { content } = await fs.read({ path, label: "Read board file", kind: "read" })
        let raw: unknown

        try {
          raw = JSON.parse(content ?? "")
        } catch {
          raw = undefined
        }
        const board = readBoard(raw, source, file.replace(/\.canvas\.json$/, ""))

        if (board) {
          found.push(board)
        } else {
          unreadable.push(path)
        }
      }
    }

    return { found, unreadable }
  }

  // Moves boards to where they are kept now. It never replaces a board and never changes a file.
  async function importBoards(fs: HostCapabilityClient["fs"]): Promise<ActResult> {
    const { found, unreadable } = await readCanvasFiles(fs)
    let added: string[] = []
    let different: string[] = []

    const add = (into: Record<string, BoardDocument>, board: BoardDocument): void => {
      const key = boardKey(board.source, board.slug)
      const present = into[key]

      if (!present) {
        into[key] = board
        added.push(key)
      } else if (!sameBoard(present, board)) {
        different.push(key)
      }
    }
    const tracked = [...found, ...onlyHere()].filter((board) => board.source === "tracked")

    if (tracked.length > 0) {
      const result = await shared.update((boards) => {
        added = []
        different = []
        for (const board of tracked) {
          add(boards, board)
        }

        return { ok: true }
      })
      if (!result.ok) {
        return result
      }
    }
    for (const board of onlyHere()) {
      let slug = board.slug

      for (let n = 2; state.boards[boardKey("local", slug)]; n += 1) {
        slug = `${board.slug}-${n}`
      }
      state.boards[boardKey("local", slug)] = { ...board, source: "local", slug }
      added.push(boardKey("local", slug))
    }
    state.boards = Object.fromEntries(Object.entries(state.boards).filter(([, board]) => board.source === "local"))
    for (const board of found.filter(({ source }) => source === "local")) {
      add(state.boards, board)
    }
    const parts = [
      `added ${added.length} boards${added.length > 0 ? ` (${added.join(", ")})` : ""}`,
      ...(different.length > 0 ? [`kept the present version of ${[...new Set(different)].join(", ")}`] : []),
      ...(unreadable.length > 0 ? [`could not read ${unreadable.join(", ")}`] : []),
    ]

    return { ok: true, summary: parts.join("; ") }
  }

  function buildActions(active: BoardDocument | undefined): readonly ActionDescriptor[] {
    const actions: ActionDescriptor[] = [
      {
        name: "create_board",
        description: "Create a board: tracked is kept by the project and shared with its other babas, local is kept by this baba",
        params: {
          source: { type: "tracked|local", required: false, description: "Default: local" },
          name: { type: "string", required: true, description: "Kebab-case board slug" },
          title: { type: "string", required: true },
          subtitle: { type: "string", required: false },
        },
      },
      {
        name: "import_boards",
        description: "Add the boards in canvases/*.canvas.json (tracked) and .local/canvases/*.canvas.json (local). Boards already here and the files stay as they are",
      },
    ]

    if (Object.keys(allBoards()).length > 0) {
      actions.push({
        name: "select_board",
        description: "Quietly open a board by key (<source>/<slug>) or empty string to return to picker",
        params: {
          board: { type: "string", required: true },
        },
      })
    }

    if (active) {
      actions.push(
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
      )

      if (active.widgets.length > 0) {
        actions.push(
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

    return actions
  }

  return {
    async view(route: string): Promise<BabaView> {
      await shared.pull()
      const current = boardAt(route)

      const boardSummaries = Object.entries(allBoards())
        .map(([key, b]) => {
          const refs = linksOf(key)

          return {
            key,
            source: b.source,
            slug: b.slug,
            title: b.title,
            subtitle: b.subtitle,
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
          ...(shared.problem ? { problem: `Tracked boards cannot be read: ${shared.problem}` } : {}),
          ...(onlyHere().length > 0 ? { notShared: onlyHere().map((b) => boardKey(b.source, b.slug)) } : {}),
        },
        actions: buildActions(current),
        links: boardSummaries.map((b) => `/boards/${b.key}`),
      }
    },

    async act(action: string, payload?: unknown, context?: ActContext): Promise<ActResult> {
      await shared.pull(true)
      const data = isRecord(payload) ? payload : {}

      if (action === "create_board") {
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

        if (allBoards()[key]) {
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
        if (source === "tracked") {
          const result = await shared.update((boards) => {
            if (boards[key]) {
              return { ok: false, status: 422, reason: `board "${key}" already exists` }
            }
            boards[key] = board

            return { ok: true }
          })

          if (!result.ok) {
            return result
          }
        } else {
          state.boards[key] = board
        }
        state.activeBoardKey = key

        return { ok: true, route: `/boards/${key}`, summary: `created board ${key}` }
      }

      if (action === "select_board") {
        const raw = typeof data.board === "string" ? data.board.trim() : ""

        if (!raw) {
          state.activeBoardKey = null
          state.history = []

          return { ok: true, quiet: true, route: "/", summary: "returned to board picker" }
        }
        if (!allBoards()[raw]) {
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

      if (action === "import_boards") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" }
        }
        try {
          return await importBoards(bridge.fs)
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) }
        }
      }

      if (!BOARD_EDITS.has(action)) {
        return { ok: false, status: 422, reason: `unknown action "${action}"` }
      }
      const board = boardAt(context?.route ?? "/")

      if (!board) {
        return { ok: false, status: 422, reason: "no active board — call create_board or select_board first" }
      }
      if (board.source === "local") {
        return editBoard(board, action, data, allBoards())
      }
      const key = boardKey(board.source, board.slug)
      const result = await shared.update((boards) => {
        const target = (boards[key] ??= JSON.parse(JSON.stringify(board)) as BoardDocument)

        return editBoard(target, action, data, { ...state.boards, ...boards })
      })

      return result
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
  window.__baba = createImagineBlueprint()
}
