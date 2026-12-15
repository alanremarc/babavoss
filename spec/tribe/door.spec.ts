// The shell through the runtime's door: pull-based net diffs on read/wait, per-tab optimistic concurrency via generation
// CAS (refusing missing/stale gen with net diff + refreshed view, never blocking the person, quiet edits don't bump gen),
// detail hiding at /, call id propagation, and probe behavior.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { action, detail, surface, view, type Update } from "../../framework/core/index.ts"
import { defineRoot } from "../../framework/core/root.ts"
import { startRuntime } from "../../framework/core/runtime/runtime.ts"
import { ACTOR_HEADER, endpointFile, PROBE_HEADER, SERVICE_HEADER, STALE_HEADER, type Endpoint } from "../../framework/core/runtime/service.ts"
import { readJsonFile } from "../../framework/core/state/json-file.ts"
import { shell } from "../../framework/tribe/src/surface.ts"

type Model = { n: number; note: string }

const bump = action({
  name: "bump",
  description: "add",
  subject: {},
  inputs: { by: "number" },
  update: (m: Model, { by }): Update<Model, never> => ({ model: { ...m, n: m.n + by } }),
})
const note = action({
  name: "note",
  description: "note",
  subject: {},
  inputs: { text: "string" },
  update: (m: Model, { text }): Update<Model, never> => ({ model: { ...m, note: text }, ...(text && { notices: [`noted ${text}`] }) }),
})
const grow = action({
  name: "grow",
  description: "add six, by a command",
  subject: {},
  inputs: {},
  update: (m: Model): Update<Model, { kind: "grow" }> => ({ model: m, commands: [{ kind: "grow" }] }),
})
const pages = view([bump, note, grow], {
  "/": (m) => ({
    title: "Counter",
    n: m.n,
    note: m.note,
    bump: bump.bind({}),
    note_: note.bind({}),
    grow: grow.bind({}),
  }),
})
const counter = surface<Model, { kind: "grown" | "none" }, { kind: "grow" }>({
  description: "counts",
  init: () => ({ n: 0, note: "" }),
  update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : msg.kind === "grown" ? { model: { ...m, n: m.n + 6 } } : { model: m }),
  view: pages.view,
  run: async (_c, send) => {
    await new Promise((done) => setTimeout(done, 80))
    send({ kind: "grown" })
  },
  failed: () => ({ kind: "none" }),
})

type Board = { items: { n: number; title: string; done: boolean; reviewed: boolean }[]; tokens: number; marked: number[] }

