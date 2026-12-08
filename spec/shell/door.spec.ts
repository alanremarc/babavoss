// The shell through the runtime's door: pull-based net diffs on read/wait, per-tab single-owner floor control (lazy
// acquire, 1-line steering footer, `done` release, 409 + TAKE_HEADER atomic reclaim, refusal until `resume`), turn-level
// Undo/Redo per tab, detail hiding at /, call id propagation, and probe behavior.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { action, defineRoot, detail, surface, view, type Update } from "../../framework/core/index.ts"
import { startRuntime } from "../../framework/core/runtime/runtime.ts"
import { ACTOR_HEADER, CALL_ID_HEADER, endpointFile, PROBE_HEADER, SERVICE_HEADER, STALE_HEADER, TAKE_HEADER, type Endpoint } from "../../framework/core/runtime/service.ts"
import { readJsonFile } from "../../framework/core/state/json-file.ts"
import { shell } from "../../framework/shell/src/surface.ts"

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

  const root = defineRoot({ name: "tabs", ui: dir, surface: shell({ counter, board }, dir) })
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

it("lazily acquires per-tab ownership on agent write, steers with 1-line footer, releases on done, and pulls person diffs on read", async () => {
  const { request } = await started()

  expect(await request("/?open")).toContain("actions: bv tabs / ACTION name=value…\n  open surface=NAME   in a new tab, unless its surface keeps one")
  expect((await request("/", { handle: "open", args: { surface: "counter" } })).split("\n").slice(0, 7)).toEqual([
    '+ /counter "Counter" (tab 1)',
    "n: 0",
    'note: ""',
    "actions: bv tabs /counter ACTION name=value…",
    "  bump by=number   add",
    "  note text=string   note",
    "  grow   add six, by a command",
  ])
  expect(await request("/tabs/1", { handle: "bump", args: { by: "2" } })).toBe(
    "n: 0 → 2\nbaba: you hold /counter (1 edit) — run `bv tabs done /counter` when finished"
  )
  // Person write while agent holds /counter is blocked with 409 owner: "agent".
  expect(JSON.parse(await request("/tabs/1", { handle: "note", args: { text: "mine" } }, true))).toMatchObject({
    outcome: "refused",
    owner: "agent",
    slot: "/counter",
    edits: 1,
  })
  // Agent releases via done; person can now edit cleanly, and agent pulls net diff on next read.
  expect(await request("/_/owner", { do: "done", path: "/tabs/1" })).toBe("done: released /counter")
  expect(JSON.parse(await request("/tabs/1", { handle: "note", args: { text: "mine" } }, true))).toMatchObject({ outcome: "written", view: { note: "mine" } })
  const pulled = await request("/tabs/1")

  expect(pulled).toContain('note: "" → "mine"')
  // Already pulled: reading / now has no duplicate diff.
  expect(await request("/")).not.toContain("changed by")
})

it("reclaims per-tab ownership with TAKE_HEADER, refuses agent read/write until resume, and isolates other tabs", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "counter" } })
  await request("/", { handle: "open", args: { surface: "board" } })
  await request("/counter", { handle: "bump", args: { by: "2" } })

  // Board is NOT held by agent, so person can edit /board freely.
  expect(JSON.parse(await request("/board", { handle: "add", args: { title: "free" } }, true))).toMatchObject({ outcome: "written" })

  // Person reclaims /counter atomically with TAKE_HEADER.
  expect(JSON.parse(await request("/counter", { handle: "bump", args: { by: 5 } }, true, { [TAKE_HEADER]: "1" }))).toMatchObject({
    outcome: "written",
    view: { n: 7 },
  })
  // Agent read AND write on /counter are refused until explicit resume.
  expect(await request("/counter")).toContain("refused: the person took control of /counter")
  expect(await request("/counter", { handle: "bump", args: { by: "1" } })).toContain("refused: the person took control of /counter")
  // Explicit resume clears reclaimed and pulls the person's diff.
  const resumed = await request("/_/owner", { do: "resume", path: "/counter" })

  expect(resumed).toContain("resumed /counter")
  expect(resumed).toContain("n: 2 → 7")
  expect(await request("/counter")).toContain("n: 7")
})

