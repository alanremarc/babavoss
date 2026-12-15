// Stories for the verification surface: a run started on the tree as it stands, its steps recorded with what was seen and
// refused without it, how it stands, how it goes stale once the tree moves, the suite read live with its broken files told,
// and runs that outlive the surface.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test } from "bun:test"
import { story } from "babavoss/core"
import { suite, type Broken, type Case } from "../src/cases.ts"
import { createVerification } from "../src/surface.ts"
import { memory, store, type Repo } from "../src/world.ts"

type Pending = { kind: string }

const repoWatch = (command: Pending) => command.kind === "watch-repo"
const runsWatch = (command: Pending) => command.kind === "watch-runs"
const snapping = (command: Pending) => command.kind === "snap"

const file = (id: string, steps: number, extra = "") =>
  `---\nid: ${id}\narea: cli\ncovers: start\n---\n# ${id} works\n\n## Setup\n\`\`\`sh\nT=$(mktemp -d)\n\`\`\`\n\n## Steps\n${Array.from({ length: steps }, (_, i) => `${i + 1}. Do ${i + 1}. **Expect:** saw ${i + 1}.`).join("\n")}\n${extra}`
const read = (...files: { path: string; text: string }[]) => suite(files.map((it) => ({ ...it, where: "shared" as const })))
const two = () => read({ path: "verification/a.md", text: file("start", 2) }, { path: "verification/b.md", text: file("stop", 1) })
const still = (cases: { cases: Case[]; broken: Broken[] }, tree = ""): Repo => ({
  read: () => cases,
  tree: () => tree,
  watch: (_, signal) => new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true })),
})

/** A surface whose world the story holds: the suite and the tree arrive when the test sends them. */
const held = async (cases = two(), tree = "t1") => {
  const it = story(createVerification({ repo: still(cases), store: memory() }))

  await it.world.send(repoWatch, { kind: "repo", ...cases, tree })
  await it.world.send(runsWatch, { kind: "runs", runs: [] })

  return it
}
const started = async (cases = "all", tree = "t1") => {
  const it = await held(two(), tree)

  expect(await it.agent.call("/", "run", { cases, label: "before the release" })).toMatchObject({ outcome: "written" })
  await it.world.settle(snapping, { kind: "snapped", n: 1, tree })

  return it
}

