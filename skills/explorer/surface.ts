// Phase 1 Surface VM logic for the explorer skill: journal explorations, stamped pieces, traces, strokes, tree reader, and git change map

import type { ActResult, HandleDescriptor, HostCapabilityClient, SurfaceGlobal, ViewSnapshot } from "../../sdk/contracts/index.ts"
import { hostRefusal } from "../../sdk/core/calls.ts"
import { extractLines, verifyPieceAgainstText, type KeptPiece } from "./pieces.ts"

export interface TraceEntry {
  readonly at: string
  readonly action: string
  readonly target: string
}

export interface Exploration {
  readonly id: number
  readonly question: string
  answer: string
  readonly createdAt: string
  readonly trace: TraceEntry[]
  readonly pieces: KeptPiece[]
  nextPieceId: number
}

export interface Stroke {
  readonly id: number
  readonly area: string
  readonly intent: string
  readonly files: string[]
  done: boolean
}

export interface OpenFileState {
  readonly path: string
  readonly lines: readonly string[]
  readonly totalLines: number
}

interface ExplorerState {
  nextExplorationId: number
  nextStrokeId: number
  activeExplorationId: number | null
  activeTab: "journal" | "reader" | "change"
  currentDir: string
  dirEntries: string[]
  openFile: OpenFileState | null
  changeBase: string
  changeFiles: string[]
  changeCommits: string[]
  explorations: Exploration[]
  strokes: Stroke[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function defaultState(): ExplorerState {
  return {
    nextExplorationId: 1,
    nextStrokeId: 1,
    activeExplorationId: null,
    activeTab: "journal",
    currentDir: ".",
    dirEntries: [],
    openFile: null,
    changeBase: "main",
    changeFiles: [],
    changeCommits: [],
    explorations: [],
    strokes: [],
  }
}

export function createExplorerSurface(host?: HostCapabilityClient): SurfaceGlobal {
  let state: ExplorerState = defaultState()

  function getHost(): HostCapabilityClient | undefined {
    if (host) {
      return host
    }
    if (typeof window !== "undefined") {
      return window.__surfaceHost
    }

    return undefined
  }

  function activeExploration(): Exploration | undefined {
    return state.explorations.find((e) => e.id === state.activeExplorationId)
  }

  function recordTrace(action: string, target: string): void {
    const exp = activeExploration()

    if (exp) {
      exp.trace.push({ at: new Date().toISOString(), action, target })
    }
  }

  function buildHandles(active: Exploration | undefined): readonly HandleDescriptor[] {
    const handles: HandleDescriptor[] = [
      {
        name: "explore",
        description: "Open a new exploration for one concrete question worth keeping",
        params: {
          question: { type: "string", required: true },
        },
      },
      {
        name: "list_dir",
        description: "List files in a workspace directory via host.fs.read",
        params: {
          path: { type: "string", required: false, description: "Relative directory path (default: .)" },
        },
      },
      {
        name: "read_file",
        description: "Open a workspace file in the reader via host.fs.read and record a trace entry",
        params: {
          path: { type: "string", required: true },
        },
      },
      {
        name: "read_change",
        description: "Inspect changed files and commits against a base ref via host.exec (git)",
        params: {
          base: { type: "string", required: false, description: "Base git ref (default: main)" },
        },
      },
      {
        name: "add_stroke",
        description: "Add a directory-altitude change stroke to the plan",
        params: {
          area: { type: "string", required: true, description: "Directory or module boundary" },
          intent: { type: "string", required: true, description: "What changes in this boundary" },
          files: { type: "string", required: false, description: "Comma-separated key files" },
        },
      },
      {
        name: "focus_tab",
        description: "Quietly switch active pane tab (journal|reader|change)",
        params: {
          tab: { type: "journal|reader|change", required: true },
        },
      },
    ]

    if (state.explorations.length > 0) {
      handles.push(
        {
          name: "select_exploration",
          description: "Quietly focus an exploration by id",
          params: { id: { type: "number", required: true } },
        },
        {
          name: "verify_pieces",
          description: "Re-read workspace files for all kept pieces to stamp hold|moved|changed|gone",
        },
      )
    }

    if (active) {
      handles.push(
        {
          name: "keep",
          description: "Stamp a decisive line range into the active exploration with why it decides the answer",
          params: {
            path: { type: "string", required: true },
            start: { type: "number", required: true },
            end: { type: "number", required: true },
            why: { type: "string", required: true },
            excerpt: { type: "string", required: false, description: "Optional explicit snippet if file wasn't read via host.fs" },
          },
        },
        {
          name: "answer",
          description: "Settle the active exploration's question with a concise answer",
          params: {
            text: { type: "string", required: true },
          },
        },
      )
    }

    if (state.strokes.length > 0) {
      handles.push({
        name: "toggle_stroke",
        description: "Mark a stroke done or pending",
        params: {
          id: { type: "number", required: true },
          done: { type: "boolean", required: true },
        },
      })
    }

    return handles
  }

  return {
    view(route: string): ViewSnapshot {
      const normalized = route.startsWith("/") ? route : `/${route}`
      const active = activeExploration() ?? null

      return {
        route: normalized,
        title: active ? `Explorer: ${active.question}` : `Explorer (${state.explorations.length} explorations)`,
        facts: {
          activeTab: state.activeTab,
          currentDir: state.currentDir,
          dirEntries: state.dirEntries,
          openFile: state.openFile,
          change: {
            base: state.changeBase,
            files: state.changeFiles,
            commits: state.changeCommits,
          },
          activeExplorationId: active?.id ?? null,
          active,
          explorations: state.explorations.map((e) => ({
            id: e.id,
            question: e.question,
            answered: e.answer.length > 0,
            pieces: e.pieces.length,
            stalePieces: e.pieces.filter((p) => p.status !== "hold").length,
          })),
          strokes: state.strokes,
        },
        handles: buildHandles(active ?? undefined),
        links: ["/journal", "/reader", "/change"],
      }
    },

    async act(handle: string, payload?: unknown): Promise<ActResult> {
      const data = isRecord(payload) ? payload : {}

      if (handle === "explore") {
        const question = typeof data.question === "string" ? data.question.trim() : ""

        if (!question) {
          return { ok: false, status: 422, reason: "question is required" }
        }
        const exp: Exploration = {
          id: state.nextExplorationId,
          question,
          answer: "",
          createdAt: new Date().toISOString(),
          trace: [{ at: new Date().toISOString(), action: "explore", target: question }],
          pieces: [],
          nextPieceId: 1,
        }
        state.nextExplorationId += 1
        state.explorations.unshift(exp)
        state.activeExplorationId = exp.id
        state.activeTab = "journal"

        return { ok: true, route: "/journal", summary: `opened exploration #${exp.id}` }
      }

      if (handle === "select_exploration") {
        const id = typeof data.id === "number" ? data.id : Number(data.id)
        const target = state.explorations.find((e) => e.id === id)

        if (!target) {
          return { ok: false, status: 422, reason: `exploration #${String(data.id)} not found` }
        }
        state.activeExplorationId = target.id

        return { ok: true, quiet: true, route: "/journal", summary: `focused exploration #${target.id}` }
      }

      if (handle === "focus_tab") {
        const tab = typeof data.tab === "string" ? data.tab : ""

        if (tab !== "journal" && tab !== "reader" && tab !== "change") {
          return { ok: false, status: 422, reason: `invalid tab "${tab}"` }
        }
        state.activeTab = tab

        return { ok: true, quiet: true, route: `/${tab}`, summary: `focused ${tab}` }
      }

      if (handle === "list_dir") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" }
        }
        const dirPath = typeof data.path === "string" && data.path.trim() ? data.path.trim() : "."
        try {
          const res = await bridge.fs.read({ path: dirPath, listDir: true, label: "List files", kind: "read" })
          state.currentDir = dirPath
          state.dirEntries = [...(res.entries ?? [])].filter((name) => name !== ".git" && name !== "node_modules")
          recordTrace("list_dir", dirPath)

          return { ok: true, route: "/", summary: `listed ${state.dirEntries.length} entries in ${dirPath}` }
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) }
        }
      }