it("reaches a tab by its surface's name, and answers a path into a closed tab with where its surface is now", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "counter" } })
  await request("/counter", { handle: "bump", args: { by: "2" } })
  await request("/_/owner", { do: "done", path: "/counter" })
  await request("/", { handle: "close", args: { n: 1 } }, true)
  expect(await request("/tabs/1", { handle: "bump", args: { by: "1" } })).toStartWith(
    "refused: /tabs/1, the counter tab 1, was closed by the person, its log kept at /activity/closed/1: open one with open surface=counter at /, and it is at /counter"
  )
  expect(await request("/counter")).toBe("/counter, the counter tab 1, was closed by the person, its log kept at /activity/closed/1: open one with open surface=counter at /, and it is at /counter")
  await request("/", { handle: "open", args: { surface: "counter" } }, true)
  expect(await request("/tabs/1", { handle: "bump", args: { by: "1" } })).toStartWith(
    "refused: /tabs/1, the counter tab 1, was closed by the person, its log kept at /activity/closed/1; counter is now at /counter (tab 2)"
  )
  expect(await request("/counter", { handle: "bump", args: { by: "1" } })).toStartWith("n: 0 → 1")
})

it("ends a wait on a surface command's state change", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "counter" } })

  const from = Date.now()

  await request("/tabs/1", { handle: "grow", args: {} })
  expect(await request("/_/wait?seconds=5")).toContain("n: 0 → 6")
  expect(Date.now() - from).toBeLessThan(4000)
})

it("carries call id headers into activity for both JSON and text doors", async () => {
  const { request, runtime, endpoint } = await started()
  const named = (path: string, call: unknown, id: string, accept: string) =>
    fetch(`http://127.0.0.1:${runtime.port}${path}`, {
      method: "POST",
      headers: { accept, [SERVICE_HEADER]: endpoint.token, [CALL_ID_HEADER]: id },
      body: JSON.stringify(call),
    })

  await request("/", { handle: "open", args: { surface: "counter" } })
  expect((await named("/tabs/1", { handle: "note", args: { text: "mine" } }, "lab:act-2", "application/json")).status).toBe(200)
  expect((await named("/tabs/1", { handle: "bump", args: { by: "1" } }, "program:3f2a9c1b", "text/plain")).status).toBe(200)
  expect((await named("/tabs/1", { handle: "drop", args: {} }, "program:3f2a9c1b", "text/plain")).status).toBe(409)

  const rows = JSON.parse(await request("/activity", undefined, true)) as { entries: { did: string; refused?: string; id?: string }[] }

  expect(rows.entries.slice(0, 3).map(({ did, refused, id }) => ({ did, refused: refused !== undefined, id }))).toEqual([
    { did: "drop", refused: true, id: "program:3f2a9c1b" },
    { did: "bump by=1", refused: false, id: "program:3f2a9c1b" },
    { did: "note text=mine", refused: false, id: "lab:act-2" },
  ])
})

it("tells nothing of quiet actions on the page", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "board" } })
  await request("/tabs/1", { handle: "add", args: { title: "one" } }, true)
  await request("/_/wait?seconds=0")
  await request("/tabs/1", { handle: "mark", args: { n: 1 } }, true)
  expect(await request("/_/wait?seconds=0")).toBe("nothing changed")
  expect(JSON.parse(await request("/tabs/1", undefined, true))).toMatchObject({ marked: [1] })
})