describe("a run", () => {
  test("starts on the tree as it stands, every step of its cases open", async () => {
    const { agent, person } = await started()

    expect(agent.sees("/")).toMatchObject({ runs: [{ at: "/runs/1", label: "before the release", walked: "open", holds: true, done: 0, steps: 3 }] })
    expect(agent.sees("/runs/1")).toMatchObject({ tree: "t1", cases: [{ id: "start", steps: [{ result: "" }, { result: "" }] }, { id: "stop" }] })
    expect(person.noticed()).toEqual(["Run 1 started: 2 cases, 3 steps"])
  })

  test("is refused for a case that is not in the suite, and for no case at all", async () => {
    const { agent } = await held()
    const empty = await held(read())

    expect(await agent.call("/", "run", { cases: "start nope" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("no case is nope") })
    expect(await agent.call("/", "run", { cases: " " })).toMatchObject({ outcome: "refused" })
    expect(await empty.agent.call("/", "run", { cases: "all" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("none is under") })
  })

  test("started by another session at the same moment gives way, and says so", async () => {
    const { agent, person, world } = await held()

    await agent.call("/", "run", { cases: "stop" })
    await world.settle((command: Pending) => command.kind === "write", { kind: "taken", n: 1 })
    expect(agent.sees("/")).toMatchObject({ runs: [] })
    expect(person.noticed()).toContain("Run 1 was taken by another session at the same moment: start yours again")
  })
})

describe("a step", () => {
  test("with pass or fail is refused without a note: a result with nothing seen is a claim, not a record", async () => {
    const { agent, person } = await started()

    for (const result of ["pass", "fail", "skip"])
      expect(await agent.call("/runs/1", "step", { n: 1, case: "start", step: 1, result, note: "  " })).toMatchObject({ outcome: "refused" })
    expect(await person.call("/runs/1", "step", { n: 1, case: "start", step: 1, result: "pass", note: "ran it: exit 0, printed page:" })).toMatchObject({ outcome: "written" })
    expect(agent.sees("/runs/1/start/1")).toMatchObject({ k: 1, of: 2, act: "Do 1.", expect: "saw 1.", result: "pass", note: "ran it: exit 0, printed page:", by: "person" })
  })

  test("is refused for a case the run does not hold and a number it does not have", async () => {
    const { agent } = await started("start")
    const at = (id: string, step: number) => agent.call("/runs/1", "step", { n: 1, case: id, step, result: "pass", note: "seen" })

    expect(await at("stop", 1)).toMatchObject({ outcome: "refused", reason: expect.stringContaining("does not walk stop") })
    expect(await at("start", 0)).toMatchObject({ outcome: "refused" })
    expect(await at("start", 3)).toMatchObject({ outcome: "refused", reason: "start has steps 1 to 2, no step 3" })
    expect(await at("start", 1.5)).toMatchObject({ outcome: "refused" })
    expect(await at("start", 2)).toMatchObject({ outcome: "written" })
  })

  test("that fails is told to the person as a highlight", async () => {
    const { agent, person } = await started()

    person.noticed()
    await agent.call("/runs/1", "step", { n: 1, case: "stop", step: 1, result: "fail", note: "exit 1: no such file" })
    expect(person.noticed()).toEqual(["highlight: Run 1: stop step 1 failed"])
  })
})

describe("how a run stands", () => {
  const walk = async (results: string[]) => {
    const it = await started()
    const at = [
      ["start", 1],
      ["start", 2],
      ["stop", 1],
    ] as const

    for (const [i, result] of results.entries()) await it.agent.call("/runs/1", "step", { n: 1, case: at[i]![0], step: at[i]![1], result, note: "seen" })

    return it.agent.sees("/runs/1")
  }

  test("passed only when every step passed or was skipped and one at least passed; any fail reads failed", async () => {
    expect(await walk(["pass", "pass"])).toMatchObject({ walked: "open", done: 2, steps: 3 })
    expect(await walk(["skip", "skip", "skip"])).toMatchObject({ walked: "open" })
    expect(await walk(["pass", "skip", "skip"])).toMatchObject({ walked: "passed", passed: 1 })
    expect(await walk(["pass", "fail"])).toMatchObject({ walked: "failed", failed: 1 })
    expect(await walk(["fail", "pass", "pass"])).toMatchObject({ walked: "failed" })
  })

  test("carries the verifier's account, refused when it says nothing", async () => {
    const { agent } = await started()

    expect(await agent.call("/runs/1", "account", { n: 1, text: "" })).toMatchObject({ outcome: "refused" })
    expect(await agent.call("/runs/1", "account", { n: 1, text: "Open: stop was not walked." })).toMatchObject({ outcome: "written" })
    expect(agent.sees("/runs/1")).toMatchObject({ report: { text: "Open: stop was not walked.", by: "agent" } })
  })
})

describe("whether a run holds", () => {
  test("turns false when the tree moves after the run started, with no call from anyone", async () => {
    const { agent, world } = await started()

    agent.told()
    await world.send(repoWatch, { kind: "repo", ...two(), tree: "t2" })
    expect(agent.sees("/")).toMatchObject({ runs: [{ n: 1, holds: false }] })
    expect(agent.sees("/runs/1/start/1")).toMatchObject({ holds: false })
    expect(agent.told().join("\n")).toContain("holds")
    await world.send(repoWatch, { kind: "repo", ...two(), tree: "t1" })
    expect(agent.sees("/")).toMatchObject({ runs: [{ n: 1, holds: true }] })
  })

  test("is unknown outside git, where no tree is read", async () => {
    const { agent } = await started("all", "")

    expect(agent.sees("/")).toMatchObject({ runs: [{ n: 1, holds: null }] })
  })
})

describe("the suite", () => {
  test("shows a case file added or edited on disk without a restart, and lists a broken one with why", async () => {
    const { agent, world } = await held()
    const edited = read(
      { path: "verification/a.md", text: file("start", 3) },
      { path: "verification/b.md", text: file("stop", 1) },
      { path: "verification/c.md", text: file("serve", 1) },
      { path: "verification/d.md", text: "# Notes\n\nno header" },
      { path: "verification/e.md", text: file("stop", 1) },
    )

    await world.send(repoWatch, { kind: "repo", ...edited, tree: "t1" })
    expect(agent.sees("/")).toMatchObject({
      cases: [{ id: "start", steps: 3 }, { id: "stop" }, { id: "serve", at: "/cases/serve" }],
      broken: [
        { path: "verification/d.md", why: expect.stringContaining("no header") },
        { path: "verification/e.md", why: "its id stop is also verification/b.md's" },
      ],
    })
    expect(await agent.call("/", "run", { cases: "all" })).toMatchObject({ outcome: "written" })
    expect(agent.sees("/runs/1")).toMatchObject({ steps: 5 })
  })

  test("reads a case as written, with the runs that walked it", async () => {
    const { agent } = await started()

    expect(agent.sees("/cases/start")).toMatchObject({ title: "start works", covers: "start", path: "verification/a.md", body: expect.stringContaining("## Steps"), runs: [{ n: 1 }] })
    expect(agent.sees("/cases/nope")).toBeUndefined()
  })
})

describe("a case file", () => {
  const why = (text: string) => read({ path: "x.md", text }).broken[0]?.why

  test("that is no case says why", () => {
    expect(why("# Just notes")).toContain("no header")
    expect(why("---\narea: cli\n---\n# T\n\n## Steps\n1. a **Expect:** b")).toBe("its header has no id")
    expect(why("---\nid: a b\n---\n# T")).toContain("not one word")
    expect(why("---\nid: x\n---\n# T\n\nprose only")).toBe("no `## Steps` heading")
    expect(why("---\nid: x\n---\n# T\n\n## Steps\n\nnone numbered\n")).toBe("no numbered step under `## Steps`")
    expect(why(file("x", 2).replace("**Expect:** saw 2.", ""))).toBe("step 2 has no **Expect:**")
  })

  test("joins a step's continuation lines and ends its steps at the next heading", () => {
    const { cases } = read({ path: "x.md", text: file("x", 1, "   more of step one\n\n## Notes\n9. not a step **Expect:** no") })

    expect(cases[0]!.steps).toEqual([{ act: "Do 1.", expect: "saw 1.\nmore of step one" }])
  })
})

describe("runs kept in the project's state directory", () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  const poll = async (ok: () => boolean) => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
    expect(ok()).toBe(true)
  }

  test("outlive the surface, and a fresh surface reads them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "verification-runs-"))

    dirs.push(dir)

    const first = story(createVerification({ repo: still(two(), "t1"), store: store(dir) }), { effects: "real" })

    await poll(() => (first.agent.sees("/") as { cases: unknown[] }).cases.length === 2)
    await first.agent.call("/", "run", { cases: "start", label: "kept" })
    await first.agent.call("/runs/1", "step", { n: 1, case: "start", step: 1, result: "pass", note: "seen once" })
    await poll(() => (first.agent.sees("/runs/1") as { tree: string }).tree === "t1")

    const fresh = story(createVerification({ repo: still(two(), "t2"), store: store(dir) }), { effects: "real" })

    await poll(() => (fresh.agent.sees("/") as { runs: unknown[] }).runs.length === 1)
    expect(fresh.agent.sees("/runs/1")).toMatchObject({ label: "kept", tree: "t1", holds: false, cases: [{ steps: [{ result: "pass", note: "seen once" }, { result: "" }] }] })
    expect(store(dir).write({ ...(store(dir).read()[0]!), rev: 9 }, true)).toBe(false)
  })
})