const add = action({
  name: "add",
  description: "add an item",
  subject: {},
  inputs: { title: "string" },
  update: (m: Board, { title }): Update<Board, never> => ({ model: { ...m, items: [...m.items, { n: m.items.length + 1, title, done: false, reviewed: false }] } }),
})
const finish = action({
  name: "finish",
  description: "finish an item",
  subject: { n: "number" },
  inputs: {},
  update: (m: Board, { n }): Update<Board, never> => ({
    model: { ...m, tokens: m.tokens + 10, items: m.items.map((i) => (i.n === n ? { ...i, done: true } : i)) },
  }),
})
const review = action({
  name: "review",
  description: "review a finished item",
  subject: { n: "number" },
  inputs: {},
  update: (m: Board, { n }): Update<Board, never> => ({ model: { ...m, items: m.items.map((i) => (i.n === n ? { ...i, reviewed: true } : i)) } }),
})
const reset = action({ name: "reset", description: "reset the tokens", subject: {}, inputs: {}, update: (m: Board): Update<Board, never> => ({ model: { ...m, tokens: 0 } }) })
const mark = action({
  name: "mark",
  description: "the person marks an item on the page",
  subject: {},
  inputs: { n: "number" },
  quiet: true,
  update: (m: Board, { n }): Update<Board, never> => ({ model: { ...m, marked: [...m.marked, n] } }),
})
const boardPages = view([add, finish, review, reset, mark], {
  "/": (m) => ({
    title: "Board",
    items: m.items.map((i) => {
      const row = { at: `/items/${i.n}`, n: i.n, title: i.title, done: i.done }

      return i.done && i.reviewed ? detail(row) : row
    }),
    tokens: detail(m.tokens),
    marked: m.marked,
    add: add.bind({}),
    reset: reset.bind({}),
    mark: mark.bind({}),
  }),
  "/items/:n": (m, { n }) => {
    const i = m.items.find((i) => i.n === Number(n))

    return i && { ...i, ...(!i.done && { finish: finish.bind({ n: i.n }) }), ...(i.done && !i.reviewed && { review: review.bind({ n: i.n }) }) }
  },
})
let boardReads = 0
const board = surface<Board, { kind: "none" }, never>({
  description: "a board",
  init: () => ({ items: [], tokens: 0, marked: [] }),
  update: (m, msg) => (msg.kind === "call" ? boardPages.update(m, msg) : { model: m }),
  view: (m, path) => {
    boardReads += 1

    return boardPages.view(m, path)
  },
  run: async () => {},
  failed: () => ({ kind: "none" }),
})
const dirs: string[] = []
const closes: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const close of closes.splice(0)) await close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const started = async (dir = mkdtempSync(join(tmpdir(), "shell-door-"))) => {
  if (!dirs.includes(dir)) dirs.push(dir)
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1" }))

  const root = defineRoot({ name: "tabs", ui: dir, surface: shell({ counter, board }) })
  const runtime = await startRuntime(root, ["--session", "S"], {
    entry: join(dir, "scripts/open.ts"),
    env: { BABAVOSS_HOME: dir },
    strengths: { weak: 60_000 },
    watch: [],
    log: () => {},
    exit: () => {},
  })

  if (!runtime) throw new Error("not started")
  closes.push(() => runtime.close())

  const endpoint = readJsonFile<Endpoint>(endpointFile(join(dir, "sessions", "S", "tabs")))!
  const request = async (path: string, call?: unknown, person = false, extra: Record<string, string> = {}) =>
    (
      await fetch(`http://127.0.0.1:${runtime.port}${path}`, {
        method: call ? "POST" : "GET",
        headers: { accept: person ? "application/json" : "text/plain", [SERVICE_HEADER]: endpoint.token, ...(person && { [ACTOR_HEADER]: "person" }), ...extra },
        ...(call ? { body: JSON.stringify(call) } : {}),
      })
    ).text()

  return { runtime, endpoint, request, dir }
}

it("tracks per-tab generations: unlocked calls prepend recent person diffs, optional --gen locks against stale state, and never blocks the person", async () => {
  const { request } = await started()

  expect(await request("/?open")).toContain("actions: bv tabs / ACTION name=value…\n  open surface=NAME   open a surface tab (or bring it to the front if already open)")
  expect((await request("/", { handle: "open", args: { surface: "counter" } })).split("\n").slice(0, 9)).toEqual([
    '+ pointed: "/counter"',
    '+ /counter "Counter" (tab 1, gen 1)',
    'by: "root"',
    "n: 0",
    'note: ""',
    "actions: bv tabs /counter ACTION name=value…",
    "  bump by=number   add",
    "  note text=string   note",
    "  grow   add six, by a command",
  ])
  // Unlocked agent write (no --gen) succeeds immediately and advances generation.
  expect(await request("/counter", { handle: "bump", args: { by: "2" } })).toBe("n: 0 → 2\ngen: 2")

  // Person writes freely without headers, bumping gen to 3.
  expect(JSON.parse(await request("/counter", { handle: "note", args: { text: "mine" } }, true))).toMatchObject({ outcome: "written", view: { note: "mine" } })

  // Unlocked agent write succeeds and prepends the person's net diff in one turn (advancing to gen 4).
  const piggybacked = await request("/counter", { handle: "bump", args: { by: "1" } })

  expect(piggybacked).toContain("changed by the person:")
  expect(piggybacked).toContain('note: "" → "mine"')
  expect(piggybacked).toContain("n: 2 → 3")
  expect(piggybacked).toContain("gen: 4")

  // Already pulled via the unlocked call: reading / now has no duplicate diff.
  expect(await request("/")).not.toContain("changed by")

  // Person edits again (gen 5); agent write WITH stale --gen 4 is refused with diff, refreshed view, and current gen 5.
  expect(JSON.parse(await request("/counter", { handle: "note", args: { text: "v2" } }, true))).toMatchObject({ outcome: "written", view: { note: "v2" } })
  const stale = await request("/counter", { handle: "bump", args: { by: "1" }, gen: 4 })

  expect(stale).toContain("changed by the person:")
  expect(stale).toContain('note: "mine" → "v2"')
  expect(stale).toContain("gen: 5")
  expect(stale).toContain("refused: stale generation for /counter (passed 4, current is 5)")

  // Retrying with matching gen: 5 succeeds and advances to gen: 6.
  expect(await request("/counter", { handle: "bump", args: { by: "1" }, gen: 5 })).toBe("n: 3 → 4\ngen: 6")
})

