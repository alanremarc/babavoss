// The design document's rules, as stories. The scenarios are played once for real, on the demo project through the
// framework's CLI and runtime, and the demo's shape read from its surfaces, both settled as the play command's
// event: what is shown is what that code gave, and nothing told is written here.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, expect, test } from "bun:test"
import { story, whole, type Json } from "babavoss/core/index.ts"
import design, { type Model } from "../src/surface.ts"
import { play, PLAYS, SESSION, swept, WORD, type Page, type Play } from "../src/play.ts"
import { SCENARIOS } from "../src/scenarios.ts"
import { shape, type Shape } from "../src/shape.ts"
import tasks from "../demo/surfaces/tasks/src/surface.ts"
import { lineDiff } from "../src/measure.ts"
import { parts } from "../ui/told.ts"

type Row = { at: string; name: string; about: string; steps: number; lines: number; chars: number; tokens: number; delta?: string }
type Telling = { carrier: string; lines: number; chars: number; tokens: number; delta?: string; text: string; pinned?: string }
type Step = { at: string; n: number; who: string; did: string; changed: string[] | string; tellings: Telling[] }

let plays: Play[] = []
let demo: Shape[] = []

beforeAll(async () => {
  ;[plays, demo] = await Promise.all([Promise.all(SCENARIOS.map((s) => play(s))), shape()])
}, 60_000)

async function played(model?: Model) {
  const told = story(design, model ? { model } : {})

  await told.world.settle((c) => c.kind === "watch", { kind: "changed" })
  await told.world.settle((c) => c.kind === "play", { kind: "played", plays, shape: demo })

  return told
}
const stepOf = (name: string, did: string) => {
  const p = plays.find((p) => p.name === name)!
  const n = p.steps.findIndex((s) => s.did === did)

  return { n: n + 1, step: p.steps[n]! }
}

test("every scenario plays to its end, each step told by who moved and what the agent was given", () => {
  expect(plays.map((p) => [p.name, p.error, p.steps.length])).toEqual(SCENARIOS.map((s) => [s.name, undefined, s.steps.length]))
  for (const p of plays) expect(p.steps.flatMap((s) => s.tellings).some((t) => t.text)).toBe(true)
})

test("/ lists the scenarios with what each is about, their sizes and an at each, and start opens / directly via CLI", async () => {
  const { agent } = await played()
  const rows = (agent.sees() as { scenarios: Row[] }).scenarios

  expect(agent.sees()).toMatchObject({ title: "Design Document" })
  expect(rows.map((r) => [r.at, r.name, r.about])).toEqual(SCENARIOS.map((s) => [`/scenarios/${s.name}`, s.name, s.about]))
  for (const r of rows) {
    expect(r.tokens).toBeGreaterThan(0)
    expect(r.tokens).toBeGreaterThanOrEqual(r.chars / 4)
    expect(r).not.toHaveProperty("delta")
  }
  expect(agent.offered()).toEqual(["play", "pin"])

  const start = (agent.sees("/scenarios/start/1") as { tellings: Telling[] }).tellings[0]!

  expect(start.carrier).toBe(`answer to ${WORD} /`)
  expect(start.text).toContain("surfaces:")
})

test("a read's answer is the door's text of the view plus the 1-line ownership steering footer while held", async () => {
  const { agent } = await played()
  const { n } = stepOf("work", `${WORD} /tabs/1/tasks/1`)
  const step = agent.sees(`/scenarios/work/${n}`) as Step
  const own = story(tasks)

  await own.agent.call("/", "add", { title: "Write the notes" })
  await own.agent.call("/", "add", { title: "Tag the release" })
  expect(step.tellings.map((t) => t.carrier)).toEqual([`answer to ${WORD} /tabs/1/tasks/1`])
  expect(step.tellings[0]!.text).toStartWith(whole(own.agent.sees("/tasks/1") as Json, { command: WORD, path: "/tabs/1/tasks/1" }).join("\n"))
  expect(step.tellings[0]!.text).toContain(`run \`${WORD} done /tasks\` when finished`)

  // Releasing with `done` ends ownership cleanly.
  const doneStep = stepOf("work", `${WORD} done /tabs/1`).step

  expect(doneStep.tellings[0]!.text).toContain("done: released /tasks")
})