      if (handle === "read_file") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" }
        }
        const filePath = typeof data.path === "string" ? data.path.trim() : ""

        if (!filePath) {
          return { ok: false, status: 422, reason: "path is required" }
        }
        try {
          const res = await bridge.fs.read({ path: filePath, label: "Open file", kind: "read" })
          const content = res.content ?? ""
          const lines = content.replace(/\r\n/g, "\n").split("\n")
          state.openFile = { path: filePath, lines, totalLines: lines.length }
          state.activeTab = "reader"
          recordTrace("read_file", filePath)

          return { ok: true, route: "/reader", summary: `read ${filePath} (${lines.length} lines)` }
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) }
        }
      }

      if (handle === "read_change") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host.exec unavailable" }
        }
        const base = typeof data.base === "string" && data.base.trim() ? data.base.trim() : "main"
        try {
          const filesRes = await bridge.exec({ command: "git", args: ["diff", "--name-status", base], label: "Read changed files", kind: "read" })
          const logRes = await bridge.exec({ command: "git", args: ["log", "--oneline", `${base}..HEAD`], label: "Read commits", kind: "read" })
          state.changeBase = base
          state.changeFiles = filesRes.stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
          state.changeCommits = logRes.stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
          state.activeTab = "change"
          recordTrace("read_change", base)

          return {
            ok: true,
            route: "/change",
            summary: `read change vs ${base} (${state.changeFiles.length} files, ${state.changeCommits.length} commits)`,
          }
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) }
        }
      }

      if (handle === "add_stroke") {
        const area = typeof data.area === "string" ? data.area.trim() : ""
        const intent = typeof data.intent === "string" ? data.intent.trim() : ""

        if (!area || !intent) {
          return { ok: false, status: 422, reason: "both area and intent are required" }
        }
        const files =
          typeof data.files === "string"
            ? data.files
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : []
        const stroke: Stroke = {
          id: state.nextStrokeId,
          area,
          intent,
          files,
          done: false,
        }
        state.nextStrokeId += 1
        state.strokes.push(stroke)

        return { ok: true, route: "/change", summary: `added stroke #${stroke.id} (${area})` }
      }

      if (handle === "toggle_stroke") {
        const id = typeof data.id === "number" ? data.id : Number(data.id)
        const stroke = state.strokes.find((s) => s.id === id)

        if (!stroke) {
          return { ok: false, status: 422, reason: `stroke #${String(data.id)} not found` }
        }
        stroke.done = Boolean(data.done)

        return { ok: true, route: "/change", summary: `stroke #${stroke.id} -> ${stroke.done ? "done" : "pending"}` }
      }

      if (handle === "verify_pieces") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" }
        }
        let checked = 0
        let stale = 0

        for (const exp of state.explorations) {
          for (const piece of exp.pieces) {
            checked += 1
            let text: string | null = null

            try {
              const read = await bridge.fs.read({ path: piece.path, label: "Check kept piece", kind: "read" })
              text = typeof read.content === "string" ? read.content : null
            } catch (err) {
              const refusal = hostRefusal(err)

              if (refusal !== null) {
                return { ok: false, status: 422, reason: refusal }
              }
              text = null
            }

            const verdict = verifyPieceAgainstText(piece, text)
            piece.status = verdict.status
            if (verdict.movedTo) {
              piece.movedTo = verdict.movedTo
            } else {
              delete piece.movedTo
            }
            if (verdict.status !== "hold") {
              stale += 1
            }
          }
        }

        return { ok: true, route: "/journal", summary: `verified ${checked} pieces (${stale} changed/moved/gone)` }
      }

      const exp = activeExploration()

      if (!exp) {
        return { ok: false, status: 422, reason: "no active exploration — call explore first" }
      }

      if (handle === "keep") {
        const path = typeof data.path === "string" ? data.path.trim() : ""
        const start = typeof data.start === "number" ? data.start : Number(data.start)
        const end = typeof data.end === "number" ? data.end : Number(data.end)
        const why = typeof data.why === "string" ? data.why.trim() : ""

        if (!path || !why || !Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
          return { ok: false, status: 422, reason: "path, valid 1-based start<=end, and why are required" }
        }

        let excerpt = typeof data.excerpt === "string" ? data.excerpt : ""

        if (!excerpt && state.openFile?.path === path) {
          excerpt = extractLines(state.openFile.lines.join("\n"), start, end)
        }
        if (!excerpt) {
          const bridge = getHost()

          if (bridge) {
            try {
              const file = await bridge.fs.read({ path, label: "Read kept piece", kind: "read" })

              if (typeof file.content === "string") {
                excerpt = extractLines(file.content, start, end)
              }
            } catch {
              // Keep with empty excerpt if unreadable
            }
          }
        }

        const piece: KeptPiece = {
          id: exp.nextPieceId,
          path,
          start,
          end,
          why,
          excerpt,
          status: "hold",
        }
        exp.nextPieceId += 1
        exp.pieces.push(piece)
        recordTrace("keep", `${path}:${start}-${end}`)

        return { ok: true, route: "/journal", summary: `kept piece #${piece.id} (${path}:${start}-${end})` }
      }

      if (handle === "answer") {
        const text = typeof data.text === "string" ? data.text.trim() : ""

        if (!text) {
          return { ok: false, status: 422, reason: "answer text cannot be empty" }
        }
        exp.answer = text
        recordTrace("answer", text.slice(0, 60))

        return { ok: true, route: "/journal", summary: `settled exploration #${exp.id}` }
      }

      return { ok: false, status: 422, reason: `unknown handle "${handle}"` }
    },

    dump(): unknown {
      return JSON.parse(JSON.stringify(state))
    },

    load(snapshot: unknown): void {
      if (!isRecord(snapshot)) {
        state = defaultState()

        return
      }
      state = {
        nextExplorationId: typeof snapshot.nextExplorationId === "number" ? snapshot.nextExplorationId : 1,
        nextStrokeId: typeof snapshot.nextStrokeId === "number" ? snapshot.nextStrokeId : 1,
        activeExplorationId: typeof snapshot.activeExplorationId === "number" ? snapshot.activeExplorationId : null,
        activeTab:
          snapshot.activeTab === "reader" || snapshot.activeTab === "change" ? snapshot.activeTab : "journal",
        currentDir: typeof snapshot.currentDir === "string" ? snapshot.currentDir : ".",
        dirEntries: Array.isArray(snapshot.dirEntries)
          ? snapshot.dirEntries.filter((x): x is string => typeof x === "string")
          : [],
        openFile: isRecord(snapshot.openFile) ? (JSON.parse(JSON.stringify(snapshot.openFile)) as OpenFileState) : null,
        changeBase: typeof snapshot.changeBase === "string" ? snapshot.changeBase : "main",
        changeFiles: Array.isArray(snapshot.changeFiles)
          ? snapshot.changeFiles.filter((x): x is string => typeof x === "string")
          : [],
        changeCommits: Array.isArray(snapshot.changeCommits)
          ? snapshot.changeCommits.filter((x): x is string => typeof x === "string")
          : [],
        explorations: Array.isArray(snapshot.explorations)
          ? (JSON.parse(JSON.stringify(snapshot.explorations)) as Exploration[])
          : [],
        strokes: Array.isArray(snapshot.strokes)
          ? (JSON.parse(JSON.stringify(snapshot.strokes)) as Stroke[])
          : [],
      }
    },
  }
}

if (typeof window !== "undefined") {
  window.__surface = createExplorerSurface()
}