it("isolates generations per tab so edits on one tab do not invalidate another tab's gen", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "counter" } })
  await request("/", { handle: "open", args: { surface: "board" } })
  expect(await request("/counter", { handle: "bump", args: { by: "2" }, gen: 1 })).toBe("n: 0 → 2\ngen: 2")

  // Person edits /board freely; /counter stays at gen 2.
  expect(JSON.parse(await request("/board", { handle: "add", args: { title: "free" } }, true))).toMatchObject({ outcome: "written" })
  expect(await request("/counter", { handle: "bump", args: { by: "5" }, gen: 2 })).toBe("n: 2 → 7\ngen: 3")

  // /board's gen bumped to 2, so agent's gen 1 on /board is stale while gen 2 succeeds.
  expect(await request("/board", { handle: "add", args: { title: "second" }, gen: 1 })).toContain("refused: stale generation for /board (passed 1, current is 2)")
  expect(await request("/board", { handle: "add", args: { title: "second" }, gen: 2 })).toContain("gen: 3")
})

it("reaches a tab by its surface's name, and answers a path into a closed tab with how to open it again", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "counter" } })
  // A tab the agent opened itself it is not told of again.
  expect(await request("/counter", { handle: "bump", args: { by: "2" }, gen: 1 })).not.toContain("open tabs:")
  await request("/", { handle: "close", args: { n: 1 } }, true)
  // The agent is told first that the person closed the tab, then why its call is refused.
  expect(await request("/counter", { handle: "bump", args: { by: "1" }, gen: 2 })).toBe(
    "open tabs: none; closed /counter\nrefused: /counter was closed by the person: open it with open surface=counter at /"
  )
  expect(await request("/counter")).toBe("/counter was closed by the person: open it with open surface=counter at /")
  await request("/", { handle: "open", args: { surface: "counter" } }, true)
  expect(await request("/counter", { handle: "bump", args: { by: "1" }, gen: 1 })).toStartWith("open tabs: /counter; the person opened /counter\nn: 0 → 1")
  // Closed and opened again between two answers: the same tabs are open, but the surface started afresh.
  await request("/", { handle: "close", args: { n: 2 } }, true)
  await request("/", { handle: "open", args: { surface: "counter" } }, true)
  expect(await request("/counter")).toStartWith("open tabs: /counter; the person reopened /counter, started afresh")
})

it("ends a wait on a surface command's state change", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "counter" } })

  const from = Date.now()

  await request("/counter", { handle: "grow", args: {}, gen: 1 })
  expect(await request("/_/wait?seconds=5")).toContain("n: 0 → 6")
  expect(Date.now() - from).toBeLessThan(4000)
})

it("tells nothing of quiet actions on the page and does not bump generation for them", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "board" } })
  await request("/board", { handle: "add", args: { title: "one" } }, true)
  await request("/_/wait?seconds=0")
  // Quiet action must not emit a diff or bump gen (still 2).
  await request("/board", { handle: "mark", args: { n: 1 } }, true)
  expect(await request("/_/wait?seconds=0")).toBe("nothing changed")
  expect(JSON.parse(await request("/board", undefined, true))).toMatchObject({ marked: [1] })
  expect(await request("/board", { handle: "add", args: { title: "two" }, gen: 2 })).toContain("gen: 3")
})