test("reclaim scenario: person takes control, agent read & write are refused until explicit resume pulls the net diff", async () => {
  await played()

  const reclaim = plays.find((p) => p.name === "reclaim")!.steps
  const blockedPerson = reclaim.find((s) => s.did.includes("Person edit blocked"))!
  const tookPerson = reclaim.find((s) => s.did.includes("Person takes control"))!
  const refusedRead = reclaim.find((s) => s.did === `${WORD} /tabs/1` && s.tellings[0]!.text.startsWith("refused:"))!
  const refusedWrite = reclaim.find((s) => s.did.includes("Blocked write"))!
  const resumed = reclaim.find((s) => s.did === `${WORD} resume /tabs/1`)!

  expect(blockedPerson.did).toContain("refused: agent is editing /tasks")
  expect(tookPerson.did).not.toContain("refused")
  expect(refusedRead.tellings[0]!.text).toContain("the person took control of /tasks")
  expect(refusedWrite.tellings[0]!.text).toContain("the person took control of /tasks")
  expect(resumed.tellings[0]!.text).toContain("resumed /tasks")
  expect(resumed.tellings[0]!.text).toContain("Person takes control")
})

test("pull-based diffs: person actions appear on the agent's next read", async () => {
  await played()

  const beside = plays.find((p) => p.name === "beside")!.steps
  const readRoot = beside.find((s) => s.did === `${WORD} /` && s.tellings[0]!.text.includes("changed by"))!

  expect(readRoot.tellings[0]!.text).toContain("Bump the version")

  const decision = plays.find((p) => p.name === "decision")!.steps
  const finalRead = decision.at(-1)!

  expect(finalRead.tellings[0]!.text).toContain("changed by")
})

test("a scenario's path lists its steps with sizes and an at each; a step's path has its texts whole", async () => {
  const { agent } = await played()
  const work = agent.sees("/scenarios/work") as { steps: { at: string; n: number; who: string; given: string; tokens: number }[]; tokens: number }

  expect(work.steps.map((s) => s.at)).toEqual(SCENARIOS.find((s) => s.name === "work")!.steps.map((_, i) => `/scenarios/work/${i + 1}`))
  expect(work.steps.reduce((a, s) => a + s.tokens, 0)).toBe(work.tokens)

  const step = agent.sees("/scenarios/work/3") as Step

  expect(step).toMatchObject({ who: "agent", did: `${WORD} / open surface=tasks` })
  expect(step.changed).toContain("activity: agent · tasks /tasks · open surface=tasks")
  expect(agent.sees("/scenarios/work/99")).toBeUndefined()
  expect(agent.sees("/scenarios/none")).toBeUndefined()
})

test("a step carries what the person's page showed after it: each open tab at /, as the person reads it, and the tab in front", async () => {
  const { agent } = await played()
  const at = (did: string) => agent.sees(`/scenarios/decision/${stepOf("decision", did).n}/page`) as Page
  const task = (page: Page) => (page.tabs.find((t) => t.at === "/tasks")!.view as { tasks: Json[] }).tasks[0]
  const done = at(`${WORD} /tabs/1/tasks/1 done`)

  expect(at("says: Write the notes and the changelog, and have me check each.")).toEqual({ tabs: [] })
  expect(at(`${WORD} /tabs/1 add 'title=Write the notes'`)).toEqual({ tabs: [expect.objectContaining({ at: "/tasks", surface: "tasks" })] })
  expect(task(at(`${WORD} /tabs/1 add 'title=Write the notes'`))).toEqual({ at: "/tasks/1", n: 1, title: "Write the notes", status: "todo" })
  expect(task(done)).toMatchObject({ status: "review", approve: { kind: "handle", name: "approve" }, reopen: { name: "reopen" } })
  expect(task(at(`${WORD} /tabs/1/tasks/1 approve`))).toMatchObject({ at: "/tasks/2", n: 2, title: "Write the changelog", status: "todo" })

  const shownAt = (name: string, did: string) => plays.find((p) => p.name === name)!.steps[stepOf(name, did).n - 1]!.page.shown

  expect(shownAt("housekeeping", `${WORD} / show at=/tabs/1/tasks/1`)).toBe("/tasks")
  expect(shownAt("housekeeping", 'on the page: open surface="settings" at /')).toBe("/settings")
  expect(shownAt("moved", "on the page: close n=1 at /")).toBeUndefined()
  expect(shownAt("moved", 'on the page: open surface="tasks" at /')).toBe("/tasks")
  expect(plays.find((p) => p.name === "break")!.steps.find((s) => s.who === "root")!.page).toMatchObject({ asleep: true, tabs: [{}, {}] })
})