it("keeps detail out of the present at /, counted in one line with where to read it, and tells it whole at the tab's path and to the page", async () => {
  const { request } = await started()

  await request("/?open")
  await request("/", { handle: "open", args: { surface: "board" } })
  await request("/tabs/1", { handle: "add", args: { title: "one" } })
  await request("/tabs/1", { handle: "add", args: { title: "two" } })
  await request("/tabs/1/items/1", { handle: "finish", args: {} })
  await request("/tabs/1/items/1", { handle: "review", args: {} })
  await request("/_/owner", { do: "done", path: "/tabs/1" })

  const present = await request("/")

  expect(present).toContain('items: at\tn\ttitle\tdone\n"/board/items/2"\t2\t"two"\tfalse\n')
  expect(present).toContain("+1 more in items, tokens in detail; read /board")
  expect(present).not.toContain('"one"')
  expect(await request("/tabs/1")).toContain('"/board/items/1"\t1\t"one"\ttrue')
  expect(await request("/tabs/1")).toContain("tokens: 10")
  expect(JSON.parse(await request("/tabs/1", undefined, true))).toMatchObject({ tokens: 10, items: [{ n: 1, title: "one" }, { n: 2 }] })
  expect(JSON.parse(await request("/", undefined, true)).tabs[0].facts).toMatchObject({ tokens: 10, items: [{ n: 1, title: "one" }, { n: 2 }] })
  await request("/tabs/1", { handle: "reset", args: {} }, true)
  await request("/tabs/1", { handle: "add", args: { title: "three" } }, true)
  const pulled = await request("/_/wait?seconds=0")

  expect(pulled).toContain('+ /board/items/3: n 3, title "three", done false')
  expect(pulled).toContain("detail changed: tokens in detail; read /board")
})

it("supports one-shot done on a call, collapses unchanged tabs on repeat / reads, and omits duplicate actions in pulled diffs", async () => {
  const { request } = await started()

  await request("/", { handle: "open", args: { surface: "counter" } })
  await request("/", { handle: "open", args: { surface: "board" } })
  // One-shot done releases ownership immediately without a steering line.
  const oneShot = await request("/counter", { handle: "bump", args: { by: "2" }, done: true })

  expect(oneShot).toContain("n: 0 → 2")
  expect(oneShot).not.toContain("baba: you hold")
  expect(JSON.parse(await request("/_/owners", undefined, true))).toEqual({})

  // First `/` read prints both tabs full; person then edits only /board.
  const firstRoot = await request("/")

  expect(firstRoot).toContain("  close n=N   ")
  expect(firstRoot).toContain("n: 2")
  await request("/board", { handle: "add", args: { title: "ship it" } }, true)

  // Second `/` read collapses unchanged /counter and omits redundant actions: inside the diff header.
  const secondRoot = await request("/")

  expect(secondRoot).toContain('/counter "Counter" (tab 1) — unchanged; read /counter')
  expect(secondRoot).toContain("changed by the person:")
  expect(secondRoot).toContain('+ /board/items/1: n 1, title "ship it", done false')
  const diffSection = secondRoot.split('title: "baba"')[0]!

  expect(diffSection).not.toContain("actions:")
})

it("answers a call by its outcome alone and reads one fact of a view by its path", async () => {
  const { request } = await started()

  await request("/?open")
  expect(await request("/", { handle: "open", args: { surface: "board" } })).toStartWith('+ /board "Board" (tab 1)\nitems: []')
  await request("/tabs/1", { handle: "add", args: { title: "one" } })
  expect(await request("/board/items/1", { handle: "finish", args: {} })).toStartWith("done: false → true\n+ action review\n- action finish")
  expect(await request("/tabs/1/marked")).toBe("marked: []\nbaba: you hold /board (2 edits) — run `bv tabs done /board` when finished")
  expect(await request("/board/items/1/title")).toStartWith('title: "one"')
  expect(await request("/tabs/1/nothing")).toStartWith("nothing at /tabs/1/nothing")
})

it("tells nothing of what no one did: pointed cleared on restart is no change", async () => {
  const first = await started()

  await first.request("/?open")
  await first.request("/", { handle: "open", args: { surface: "counter" } })
  expect(await first.request("/", { handle: "show", args: { at: "/tabs/1" } })).toBe('+ pointed: "/counter"')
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
