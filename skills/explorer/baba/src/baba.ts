// Explorer: the project's tree read four ways, through one baba. What is there: a lazy tree, a reader with tabs, a
// file-name search. What changed: the standing map from the trunk to the working tree, and any other base asked for,
// with reach, entries and a story of commits. What was learned: explorations, each a question with its trace, pieces
// and answer, whose pieces say by themselves whether they still hold. What is planned: strokes at directory altitude,
// each told how many of its paths the change already touches. The journal and strokes outlive the session as files
// under the project's state directory, shared by every session and worktree; nothing is written into the repository.
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { action, detail, isPerson, baba, view, type Call, type Routes, type Update } from "babavoss/core"
import { nodeDiskIO, type DirEntry, type DiskIO, type FileView } from "./disk.ts"
import { folder, memory, STATES, type Exploration, type Kind, type Memory, type Piece, type Kept, type Store, type Stroke, type Traced } from "./journal.ts"
import { blasted, deep, oneLine, pages, pathOf, reachOf, readMap, slugged, whole, type Blast, type Read } from "./maps.ts"
import { countOf, parseLines, saidLines, stamp, statusOf } from "./pieces.ts"
import { repo, type Git } from "./repo.ts"

type Tab = { path: string; pinned: boolean }
/** A map as the model knows it: its name, the base asked for, and when it was last read; the map itself is kept beside the model. */
type Slot = { name: string; asked: string; t: number }
export type Model = {
  expanded: string[]
  tabs: Tab[]
  /** The file the agent last opened on the person's pane, and how many times it has pointed: a page follows the count, never the person's other tab. */
  pointed: { path: string; n: number }
  hidden: boolean
  query: string
  /** The memory as last read from the store, with this session's own writes on top until the store has them. */
  explorations: Exploration[]
  strokes: Stroke[]
  /** The session's current exploration; 0 for none. */
  current: number
  maps: Slot[]
  reading: string[]
  /** The path last asked `reach` of; "" for none. */
  reached: string
  /** Moves when the working tree is heard to change, so every view that reads it is read again. */
  stirred: number
}
type Command =
  | { kind: "read"; name: string; asked: string }
  | { kind: "remember" }
  | { kind: "listen" }
  | { kind: "write"; record: Kind; value: Kept; was: Kept | undefined }
type Event =
  | { kind: "read"; read: Read; t: number }
  | { kind: "failed"; name: string; text: string }
  | { kind: "loaded"; memory: Memory }
  | { kind: "stale"; record: Kind; n: number; memory: Memory }
  | { kind: "stirred"; t: number }
  | { kind: "none" }
type Result = Update<Model, Command>

/** The map that stands from the start: the branch, from where it left the branch the work leaves from, to the working tree. */
const STANDING = "branch"
/** How many maps stand at once: the standing one and a few asked for. */
const MOST = 4
/** How many trace lines an exploration keeps, newest last; it says how many it let go. */
const TRACE = 120
/** How many search hits the overview names. */
const HITS = 12
const MAX_RECENT_TABS = 12

const HOW =
  "Explorer is the project's memory of its own tree. `explore question=` opens an exploration and makes it current; while it is open, `map`, `reach`, `search` and `open` each leave one trace line in it, and `keep path= lines=A-B why=` keeps a place that answers it. A piece says by itself whether it still holds, moved (and where), changed or is gone, by reading the tree: no one vouches for it. `answer` closes an exploration. A stroke is a change planned at the altitude of directories; it is told how many of its paths the standing map already touches. Read files and search their text with your own tools: Explorer maps, remembers and shows."

const one = (text: string) => text.replace(/\s+/g, " ").trim()
const clip = (text: string, most = 140) => (text.length > most ? `${text.slice(0, most - 1)}…` : text)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
const parentsOf = (path: string) => path.split("/").map((_, i, all) => all.slice(0, i).join("/"))
const under = (path: string, dir: string) => dir === "" || path === dir || path.startsWith(`${dir}/`)
const pathOfPiece = (piece: Piece) => `${piece.path}${piece.lines.from ? `:${saidLines(piece.lines)}` : ""}`
/** Where a file reads: its path as it stands, never escaped here; `baba` and the page escape it on the way in. */
const routeOf = (path: string) => `/open/${path}`