it("keeps detail out of the present at /, counted in one line with where to read it, and tells it whole at the tab's path and to the page", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "board" } })
  await request("/board", { handle: "add", args: { title: "one" }, gen: 1 })
  await request("/board", { handle: "add", args: { title: "two" }, gen: 2 })
  await request("/board/items/1", { handle: "finish", args: {}, gen: 3 })
  await request("/board/items/1", { handle: "review", args: {}, gen: 4 })

  const present = await request("/")

  expect(present).toContain('items: at\tn\ttitle\tdone\n"/board/items/2"\t2\t"two"\tfalse\n')
  expect(present).toContain("+1 more in items, tokens in detail; read /board")
  expect(present).not.toContain('"one"')
  expect(await request("/board")).toContain('"/board/items/1"\t1\t"one"\ttrue')
  expect(await request("/board")).toContain("tokens: 10")
  expect(JSON.parse(await request("/board", undefined, true))).toMatchObject({ tokens: 10, items: [{ n: 1, title: "one" }, { n: 2 }] })
  expect(JSON.parse(await request("/", undefined, true)).tabs[0].facts).toMatchObject({ tokens: 10, items: [{ n: 1, title: "one" }, { n: 2 }] })
  await request("/board", { handle: "reset", args: {} }, true)
  await request("/board", { handle: "add", args: { title: "three" } }, true)
  const pulled = await request("/_/wait?seconds=0")

  expect(pulled).toContain('+ /board/items/3: n 3, title "three", done false')
  expect(pulled).toContain("detail changed: tokens in detail; read /board")
})

it("collapses unchanged tabs on repeat / reads, folds close actions, and omits duplicate actions in pulled diffs", async () => {
  const { request } = await started()

  await request("/", { handle: "open", args: { surface: "counter" } })
  await request("/", { handle: "open", args: { surface: "board" } })
  const bumped = await request("/counter", { handle: "bump", args: { by: "2" }, gen: 1 })

  expect(bumped).toBe("n: 0 → 2\ngen: 2")

  // First `/` read prints both tabs full; person then edits only /board.
  const firstRoot = await request("/")

  expect(firstRoot).toContain("  close n=N   ")
  expect(firstRoot).toContain("n: 2")
  await request("/board", { handle: "add", args: { title: "ship it" } }, true)

  // Second `/` read collapses unchanged /counter (showing its gen) and omits redundant actions: inside the diff header.
  const secondRoot = await request("/")

  expect(secondRoot).toContain('/counter "Counter" (tab 1, gen 2) — unchanged; read /counter')
  expect(secondRoot).toContain("changed by the person:")
  expect(secondRoot).toContain('+ /board/items/1: n 1, title "ship it", done false')
  const diffSection = secondRoot.split('title: "baba"')[0]!

  expect(diffSection).not.toContain("actions:")
})

it("answers a call by its outcome alone and reads one fact of a view by its path", async () => {
  const { request } = await started()

  await request("/?open")
  expect(await request("/", { handle: "open", args: { surface: "board" } })).toStartWith('+ pointed: "/board"\n+ /board "Board" (tab 1, gen 1)\nby: "root"\nitems: []')
  await request("/board", { handle: "add", args: { title: "one" }, gen: 1 })
  expect(await request("/board/items/1", { handle: "finish", args: {}, gen: 2 })).toStartWith("done: false → true\n+ action review\n- action finish")
  expect(await request("/board/marked")).toBe("gen: 3\nmarked: []")
  expect(await request("/board/items/1/title")).toBe('gen: 3\ntitle: "one"')
  expect(await request("/board/nothing")).toStartWith("nothing at /board/nothing")
})

it("tells nothing of what no one did: pointed cleared on restart is no change", async () => {
  const first = await started()

  await first.request("/?open")
  expect(await first.request("/", { handle: "open", args: { surface: "counter" } })).toStartWith('+ pointed: "/counter"')
  await first.request("/_/wait?seconds=0")
  await first.runtime.close()

  const { request } = await started(first.dir)

  expect(await request("/_/wait?seconds=0")).toBe("nothing changed")
  expect(await request("/")).not.toContain("pointed")
})

it("answers a client's probe with the service's token and nothing else, building no view", async () => {
  const { runtime, endpoint, request } = await started()
  const probe = (headers: Record<string, string>) => fetch(`http://127.0.0.1:${runtime.port}/`, { headers: { accept: "application/json", [PROBE_HEADER]: "1", ...headers } })

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "board" } })
  boardReads = 0

  const up = await probe({ [SERVICE_HEADER]: endpoint.token })

  expect([up.status, await up.text(), up.headers.get(SERVICE_HEADER), up.headers.has(STALE_HEADER)]).toEqual([204, "", endpoint.token, false])
  expect(boardReads).toBe(0)

  for (const headers of [{}, { [SERVICE_HEADER]: "another" }] as Record<string, string>[]) {
    const other = await probe(headers)

    expect([other.status, other.headers.has(SERVICE_HEADER)]).toEqual([200, false])
    expect(await other.json()).toMatchObject({ tabs: [{ at: "/board", title: "Board" }] })
  }
  expect(boardReads).toBeGreaterThan(0)
})

