// How the shell's model is persisted on disk: shell.json for open tab metadata and next counter, and tabs/N/state.json
// for each open tab's state (written only when changed, deleted cleanly when the tab closes).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "bun:test"
import { action, run, surface, view, type Update } from "../../framework/core/index.ts"
import { shellKeep } from "../../framework/tribe/src/keep.ts"
import { shell } from "../../framework/tribe/src/surface.ts"

type Model = { n: number; note?: string }

const bump = action({
  name: "bump",
  description: "add",
  subject: {},
  inputs: { by: "number" },
  update: (m: Model, { by }): Update<Model, never> => ({ model: { ...m, n: m.n + by }, notices: [`now ${m.n + by}`] }),
})
const write = action({
  name: "write",
  description: "keep a note",
  subject: {},
  inputs: { note: "string" },
  update: (m: Model, { note }): Update<Model, never> => ({ model: { ...m, note } }),
})
const pages = view([bump, write], { "/": (m) => ({ title: `Counter at ${m.n}`, n: m.n, bump: bump.bind({}), write: write.bind({}) }) })
const counter = surface<Model, never, never>({
  description: "counts",
  init: () => ({ n: 0 }),
  update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => {
    throw new Error("no commands")
  },
})

const temp = () => mkdtempSync(join(tmpdir(), "keep-"))
const start = (dir: string) => run(shell({ counter, tally: counter }), shellKeep(dir))
const mode = (path: string) => statSync(path).mode & 0o777
const read = (path: string) => readFileSync(path, "utf8")

describe("the shell's state on disk", () => {
  it("keeps shell.json and each open tab's state.json in a folder of its own, owner-only", async () => {
    const dir = temp()
    const r = start(dir)

    await r.call("/", "open", { surface: "counter" }, "agent")
    await r.call("/", "open", { surface: "tally" }, "person")
    await r.call("/counter", "bump", { by: 2 }, "agent")
    await r.call("/tally", "write", { note: "hello" }, "person")

    expect(readdirSync(dir).sort()).toEqual(["shell.json", "tabs"])
    expect(readdirSync(join(dir, "tabs")).sort()).toEqual(["1", "2"])
    expect(JSON.parse(read(join(dir, "tabs/1/state.json")))).toEqual({ n: 2 })
    expect(JSON.parse(read(join(dir, "tabs/2/state.json")))).toEqual({ n: 0, note: "hello" })

    const own = JSON.parse(read(join(dir, "shell.json")))

    expect(own.tabs).toEqual([
      { n: 1, surface: "counter", opened: expect.any(Number), by: expect.any(String) },
      { n: 2, surface: "tally", opened: expect.any(Number), by: expect.any(String) },
    ])
    for (const path of ["tabs", "tabs/1"]) expect([path, mode(join(dir, path))]).toEqual([path, 0o700])
    for (const path of ["shell.json", "tabs/1/state.json"]) expect([path, mode(join(dir, path))]).toEqual([path, 0o600])
  })

  it("writes only the changed tab's state.json on commit, leaving shell.json and other tabs untouched", async () => {
    const dir = temp()
    const r = start(dir)

    await r.call("/", "open", { surface: "counter" }, "agent")
    await r.call("/", "open", { surface: "tally" }, "agent")

    const before = (path: string) => statSync(join(dir, path)).mtimeMs
    const times = { shell: before("shell.json"), other: before("tabs/2/state.json") }

    await Bun.sleep(20)
    await r.call("/counter", "bump", { by: 1 }, "agent")

    expect(before("shell.json")).toBe(times.shell)
    expect(before("tabs/2/state.json")).toBe(times.other)
  })

  it("removes a closed tab's folder and restores remaining tabs across restarts", async () => {
    const dir = temp()
    const r = start(dir)

    await r.call("/", "open", { surface: "counter" }, "agent")
    await r.call("/", "open", { surface: "tally" }, "agent")
    await r.call("/counter", "bump", { by: 3 }, "agent")
    await r.call("/tally", "write", { note: "kept" }, "person")
    await r.call("/", "close", { n: 1 }, "person")
    expect(existsSync(join(dir, "tabs/1"))).toBe(false)
    await r.stop()

    const again = start(dir)

    expect(again.model().tabs).toHaveLength(1)
    expect(again.model().tabs[0]!.model).toEqual({ n: 0, note: "kept" })
    await again.stop()
  })

  it("prunes orphaned tab folders not listed in shell.json on load", () => {
    const dir = temp()

    mkdirSync(join(dir, "tabs/5"), { recursive: true })
    writeFileSync(join(dir, "tabs/5/state.json"), JSON.stringify({ n: 5 }))
    writeFileSync(join(dir, "shell.json"), JSON.stringify({ tabs: [], next: 6 }))
    start(dir)

    expect(existsSync(join(dir, "tabs/5"))).toBe(false)
  })

  it("writes only shell.json and no tabs/N/state.json for supervised external tabs with null models", async () => {
    const dir = temp()
    const ext = surface<null, { kind: "sync" }, never>({
      description: "external proxy",
      init: () => null,
      restore: () => null,
      update: () => ({ model: null }),
      view: (_m, path) => (path === "/" ? { title: "External" } : undefined),
      run: async () => {},
      failed: () => ({ kind: "sync" }),
    })
    const r = run(shell({ ext }), shellKeep(dir))

    await r.call("/", "open", { surface: "ext" }, "agent")
    expect(readdirSync(dir)).toEqual(["shell.json"])
    expect(existsSync(join(dir, "tabs"))).toBe(false)
    await r.stop()

    const restored = run(shell({ ext }), shellKeep(dir))

    expect(restored.model().tabs).toHaveLength(1)
    expect(restored.model().tabs[0]!.model).toBeNull()
    await restored.stop()
  })
})