/** The baba over a project: `store` keeps the memory, `disk` reads the tree, `git` reads the change. Each is a stand-in in specs. */
export function createExplorer(options: { project?: string; store?: Store; disk?: DiskIO; git?: Git } = {}) {
  const project = resolve(options.project ?? process.env.BABAVOSS_PROJECT_DIR ?? process.cwd())
  const stateDir = process.env.BABAVOSS_PROJECT_STATE_DIR
  const store = options.store ?? (stateDir ? folder(stateDir) : memory())
  const io = options.disk ?? nodeDiskIO
  const git = options.git ?? repo(project)
  const reader = pages(git)
  /** The maps as read, beside the model: a map is large, and is read afresh at each start. */
  const blasts = new Map<string, Blast>()

  const abs = (rel: string) => (rel ? join(project, rel) : project)
  const escapes = (rel: string) => rel.startsWith("..") || isAbsolute(rel)
  /** Whether a path, its symlinks followed, stays in the project: a path not there yet is judged by its nearest parent that is. */
  const stays = (target: string) => {
    const root = io.realPath(project) ?? project
    let at = target

    while (io.realPath(at) === undefined && dirname(at) !== at) at = dirname(at)

    return !escapes(relative(root, io.realPath(at) ?? at))
  }
  /** A path as the project names it, relative to its root ("" the root); undefined where it is outside the project, by name or by a symlink. */
  const relOf = (raw: string): string | undefined => {
    const trimmed = raw.trim().replace(/^\.\/+/, "").replace(/\/+$/, "")
    const target = isAbsolute(trimmed) ? resolve(trimmed) : resolve(project, trimmed || ".")
    const rel = relative(project, target)

    return escapes(rel) || !stays(target) ? undefined : rel
  }
  const blastOf = (m: Model, name: string) => {
    const slot = m.maps.find((one) => one.name === name)
    const it = blasts.get(name)

    return slot && it && it.t === slot.t ? it : undefined
  }
  const standingMap = (m: Model) => blastOf(m, STANDING)
  /** What a piece stands as now, read from the tree. */
  const standOf = (piece: Piece) => {
    const kind = io.statKind(abs(piece.path))

    return statusOf(kind === "dir" ? "dir" : kind === "file" ? (io.readText(abs(piece.path)) ?? undefined) : undefined, piece.lines, piece.stamp)
  }
  const pieceView = (n: number, piece: Piece) => {
    const now = standOf(piece)

    return {
      k: piece.k,
      piece: pathOfPiece(piece),
      why: piece.why,
      status: now.status,
      ...(now.now && { now: saidLines(now.now) }),
      at: routeOf(piece.path),
      n,
    }
  }
  /** A stroke's paths, each told whether the standing map touches a file at or under it. */
  const touchOf = (m: Model, stroke: Stroke) => {
    const it = standingMap(m)
    const paths = stroke.paths.map((path) => ({ path, touched: it ? it.changes.filter((change) => under(change.path, path)).length : 0 }))

    return { paths, touched: paths.filter((one) => one.touched > 0).length, read: !!it }
  }
  const strokeRow = (m: Model, stroke: Stroke) => {
    const touch = touchOf(m, stroke)

    return { at: `/strokes/${stroke.n}`, n: stroke.n, title: stroke.title, state: stroke.state, touched: touch.read ? `${touch.touched} of ${stroke.paths.length} paths touched` : "map being read" }
  }
  const explorationRow = (e: Exploration) => ({ at: `/journal/${e.n}`, n: e.n, question: e.question, open: e.open, pieces: e.pieces.length })

  // The memory: a record changed in the model is written with the record it was made from, which the store must still hold.
  const kept = <K extends Kind>(m: Model, record: K, value: Memory[K][number], was: Memory[K][number] | undefined) => {
    const list = m[record] as Kept[]
    const next = [...list.filter((it) => it.n !== value.n), value].sort((a, b) => a.n - b.n)

    return { model: { ...m, [record]: next } as Model, command: { kind: "write" as const, record, value, was } }
  }
  const explorationOf = (m: Model, n: number) => m.explorations.find((it) => it.n === n)
  /** A traced call leaves one line in the session's current exploration, where one is open and the agent called. */
  const traced = (m: Model, call: Call, tool: string, args: string, result: string, commands: Command[] = []): Result => {
    const e = explorationOf(m, m.current)

    if (isPerson(call.actor) || !e?.open) return { model: m, ...(commands.length && { commands }) }

    const line: Traced = { tool, args: clip(one(args), 160), result: clip(one(result)), t: call.t ?? 0 }
    const trace = [...e.trace, line]
    const over = Math.max(0, trace.length - TRACE)
    const written = kept(m, "explorations", { ...e, v: e.v + 1, trace: trace.slice(over), dropped: e.dropped + over }, e)

    return { model: written.model, commands: [...commands, written.command] }
  }
  /** The newest record of each, whoever wrote it: the store's, unless this session holds a newer one it has not yet written. */
  const merged = <T extends Kept>(mine: T[], theirs: T[]) => {
    const byN = new Map(theirs.map((it) => [it.n, it]))

    for (const it of mine) if ((byN.get(it.n)?.v ?? 0) < it.v) byN.set(it.n, it)

    return [...byN.values()].sort((a, b) => a.n - b.n)
  }

  // What is there: the tree and the reader.
  const openTarget = (m: Model, raw: string, pin: boolean, call: Call): Result => {
    const rel = relOf(raw)

    if (!raw.trim()) return { refused: "name a path: a file opens on the person's pane, a directory unfolds in the tree" }
    if (rel === undefined) return { refused: `${raw} is outside the project` }

    const kind = io.statKind(abs(rel))

    if (!kind) return { refused: `no such path: ${rel}` }

    const expanded = [...new Set([...m.expanded, ...parentsOf(rel), ...(kind === "dir" ? [rel] : [])])]

    if (kind === "dir") return traced({ ...m, expanded }, call, "open", rel || ".", "unfolded the directory")

    const there = m.tabs.find((tab) => tab.path === rel)
    const preview = m.tabs.findIndex((tab) => !tab.pinned)
    const tabs = there
      ? m.tabs.map((tab) => (tab.path === rel ? { ...tab, pinned: tab.pinned || pin } : tab))
      : !pin && preview >= 0
        ? m.tabs.map((tab, i) => (i === preview ? { path: rel, pinned: false } : tab))
        : [...m.tabs, { path: rel, pinned: pin }].slice(-MAX_RECENT_TABS)
    const file = io.readFile(abs(rel))
    const said = file.kind === "text" ? `${file.languageLabel}, ${plural(file.lines, "line")}` : file.kind

    const pointed = isPerson(call.actor) ? m.pointed : { path: rel, n: m.pointed.n + 1 }

    return traced({ ...m, expanded, tabs, pointed }, call, "open", rel, `opened on the person's pane: ${said}`)
  }

  const explore = action({
    name: "explore",
    description: "open an exploration of one question and make it this session's current one; what you then map, reach, search, open and keep is traced in it",
    subject: {},
    inputs: { question: { type: "string", kind: "line" } },
    agentOnly: true,
    update: (m: Model, { question }, call): Result => {
      const asked = one(question)

      if (!asked) return { refused: "ask a question: what you want to learn of the tree, in one line" }

      const n = Math.max(0, ...m.explorations.map((it) => it.n)) + 1
      const written = kept(m, "explorations", { n, v: 1, question: asked, answer: "", open: true, pieces: [], trace: [], dropped: 0, t: call.t ?? 0 }, undefined)

      return { model: { ...written.model, current: n }, commands: [written.command] }
    },
  })

  const keep = action({
    name: "keep",
    description: "keep a place that answers the open exploration: a file or directory, its lines (A-B, or none for the whole), and why in one line; the text it points at is stamped",
    subject: {},
    inputs: {
      path: { type: "string", kind: "path" },
      lines: { type: "string", optional: true },
      why: { type: "string", kind: "line" },
      n: { type: "number", optional: true },
    },
    agentOnly: true,
    update: (m: Model, args, call): Result => {
      const n = args.n ?? m.current
      const e = explorationOf(m, n)

      if (!e && args.n === undefined) return { refused: "no exploration is open: ask first with `explore question=…`, then keep the places that answer it" }
      if (!e) return { refused: `no exploration ${n}` }
      if (!e.open) return { refused: `exploration ${n} is answered: \`reopen n=${n}\` to keep more in it, or \`explore question=…\` to ask a new one` }

      const rel = relOf(args.path)

      if (rel === undefined || !args.path.trim()) return { refused: `${args.path} is outside the project: a piece is a place in this tree` }

      const kind = io.statKind(abs(rel))
      const lines = parseLines(args.lines ?? "")
      const why = one(args.why)

      if (!kind) return { refused: `no such path: ${rel}` }
      if (!lines) return { refused: `lines are A-B or one line number, counted from 1: not ${args.lines}` }
      if (!why) return { refused: "say why in one line: what this place decides for the question" }
      if (kind === "dir" && lines.from) return { refused: `${rel} is a directory: keep it whole, with no lines` }

      const text = kind === "file" ? io.readText(abs(rel)) : undefined

      if (kind === "file" && text === undefined) return { refused: `${rel} cannot be read to stamp it: too large, or not text` }

      const stamped = text === undefined ? undefined : stamp(text, lines)

      if (text !== undefined && !stamped) return { refused: `lines ${saidLines(lines)} are outside ${rel}, which has ${countOf(text)} lines` }

      // The same place kept again is kept once, with the newer why.
      const same = e.pieces.find((piece) => piece.path === rel && piece.lines.from === lines.from && piece.lines.to === lines.to)
      const piece: Piece = { k: same?.k ?? Math.max(0, ...e.pieces.map((it) => it.k)) + 1, path: rel, lines, why, ...(stamped && { stamp: stamped }), t: call.t ?? 0 }
      const pieces = same ? e.pieces.map((it) => (it.k === same.k ? piece : it)) : [...e.pieces, piece]
      // Keeping is itself a trace line: what was kept, and why.
      const trace = [...e.trace, { tool: "keep", args: clip(pathOfPiece(piece), 160), result: clip(why), t: call.t ?? 0 }]
      const over = Math.max(0, trace.length - TRACE)
      const written = kept(m, "explorations", { ...e, v: e.v + 1, pieces, trace: trace.slice(over), dropped: e.dropped + over }, e)

      return { model: written.model, commands: [written.command] }
    },
  })

  const answer = action({
    name: "answer",
    description: "give exploration n its answer and close it; called again, it rewrites the answer",
    subject: {},
    inputs: { n: "number", text: { type: "string", kind: "markdown" } },
    agentOnly: true,
    update: (m: Model, { n, text }): Result => {
      const e = explorationOf(m, n)

      if (!e) return { refused: `no exploration ${n}` }
      if (!text.trim()) return { refused: "an answer says what was learned: give its text" }

      const written = kept(m, "explorations", { ...e, v: e.v + 1, answer: text.trim(), open: false }, e)

      return { model: written.model, commands: [written.command] }
    },
  })

  const reopen = action({
    name: "reopen",
    description: "open an answered exploration again and make it current; its answer stands until rewritten",
    subject: {},
    inputs: { n: "number" },
    agentOnly: true,
    update: (m: Model, { n }): Result => {
      const e = explorationOf(m, n)

      if (!e) return { refused: `no exploration ${n}` }
      if (e.open) return { model: { ...m, current: n } }

      const written = kept(m, "explorations", { ...e, v: e.v + 1, open: true }, e)

      return { model: { ...written.model, current: n }, commands: [written.command] }
    },
  })

  const forget = action({
    name: "forget",
    description: "remove piece k from exploration n",
    subject: {},
    inputs: { n: "number", k: "number" },
    update: (m: Model, { n, k }): Result => {
      const e = explorationOf(m, n)

      if (!e) return { refused: `no exploration ${n}` }
      if (!e.pieces.some((piece) => piece.k === k)) return { refused: `exploration ${n} keeps no piece ${k}` }

      const written = kept(m, "explorations", { ...e, v: e.v + 1, pieces: e.pieces.filter((piece) => piece.k !== k) }, e)

      return { model: written.model, commands: [written.command] }
    },
  })

  const stroke = action({
    name: "stroke",
    description: "lay a stroke (n=0) or rewrite stroke n whole: a title in one line, why, and the directories or files it will touch, separated by commas or spaces",
    subject: {},
    inputs: { n: "number", title: { type: "string", kind: "line" }, why: { type: "string", kind: "markdown" }, paths: "string" },
    update: (m: Model, args, call): Result => {
      const title = one(args.title)
      const raw = args.paths.split(/[\s,]+/).filter(Boolean)
      const paths = raw.map(relOf)
      const outside = raw.filter((_, i) => paths[i] === undefined)
      const there = args.n ? m.strokes.find((it) => it.n === args.n) : undefined

      if (args.n && !there) return { refused: `no stroke ${args.n}: n=0 lays a new one` }
      if (!title) return { refused: "a stroke has a title in one line" }
      if (!raw.length) return { refused: "name the paths the stroke will touch: directories, a few" }
      if (outside.length) return { refused: `outside the project: ${outside.join(", ")}` }

      const n = there?.n ?? Math.max(0, ...m.strokes.map((it) => it.n)) + 1
      const value: Stroke = { n, v: (there?.v ?? 0) + 1, title, why: args.why.trim(), paths: [...new Set(paths as string[])], state: there?.state ?? "planned", t: there?.t ?? call.t ?? 0 }
      const written = kept(m, "strokes", value, there)

      return { model: written.model, commands: [written.command] }
    },
  })

  const move = action({
    name: "move",
    description: "move stroke n to a state",
    subject: {},
    inputs: { n: "number", state: { type: "string", choices: [...STATES] } },
    update: (m: Model, { n, state }): Result => {
      const there = m.strokes.find((it) => it.n === n)

      if (!there) return { refused: `no stroke ${n}` }
      if (there.state === state) return { model: m }

      const written = kept(m, "strokes", { ...there, v: there.v + 1, state }, there)

      return { model: written.model, commands: [written.command] }
    },
  })

  const map = action({
    name: "map",
    description: "read a change's map from a base to the working tree: a branch (from where HEAD left it), a tag, a commit or a tree; a base already standing is read afresh",
    subject: {},
    inputs: { base: "string" },
    update: (m: Model, { base }, call): Result => {
      const asked = base.trim()

      if (!asked) return { refused: "name a base: a branch, a tag, a commit or a tree" }

      const there = m.maps.find((slot) => slot.asked === asked || slot.name === asked || slot.name === slugged(asked))
      const slot = there ?? { name: slugged(asked), asked, t: 0 }

      if (m.reading.includes(slot.name)) return { refused: `${slot.name} is being read: \`baba wait\` ends once it is` }

      // A new map takes the place of the oldest asked for once too many stand; the standing one stays.
      const asks = there ? m.maps : [...m.maps, slot]
      const maps = asks.length > MOST ? asks.filter((it) => it !== asks.find((one) => one.name !== STANDING)) : asks

      return traced({ ...m, maps, reading: [...m.reading, slot.name] }, call, "map", `base=${asked}`, `reading it; read at /maps/${slot.name}`, [{ kind: "read", name: slot.name, asked: slot.asked }])
    },
  })

  const reachAction = action({
    name: "reach",
    description: "who reaches a file or directory, by import or by a quoted path, at each distance, up to the package's entries; no change needed",
    subject: {},
    inputs: { path: { type: "string", kind: "path" } },
    update: (m: Model, { path }, call): Result => {
      const rel = relOf(path)
      const it = standingMap(m)

      if (rel === undefined) return { refused: `${path} is outside the project` }
      if (!io.statKind(abs(rel))) return { refused: `no such path: ${rel}` }
      if (!it) return { refused: "the tree's graph is being read: `baba wait`, then ask again" }

      const r = reachOf(it, rel)
      const said = r.files ? `${plural(r.files, "file")} reach it, ${r.rings}` : "nothing reaches it"

      return traced({ ...m, reached: rel }, call, "reach", rel || ".", `${said}${r.entries.length ? `; entries ${r.entries.join(", ")}` : ""}`)
    },
  })

  const search = action({
    name: "search",
    description: "find files and directories by name or path fragment (empty clears); file contents are your own tools' to search",
    subject: {},
    inputs: { query: "string" },
    update: (m: Model, { query }, call): Result => {
      const q = query.trim()

      if (!q) return { model: { ...m, query: "" } }

      const found = io.searchFiles(project, q, m.hidden)

      return traced({ ...m, query: q }, call, "search", q, found.hits.length ? `${found.hits.length}${found.capped ? "+" : ""} hits: ${found.hits.slice(0, 5).map((hit) => hit.relPath).join(", ")}` : "no hits")
    },
  })

  const open = action({
    name: "open",
    description: "open a file on the person's pane (a preview tab), or unfold a directory in the tree",
    subject: {},
    inputs: { path: { type: "string", kind: "path" } },
    update: (m: Model, { path }, call) => openTarget(m, path, false, call),
  })

  const pin = action({
    name: "pin",
    description: "open a file as a pinned tab, or pin its preview tab",
    subject: {},
    inputs: { path: { type: "string", kind: "path" } },
    quiet: true,
    update: (m: Model, { path }, call) => openTarget(m, path, true, call),
  })

  const close = action({
    name: "close",
    description: "close a file's tab",
    subject: {},
    inputs: { path: { type: "string", kind: "path" } },
    quiet: true,
    update: (m: Model, { path }): Result => {
      const rel = relOf(path)
      const i = m.tabs.findIndex((tab) => tab.path === rel)

      if (i < 0) return { refused: "that tab is not open" }

      const tabs = m.tabs.filter((_, at) => at !== i)

      return { model: { ...m, tabs } }
    },
  })

  const fold = action({
    name: "fold",
    description: "unfold or fold a directory in the tree; the root folds everything",
    subject: {},
    inputs: { path: { type: "string", kind: "path" } },
    quiet: true,
    update: (m: Model, { path }): Result => {
      const rel = relOf(path)

      if (rel === undefined) return { refused: `${path} is outside the project` }
      if (rel === "") return { model: { ...m, expanded: [""] } }
      if (m.expanded.includes(rel)) return { model: { ...m, expanded: m.expanded.filter((it) => it !== rel && !it.startsWith(`${rel}/`)) } }
      if (io.statKind(abs(rel)) !== "dir") return { refused: `not a directory: ${rel}` }

      return { model: { ...m, expanded: [...new Set([...m.expanded, ...parentsOf(rel), rel])] } }
    },
  })

  const hidden = action({
    name: "hidden",
    description: "show or hide dotfiles in the tree",
    subject: {},
    inputs: {},
    quiet: true,
    update: (m: Model): Result => ({ model: { ...m, hidden: !m.hidden } }),
  })

  const refresh = action({
    name: "refresh",
    description: "read the tree and the standing map again",
    subject: {},
    inputs: {},
    quiet: true,
    update: (m: Model): Result => ({ model: { ...m, stirred: m.stirred + 1, reading: [...new Set([...m.reading, STANDING])] }, commands: [{ kind: "read", name: STANDING, asked: "" }] }),
  })

  /** One directory's entries, each with its three marks: changed (status and lines), kept (pieces at or under it), planned (a stroke names it). */
  const marked = (m: Model, dir: string, entries: DirEntry[]) => {
    const it = standingMap(m)
    const pieces = m.explorations.flatMap((e) => e.pieces.map((piece) => piece.path))
    const planned = m.strokes.filter((s) => s.state === "planned" || s.state === "doing").flatMap((s) => s.paths)

    return entries.map((entry) => {
      const path = dir ? `${dir}/${entry.name}` : entry.name
      const changes = it ? it.changes.filter((change) => under(change.path, path)) : []
      const kept = pieces.filter((one) => under(one, path)).length
      const file = entry.kind !== "dir" && changes[0]

      return {
        name: entry.name,
        path,
        kind: entry.kind === "dir" ? "dir" : "file",
        ...(entry.isSymlink && { symlink: true }),
        ...(changes.length > 0 && {
          changed: file
            ? { status: file.status, plus: file.plus, minus: file.minus }
            : { files: changes.length, plus: changes.reduce((s, c) => s + c.plus, 0), minus: changes.reduce((s, c) => s + c.minus, 0) },
        }),
        ...(kept > 0 && { kept }),
        ...(planned.some((one) => under(one, path)) && { planned: true }),
      }
    })
  }

  const fileView = (file: FileView) =>
    file.kind === "text" ? { ...file, content: detail(file.content) } : file.kind === "image" ? { ...file, dataUrl: detail(file.dataUrl) } : file.kind === "binary" ? { ...file, hexPreview: detail(file.hexPreview) } : file

  const routes: Routes<Model> = {
    "/": (m) => {
      const e = explorationOf(m, m.current)
      const it = standingMap(m)
      const found = m.query ? io.searchFiles(project, m.query, m.hidden) : undefined
      const active = m.strokes.filter((s) => s.state === "planned" || s.state === "doing")

      return {
        title: "Explorer",
        how: HOW,
        now: e
          ? { at: `/journal/${e.n}`, n: e.n, question: e.question, open: e.open, pieces: e.pieces.length, traced: e.trace.length + e.dropped }
          : "no exploration is current: `explore question=…` opens one",
        journal: { at: "/journal", explorations: m.explorations.length, open: m.explorations.filter((it) => it.open).length },
        strokes: active.map((s) => strokeRow(m, s)),
        ...(m.strokes.length > active.length && { settled: `${m.strokes.length - active.length} done or dropped, at /strokes` }),
        change: it ? { at: `/maps/${STANDING}`, said: oneLine(it) } : "the standing map is being read",
        ...(found && { found: { query: found.query, hits: found.hits.slice(0, HITS).map((hit) => (hit.kind === "dir" ? `${hit.relPath}/` : hit.relPath)), more: Math.max(0, found.hits.length - HITS), capped: found.capped } }),
        ...(m.reached && it && { reached: reachOf(it, m.reached) }),
        tabs: m.tabs.map((tab) => ({ at: routeOf(tab.path), path: tab.path, pinned: tab.pinned })),
        ...(m.pointed.path && { pointed: { at: routeOf(m.pointed.path), path: m.pointed.path, n: m.pointed.n } }),
        project: project.split("/").pop() ?? project,
        explore: explore.bind({}),
        keep: keep.bind({}),
        answer: answer.bind({}),
        reopen: reopen.bind({}),
        forget: forget.bind({}),
        stroke: stroke.bind({}),
        move: move.bind({}),
        map: map.bind({}),
        reach: reachAction.bind({}),
        search: search.bind({}),
        open: open.bind({}),
        pin: pin.bind({}),
        close: close.bind({}),
        fold: fold.bind({}),
        hidden: hidden.bind({}),
        refresh: refresh.bind({}),
      }
    },
    // The page's tree, at a path no agent reads by default: every unfolded directory, its rows with their marks.
    "/~tree": (m) => {
      const dirs = Object.fromEntries(
        m.expanded.map((dir) => {
          const listing = io.listDir(abs(dir), m.hidden)

          return [dir, { ...(listing.error && { error: listing.error }), entries: marked(m, dir, listing.entries) }]
        })
      )

      return { project: project.split("/").pop() ?? project, hidden: m.hidden, expanded: m.expanded, dirs, stirred: m.stirred }
    },
    "/journal": (m) => ({
      title: "Journal",
      explorations: [...m.explorations].reverse().map((e) => {
        const counts = e.pieces.map(standOf).reduce<Record<string, number>>((all, s) => ({ ...all, [s.status]: (all[s.status] ?? 0) + 1 }), {})

        return { ...explorationRow(e), ...(e.pieces.length && { stands: Object.entries(counts).map(([status, n]) => `${n} ${status}`).join(", ") }) }
      }),
      explore: explore.bind({}),
    }),
    "/journal/:n": (m, { n }) => {
      const e = explorationOf(m, Number(n))

      if (!e) return undefined

      return {
        title: e.question,
        n: e.n,
        open: e.open,
        current: e.n === m.current,
        answered: e.answer || "not yet",
        pieces: e.pieces.map((piece) => pieceView(e.n, piece)),
        trace: e.trace.map((line) => `${new Date(line.t).toISOString().slice(11, 19)} ${line.tool} ${line.args} → ${line.result}`),
        ...(e.dropped && { dropped: `${e.dropped} older trace lines let go` }),
        asked: new Date(e.t).toISOString(),
        keep: keep.bind({}),
        answer: answer.bind({}),
        reopen: reopen.bind({}),
        forget: forget.bind({}),
      }
    },
    "/strokes": (m) => ({
      title: "Strokes",
      ...Object.fromEntries(STATES.map((state) => [state, m.strokes.filter((s) => s.state === state).map((s) => strokeRow(m, s))])),
      stroke: stroke.bind({}),
      move: move.bind({}),
    }),
    "/strokes/:n": (m, { n }) => {
      const s = m.strokes.find((it) => it.n === Number(n))

      if (!s) return undefined

      const touch = touchOf(m, s)

      return {
        title: s.title,
        n: s.n,
        state: s.state,
        why: s.why,
        touched: touch.read ? `${touch.touched} of ${s.paths.length} paths touched` : "map being read",
        // The project's root is "" wherever a path is kept or compared, and `.` only where it is said.
        paths: touch.paths.map((one) => ({ path: one.path || ".", at: one.path ? `/maps/${STANDING}/${one.path}` : `/maps/${STANDING}`, touched: one.touched ? plural(one.touched, "file") : "not yet" })),
        laid: new Date(s.t).toISOString(),
        stroke: stroke.bind({}),
        move: move.bind({}),
      }
    },
    "/maps": (m) => ({
      title: "Maps",
      maps: m.maps.map((slot) => {
        const it = blastOf(m, slot.name)

        return { at: `/maps/${slot.name}`, name: slot.name, state: m.reading.includes(slot.name) ? "reading" : it ? "read" : "unread", ...(it && { said: oneLine(it) }) }
      }),
      map: map.bind({}),
    }),
    "/maps/:m": (m, { m: name }) => {
      const slot = m.maps.find((it) => it.name === name)
      const it = blastOf(m, name!)

      if (!slot) return undefined

      return it ? { ...whole(it, m.reading.includes(name!)), map: map.bind({}) } : { title: `Map: ${name}`, state: m.reading.includes(name!) ? "reading" : "unread", map: map.bind({}) }
    },
    "/maps/:m/*path": (m, params) => {
      const it = blastOf(m, params.m!)

      return it && deep(it, pathOf(params.path!))
    },
    "/open/*path": (m, params) => {
      const rel = relOf(pathOf(params.path!))

      if (rel === undefined || !rel) return undefined

      const kind = io.statKind(abs(rel))

      if (kind !== "file") return undefined

      const it = standingMap(m)
      const change = it?.changes.find((one) => one.path === rel)
      const pieces = m.explorations.flatMap((e) => e.pieces.filter((piece) => piece.path === rel).map((piece) => ({ ...pieceView(e.n, piece), lines: saidLines(piece.lines), question: e.question })))

      return {
        title: rel.split("/").pop(),
        path: rel,
        ...(change ? { change: { status: change.status, plus: change.plus, minus: change.minus, at: `/maps/${STANDING}/${rel}` } } : { change: "unchanged" }),
        pieces,
        ...(it && { reach: reachOf(it, rel) }),
        file: fileView(io.readFile(abs(rel))),
        stirred: m.stirred,
        open: open.bind({}),
        pin: pin.bind({}),
        close: close.bind({}),
        keep: keep.bind({}),
      }
    },
    // The page's own reading of a map, at paths no name takes (a name is a slug, which has no `~`).
    "/~story/:m": (m, { m: name }) => {
      const it = blastOf(m, name!)

      return it && reader.story(it)
    },
    "/~files/:m/:s": (m, { m: name, s }) => {
      const it = blastOf(m, name!)

      return it && reader.files(it, s!)
    },
    "/~diff/:m/:s/*path": (m, params) => {
      const it = blastOf(m, params.m!)

      return it && reader.diff(it, params.s!, pathOf(params.path!))
    },
    "/~follow/:m/*path": (m, params) => {
      const it = blastOf(m, params.m!)

      return it && reader.follow(it, pathOf(params.path!))
    },
  }

  const viewed = view<Model, Command>([explore, keep, answer, reopen, forget, stroke, move, map, reachAction, search, open, pin, close, fold, hidden, refresh], routes)

  const init = (): Model => ({
    expanded: [""],
    tabs: [],
    pointed: { path: "", n: 0 },
    hidden: false,
    query: "",
    explorations: [],
    strokes: [],
    current: 0,
    maps: [{ name: STANDING, asked: "", t: 0 }],
    reading: [STANDING],
    reached: "",
    stirred: 0,
  })

  return baba<Model, Event, Command>({
    description:
      "The project's tree read four ways: what is there, what changed (a change's map, reach and story), what was learned (explorations whose kept pieces say whether they still hold), and what is planned (strokes over directories). Use to map a change, remember what an exploration found, or plan a change at directory altitude.",
    init,
    // The memory and the maps are read afresh at each start: the store has the memory, git the maps.
    restore: (saved) => {
      const was = (saved ?? {}) as Partial<Model>

      return {
        ...init(),
        ...(Array.isArray(was.expanded) && { expanded: was.expanded.filter((it) => typeof it === "string") }),
        ...(Array.isArray(was.tabs) && { tabs: was.tabs.filter((tab) => tab && typeof tab.path === "string") }),
        ...(typeof was.pointed?.path === "string" && typeof was.pointed.n === "number" && { pointed: { path: was.pointed.path, n: was.pointed.n } }),
        ...(typeof was.hidden === "boolean" && { hidden: was.hidden }),
        ...(typeof was.current === "number" && { current: was.current }),
      }
    },
    start: (m) => [{ kind: "remember" }, { kind: "listen" }, ...m.maps.map((slot) => ({ kind: "read" as const, name: slot.name, asked: slot.asked }))],
    session: (command) => command.kind === "remember" || command.kind === "listen",
    update: (m, message): Result => {
      if (message.kind === "call") return viewed.update(m, message)
      if (message.kind === "none") return { model: m, quiet: true }
      if (message.kind === "loaded" || message.kind === "stale") {
        const explorations = merged(m.explorations, message.memory.explorations)
        const strokes = merged(m.strokes, message.memory.strokes)
        // A write refused as stale gives way to the record the store holds.
        const theirs = message.kind === "stale" ? (message.memory[message.record] as Kept[]).find((it) => it.n === message.n) : undefined
        const settled =
          message.kind === "stale"
            ? { explorations: message.record === "explorations" ? explorations.map((it) => (it.n === message.n && theirs ? (theirs as Exploration) : it)) : explorations, strokes: message.record === "strokes" ? strokes.map((it) => (it.n === message.n && theirs ? (theirs as Stroke) : it)) : strokes }
            : { explorations, strokes }
        const same = JSON.stringify(settled.explorations) === JSON.stringify(m.explorations) && JSON.stringify(settled.strokes) === JSON.stringify(m.strokes)

        if (same) return { model: m, quiet: true }

        return {
          model: { ...m, ...settled },
          ...(message.kind === "stale" && { notices: [`another session changed ${message.record === "explorations" ? "exploration" : "stroke"} ${message.n} first: its version stands, and this one was not written`] }),
        }
      }
      if (message.kind === "stirred") {
        if (m.reading.includes(STANDING)) return { model: { ...m, stirred: m.stirred + 1 }, quiet: true }

        return { model: { ...m, stirred: m.stirred + 1, reading: [...m.reading, STANDING] }, commands: [{ kind: "read", name: STANDING, asked: "" }], quiet: true }
      }

      const name = message.kind === "read" ? message.read.name : message.name
      const reading = m.reading.filter((it) => it !== name)

      if (message.kind === "failed") {
        const maps = name === STANDING ? m.maps : m.maps.filter((slot) => slot.name !== name || blasts.has(name))

        return { model: { ...m, maps, reading }, notices: [message.text] }
      }

      const it = blasted(message.read, message.t)
      const before = blasts.get(name)

      blasts.set(name, it)

      // A reading the working tree's change prompted is the baba's own bookkeeping where the map's change is the same.
      const quiet = !!before && JSON.stringify(before.changes) === JSON.stringify(it.changes) && before.commits.length === it.commits.length

      return { model: { ...m, maps: m.maps.map((slot) => (slot.name === name ? { ...slot, t: it.t } : slot)), reading }, ...(quiet && { quiet: true as const }) }
    },
    view: viewed.view,
    run: async (command, send, signal) => {
      if (command.kind === "write") {
        if (store.write(command.record, command.value, command.was)) return

        return void send({ kind: "stale", record: command.record, n: command.value.n, memory: store.read() })
      }
      if (command.kind === "remember") {
        const read = () => send({ kind: "loaded", memory: store.read() })

        read()
        await store.watch(read, signal)

        return
      }
      if (command.kind === "listen") return void (await git.watch?.(() => send({ kind: "stirred", t: Date.now() }), signal))

      const read = readMap(git, command.name, command.asked)

      send(typeof read === "string" ? { kind: "failed", name: command.name, text: read } : { kind: "read", read, t: Date.now() })
    },
    failed: (command, error) =>
      command.kind === "read" ? { kind: "failed", name: command.name, text: `reading ${command.name} failed: ${error}` } : { kind: "none" },
  })
}

export default createExplorer()