test("the demo's shape is read from its surfaces: places by pattern, their facts, the notice, what changes by itself", async () => {
  const { agent } = await played()
  const surfaces = (agent.sees("/demo") as { surfaces: Shape[] }).surfaces
  const tasks = surfaces.find((s) => s.name === "tasks")!
  const build = surfaces.find((s) => s.name === "build")!
  const own = (await import("../demo/surfaces/build/src/surface.ts")).default

  expect(surfaces.map((s) => s.name)).toEqual(["build", "tasks"])
  expect(tasks.description).toBe((await import("../demo/surfaces/tasks/src/surface.ts")).default.description)
  expect(tasks.views.map((v) => v.path)).toEqual(["/", "/tasks/:n"])
  expect(tasks.views[0]).toMatchObject({ facts: expect.arrayContaining(["title", "tasks: at n title status note"]), actions: [{ name: "add", inputs: ["title"] }] })
  expect(build).toMatchObject({ description: own.description, itself: ["watch"], views: [{ path: "/", actions: [{ name: "rerun", inputs: [] }] }] })
  expect(build.views[0]!.facts).toEqual(expect.arrayContaining(["status", "runs", "why"]))
})

test("pinned, every telling is the same as the pin; one that changed shows its delta, and its pinned text", async () => {
  const { agent, person } = await played()

  await person.call("/", "pin", {})
  expect((agent.sees() as { scenarios: Row[] }).scenarios.map((r) => r.delta)).toEqual(SCENARIOS.map(() => "same"))
  expect(agent.offered()).toEqual(["play", "pin", "unpin"])

  const texts = Object.fromEntries(plays.map((p) => [p.name, p.steps.map((s) => s.tellings.map((t) => t.text))]))
  const start = texts.start![0]![0]!
  const pinned = start.split("\n").slice(0, -1).join("\n")

  texts.start![0]![0] = pinned

  const altered = await played({ plays: [], playing: false, pin: { t: 0, texts } })
  const row = (altered.agent.sees() as { scenarios: Row[] }).scenarios.find((r) => r.name === "start")!
  const telling = (altered.agent.sees("/scenarios/start/1") as Step).tellings[0]!

  expect(row.delta).toMatch(/^\+\d+ tokens, \+1 lines; text differs$/)
  expect(telling).toMatchObject({ delta: expect.stringMatching(/\+1 lines; text differs$/), pinned })
  expect(lineDiff(telling.pinned!, telling.text).filter((d) => d.op !== " ")).toEqual([{ op: "+", line: start.split("\n").at(-1)! }])

  await altered.agent.call("/", "unpin", {})
  expect(altered.agent.sees()).not.toHaveProperty("pinned")
  expect((altered.agent.sees() as { scenarios: Row[] }).scenarios.every((r) => r.delta === undefined)).toBe(true)
})

test("the scenarios are grouped, canonical first, and each noise scenario plays cleanly", () => {
  const groups = SCENARIOS.map((s) => s.group)
  const steps = (name: string) => plays.find((p) => p.name === name)!.steps

  expect(groups.indexOf("noise")).toBeGreaterThan(0)
  expect(groups.slice(groups.indexOf("noise")).every((g) => g === "noise")).toBe(true)
  expect(SCENARIOS.filter((s) => s.group === "noise").map((s) => s.name)).toEqual(["housekeeping", "explained", "elsewhere", "long", "moved", "reload"])
  expect(steps("housekeeping").some((s) => s.page.tabs.some((t) => t.surface === "settings"))).toBe(true)
  expect(steps("moved").at(-1)!.page.tabs.map((t) => t.surface)).toEqual(["tasks"])
  expect(steps("moved").find((s) => s.did.includes("/tabs/1 add") && s.page.tabs.length === 1 && s.tellings[0]!.text.startsWith("refused"))).toBeDefined()
  expect(steps("reload").filter((s) => s.timing).length).toBeGreaterThan(0)
  expect(steps("reload").find((s) => s.who === "root")!.did).toBe("the root has loaded the changed code")
})