it("diffs per-route sub-route and detail() edits on revisit, unlocked calls, and 409 stale refusals", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "board" } })
  await request("/board", { handle: "add", args: { title: "one" } })
  // Agent visits `/board` (sees tokens: 0) and `/board/items/1` (sees done: false).
  expect(await request("/board")).toContain("tokens: 0")
  expect(await request("/board/items/1")).toContain("done: false")

  // Person finishes item 1 (bumps tokens detail from 0 -> 10 AND sets done: true on `/board/items/1`).
  expect(JSON.parse(await request("/board/items/1", { handle: "finish", args: { n: 1 } }, true))).toMatchObject({ outcome: "written" })

  // Revisiting `/board/items/1` with a stale gen 2 refuses with the sub-route diff AND fresh view.
  const stale = await request("/board/items/1", { handle: "review", args: {}, gen: 2 })

  expect(stale).toContain("changed by the person:")
  expect(stale).toContain("done: false → true")
  expect(stale).toContain("refused: stale generation for /board (passed 2, current is 3)")

  // Revisiting `/board` diffs even the `detail()` tokens field (`0 → 10`)!
  const boardRevisit = await request("/board")

  expect(boardRevisit).toContain("changed by the person:")
  expect(boardRevisit).toContain("tokens: 0 → 10")
  // Already pulled: second read has no duplicate diff.
  expect(await request("/board")).not.toContain("changed by")
})

it("advances only the pulled tab baseline in pullTab without corrupting subsequent diffs when another tab also changed", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "counter" } })
  await request("/", { handle: "open", args: { surface: "board" } })
  await request("/")

  // Person edits both /counter and /board.
  await request("/counter", { handle: "bump", args: { by: 5 } }, true)
  await request("/board", { handle: "add", args: { title: "other" } }, true)

  // Agent pulls /counter alone (never having visited /counter directly yet): sees n: 0 -> 5.
  const firstCounter = await request("/counter")

  expect(firstCounter).toContain("changed by the person:")
  expect(firstCounter).toContain("n: 0 → 5")

  // Person edits /counter again (+3 -> 8); /board still has its pending diff!
  await request("/counter", { handle: "bump", args: { by: 3 } }, true)

  // Reading /counter must diff from 5 -> 8 (NOT from stale 0 -> 8!).
  const secondCounter = await request("/counter")

  expect(secondCounter).toContain("n: 5 → 8")
  expect(secondCounter).not.toContain("n: 0 → 8")

  // Reading / still reports /board's untouched pending diff!
  const rootRead = await request("/")

  expect(rootRead).toContain('+ /board/items/1: n 1, title "other", done false')
  expect(rootRead).not.toContain("n: 0 →")
})

it("returns 400 on malformed JSON in the text door and 404 on static directory or sibling prefix traversal", async () => {
  const { runtime, endpoint, dir } = await started()
  const badJson = await fetch(`http://127.0.0.1:${runtime.port}/`, {
    method: "POST",
    headers: { accept: "text/plain", [SERVICE_HEADER]: endpoint.token },
    body: "{not json",
  })

  expect(badJson.status).toBe(400)

  // Directory request under /_/ must return 404, not throw EISDIR (500).
  const dirRes = await fetch(`http://127.0.0.1:${runtime.port}/_/`)

  expect(dirRes.status).toBe(404)

  // Sibling prefix path traversal (e.g. ../<basename(dir)>-sibling/secret.txt) must return 404.
  const sibling = `${dir}-sibling`

  writeFileSync(join(dir, "ok.txt"), "ok")
  const traversal = await fetch(`http://127.0.0.1:${runtime.port}/_/../${sibling.split("/").at(-1)}/secret.txt`)

  expect(traversal.status).toBe(404)
})