test("the page reads every told text without changing a character of it", () => {
  const texts = plays.flatMap((p) => p.steps.flatMap((s) => s.tellings.map((t) => t.text)))

  for (const text of texts) {
    const read = parts(text)

    expect(read.map((p) => p.text).join("\n")).toBe(text)
    for (const p of read) if (p.kind === "shaped") expect(p.lines.map((l) => l.spans.map((s) => s.text).join("")).join("\n")).toBe(p.text)
  }
})

test("the code changing plays again, and what then tells the agent otherwise is noticed", async () => {
  const { agent, world } = story(design)

  await world.settle((c) => c.kind === "watch", { kind: "changed" })
  expect(agent.sees()).toMatchObject({ playing: true })
  expect(agent.offered()).toEqual(["play"])
  await world.settle((c) => c.kind === "play", { kind: "played", plays })
  expect(agent.noticed()).toEqual([])

  await agent.call("/", "play", {})

  const shorter = plays.map((p) => (p.name === "work" ? { ...p, steps: p.steps.slice(0, -2) } : p))

  await world.settle((c) => c.kind === "play", { kind: "played", plays: shorter })
  expect(agent.noticed()).toEqual(["highlight: Played again: what work tells the agent changed"])
  expect(agent.sees()).not.toHaveProperty("playing")
})

test("a play always ends: stopped, it stops the step under way and its processes; failed, or restored after a restart, it is not playing", async () => {
  const stop = new AbortController()
  const began = Date.now()
  const waiting = play({ name: "waits", group: "noise", title: "", about: "", steps: [{ kind: "start" }, { kind: "wait", seconds: 30 }, { kind: "waited" }] }, stop.signal)

  setTimeout(() => stop.abort(), 2000)
  expect(await waiting).toMatchObject({ error: "stopped" })
  expect(Date.now() - began).toBeLessThan(10_000)

  const { agent, world } = story(design)

  await world.settle((c) => c.kind === "watch", { kind: "changed" })
  await world.settle((c) => c.kind === "play", { kind: "unplayed", error: "the play did not end within 120s, and was stopped" })
  expect(agent.sees()).not.toHaveProperty("playing")
  expect(agent.sees()).toMatchObject({ failure: "the play did not end within 120s, and was stopped" })
  expect(design.restore!({ plays, playing: true, again: true })).toMatchObject({ playing: false })
}, 20_000)

test("a play leaves nothing behind; what a play whose process was killed left, its demo's runtime too, the next play's sweep removes", async () => {
  const mine = () => readdirSync(PLAYS).filter((name) => name.startsWith(`${process.pid}-`))
  const runs = (pid: number) => {
    try {
      return process.kill(pid, 0)
    } catch {
      return false
    }
  }

  await play(SCENARIOS.find((s) => s.name === "start")!)
  expect(mine()).toEqual([])

  const script = `import { play } from ${JSON.stringify(new URL("../src/play.ts", import.meta.url).pathname)}
await play({ name: "killed", group: "noise", title: "", about: "", steps: [{ kind: "start" }, { kind: "wait", seconds: 30 }, { kind: "waited" }] })`
  const killed = Bun.spawn([process.execPath, "-e", script], { stdout: "ignore", stderr: "ignore" })
  const left = join(PLAYS, `${killed.pid}-`)
  const service = () => readdirSync(PLAYS).map((name) => join(PLAYS, name, ".baba/.state/sessions", SESSION, "baba/service.json")).find((file) => file.startsWith(left) && existsSync(file))
  let file: string | undefined

  for (let i = 0; i < 200 && !(file = service()); i++) await Bun.sleep(50)
  expect(file).toBeDefined()

  const { pid } = JSON.parse(readFileSync(file!, "utf8")) as { pid: number }

  killed.kill("SIGKILL")
  await killed.exited
  expect(runs(pid)).toBe(true)
  await swept()
  expect(readdirSync(PLAYS).filter((name) => join(PLAYS, name).startsWith(left))).toEqual([])
  expect(runs(pid)).toBe(false)
}, 30_000)
