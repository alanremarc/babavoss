// Stories for imagine's direction: root names it, records each turn and rewrites what it understands and the rail; what is
// too long is refused with its limit; a line the person marked off keeps its mark across a rewrite; marking, finalizing and
// reopening are the person's alone, and a final direction refuses root until the person reopens it. A rail step may name the
// board that pictures it: a board that does not stand is refused by name, and one deleted since reads as missing. A session
// with no direction still lists and opens boards; the direction survives a restart, the boards are read again from disk.
import { expect, test } from "bun:test"
import { story } from "babavoss/core"
import type { BoardFile } from "../src/files.ts"
import imagine from "../src/baba.ts"

const RAIL = "done | shape | the unit is a session\nnow | build | one baba, no records\nnext | prove live\nnext | land"

const board = (source: BoardFile["source"], name: string, title = name): BoardFile => ({
  source,
  name,
  board: { version: 2, title, grid: 20, widgets: [], edges: [] },
})
const disk = (boards: BoardFile[]) => ({ kind: "files" as const, boards, customViews: [], compiled: {} })
const refused = (why: string) => ({ outcome: "refused", reason: expect.stringContaining(why) })

test("an empty direction is shaping, and root fills it in: name, start, turns, what it understands, rail, next and open points", async () => {
  const { agent } = story(imagine)

  expect(agent.sees("/")).toMatchObject({ name: "", standing: "shaping", started: null, turns: [], understood: [], rail: [], final: null })
  expect(await agent.call("/", "set", { name: "shared-desk", line: "One direction per session, held by root and read by the person." })).toMatchObject({ outcome: "written" })
  expect(await agent.call("/", "turn", { said: "We don't have a unit of work we can refer to.", so: "" })).toMatchObject({ outcome: "written" })
  expect(await agent.call("/", "turn", { said: "Make it a baba: Direction.", so: "" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("so") })
  expect(await agent.call("/", "turn", { said: "Make it a baba: Direction.", so: "so: root's focus lives on a baba" })).toMatchObject({ outcome: "written" })
  expect(await agent.call("/", "understand", { lines: "A session has one direction.\nOnly you finalize it." })).toMatchObject({ outcome: "written" })
  expect(await agent.call("/", "rail", { steps: RAIL })).toMatchObject({ outcome: "written" })
  expect(await agent.call("/", "next", { text: "Root builds the baba.", who: "root" })).toMatchObject({ outcome: "written" })
  expect(await agent.call("/", "open", { points: "is an issue a unit?\ndoes Baba know units?" })).toMatchObject({ outcome: "written" })

  expect(agent.sees("/")).toMatchObject({
    name: "shared-desk",
    standing: "build",
    started: { said: "We don't have a unit of work we can refer to." },
    turns: [{ said: "Make it a baba: Direction.", so: "so: root's focus lives on a baba" }],
    understood: [{ k: 1, text: "A session has one direction.", off: false }, { k: 2, off: false }],
    rail: [{ state: "done", step: "shape" }, { state: "now", step: "build" }, { state: "next", step: "prove live", note: "" }, { step: "land" }],
    next: { text: "Root builds the baba.", who: "root" },
    open: ["is an issue a unit?", "does Baba know units?"],
  })
})

test("what is too long is refused, saying its limit, and changes nothing", async () => {
  const { agent } = story(imagine)

  expect(await agent.call("/", "set", { name: "Shared Desk", line: "x" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("lowercase") })
  expect(await agent.call("/", "set", { name: "a".repeat(33), line: "x" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("32") })
  expect(await agent.call("/", "set", { name: "desk", line: "x".repeat(121) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("120") })
  expect(await agent.call("/", "turn", { said: "x".repeat(281), so: "" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("280") })
  expect(await agent.call("/", "turn", { said: "x", so: "y".repeat(121) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("120") })
  expect(await agent.call("/", "understand", { lines: Array.from({ length: 8 }, (_, i) => `line ${i}`).join("\n") })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("7") })
  expect(await agent.call("/", "understand", { lines: "x".repeat(161) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("160") })
  expect(await agent.call("/", "rail", { steps: Array.from({ length: 10 }, (_, i) => `next | step ${i}`).join("\n") })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("9") })
  expect(await agent.call("/", "rail", { steps: `now | ${"s".repeat(33)}` })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("32") })
  expect(await agent.call("/", "rail", { steps: `now | build | ${"n".repeat(91)}` })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("90") })
  expect(await agent.call("/", "rail", { steps: "now | a\nnow | b" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("one step") })
  expect(await agent.call("/", "rail", { steps: "doing | a" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("done, now, next, skipped") })
  expect(await agent.call("/", "rail", { steps: "next | a\nnext | a" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining('two steps are named "a"') })
  expect(await agent.call("/", "open", { points: Array.from({ length: 6 }, (_, i) => `point ${i}`).join("\n") })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("5") })
  expect(await agent.call("/", "open", { points: "p".repeat(91) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("90") })
  expect(await agent.call("/", "next", { text: "x".repeat(121), who: "person" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("120") })
  expect(agent.sees("/")).toMatchObject({ name: "", line: "", started: null, understood: [], rail: [], open: [] })
})

test("the person marks a line off by a click, an agent cannot, and the mark stays on a line root leaves unchanged", async () => {
  const { agent, person } = story(imagine)

  await agent.call("/", "understand", { lines: "A session has one direction.\nRoot builds it alone.\nOnly you finalize it." })
  expect(await agent.call("/", "off", { k: 2 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("person's alone") })
  expect(await person.call("/", "off", { k: 4 })).toMatchObject({ outcome: "refused" })
  expect(await person.call("/", "off", { k: 2 })).toMatchObject({ outcome: "written" })
  expect(agent.sees("/")).toMatchObject({ understood: [{ off: false }, { text: "Root builds it alone.", off: true }, { off: false }] })

  await agent.call("/", "understand", { lines: "A session has one direction.\nRoot builds it alone.\nOnly you finalize it, with a note." })
  expect(agent.sees("/")).toMatchObject({ understood: [{ off: false }, { off: true }, { text: "Only you finalize it, with a note.", off: false }] })
  await agent.call("/", "understand", { lines: "A session has one direction.\nRoot builds it with members.\nOnly you finalize it, with a note." })
  expect(agent.sees("/")).toMatchObject({ understood: [{ off: false }, { text: "Root builds it with members.", off: false }, { off: false }] })

  await person.call("/", "off", { k: 1 })
  expect(await person.call("/", "off", { k: 1 })).toMatchObject({ outcome: "written" })
  expect(agent.sees("/")).toMatchObject({ understood: [{ off: false }, { off: false }, { off: false }] })
})

test("only the person finalizes and reopens; a final direction refuses root's writes and the person's own edits until reopened", async () => {
  const { agent, person } = story(imagine)

  await agent.call("/", "set", { name: "shared-desk", line: "One direction per session." })
  await agent.call("/", "understand", { lines: "A session has one direction." })
  await agent.call("/", "rail", { steps: RAIL })
  expect(await person.call("/", "set", { name: "mine", line: "x" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("not offered") })
  expect(await person.call("/", "rail", { steps: "now | mine" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("not offered") })
  expect(await agent.call("/", "finalize", { note: "" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("person's alone") })
  expect(await person.call("/", "finalize", { note: "x".repeat(281) })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("280") })
  expect(await person.call("/", "finalize", { note: "Good enough: built and proven." })).toMatchObject({ outcome: "written" })
  expect(agent.sees("/")).toMatchObject({ standing: "final", final: { note: "Good enough: built and proven." } })
  expect(agent.offered("/")).not.toContain("finalize")
  expect(agent.offered("/")).toContain("reopen")
  expect(person.offered("/")).toEqual(["reopen", "create_board"])
  expect(await person.call("/", "off", { k: 1 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("not offered") })

  for (const [handle, args] of [
    ["set", { name: "other", line: "x" }],
    ["turn", { said: "one more thing", so: "so: more" }],
    ["understand", { lines: "x" }],
    ["rail", { steps: "now | x" }],
    ["next", { text: "x", who: "root" }],
    ["open", { points: "x" }],
  ] as const) {
    expect(await agent.call("/", handle, args)).toMatchObject({ outcome: "refused", reason: expect.stringContaining("finalized") })
  }
  expect(await agent.call("/", "reopen", {})).toMatchObject({ outcome: "refused", reason: expect.stringContaining("person's alone") })
  expect(await person.call("/", "reopen", {})).toMatchObject({ outcome: "written" })
  expect(agent.sees("/")).toMatchObject({ standing: "build", final: null })
  expect(await agent.call("/", "turn", { said: "one more thing", so: "" })).toMatchObject({ outcome: "written" })
})

test("a rail step names the board that pictures it; a board that does not stand is refused by name, one deleted since reads as missing", async () => {
  const { agent, person, world } = story(imagine)

  expect(await agent.call("/", "rail", { steps: "now | shape | | tracked/system-map" })).toMatchObject(refused("not read yet"))
  await world.send(disk([board("tracked", "system-map", "System map"), board("local", "draft")]))

  expect(await agent.call("/", "rail", { steps: "now | shape | | tracked/nowhere" })).toMatchObject(refused("no board tracked/nowhere"))
  expect(await agent.call("/", "rail", { steps: "now | shape | | system-map" })).toMatchObject(refused("SOURCE/SLUG"))
  expect(await agent.call("/", "rail", { steps: "now | shape | | shared/system-map" })).toMatchObject(refused("tracked or local"))
  expect(agent.sees("/")).toMatchObject({ rail: [] })

  const steps = "done | frame | the question | local/draft\nnow | shape | where it heads | tracked/system-map\nnext | build"

  expect(await agent.call("/", "rail", { steps })).toMatchObject({ outcome: "written" })
  expect(person.sees("/")).toMatchObject({
    rail: [
      { step: "frame", board: { at: "/boards/local/draft", title: "draft" } },
      { step: "shape", note: "where it heads", board: { at: "/boards/tracked/system-map", title: "System map" } },
      { step: "build" },
    ],
  })
  expect((agent.sees("/") as { rail: object[] }).rail[2]).not.toHaveProperty("board")

  await world.send(disk([board("local", "draft")]))
  expect(agent.sees("/")).toMatchObject({
    rail: [{ board: { at: "/boards/local/draft" } }, { board: { at: "/boards/tracked/system-map", missing: true } }, { step: "build" }],
  })
  expect(agent.sees("/boards/tracked/system-map")).toBeUndefined()

  await world.send(disk([board("local", "draft"), board("tracked", "system-map", "System map")]))
  expect((agent.sees("/") as { rail: { board?: object }[] }).rail[1]?.board).not.toHaveProperty("missing")
})

test("a session with no direction still opens, lists and shows boards, and creates one", async () => {
  const { agent, person, world } = story(imagine)

  await world.send(disk([board("tracked", "system-map", "System map")]))
  expect(agent.sees("/")).toMatchObject({
    name: "",
    standing: "shaping",
    rail: [],
    boards: [{ at: "/boards/tracked/system-map", title: "System map", source: "tracked" }],
  })
  expect(person.sees("/boards/tracked/system-map")).toMatchObject({ title: "System map", file: "canvases/system-map.canvas.json", widgets: [] })
  expect(agent.offered("/boards/tracked/system-map")).toContain("place_near")
  expect(await agent.call("/", "create_board", { source: "local", name: "sketch", title: "Sketch", state: "" })).toMatchObject({ outcome: "written" })
  expect(agent.sees("/")).toMatchObject({ boards: [{ name: "sketch" }, { name: "system-map" }] })
})

test("the direction survives a restart; the boards are read again from disk, never from what the session kept", async () => {
  const s = story(imagine)

  await s.world.send(disk([board("tracked", "system-map", "System map")]))
  await s.agent.call("/", "set", { name: "shared-desk", line: "One direction per session." })
  await s.agent.call("/", "rail", { steps: "now | shape | | tracked/system-map" })
  await s.person.call("/", "finalize", { note: "done" })
  await s.restart()

  expect(s.agent.sees("/")).toMatchObject({
    name: "shared-desk",
    standing: "final",
    final: { note: "done" },
    boards: [],
    rail: [{ step: "shape", board: { at: "/boards/tracked/system-map" } }],
  })
  expect((s.agent.sees("/") as { rail: { board: object }[] }).rail[0]?.board).not.toHaveProperty("missing")
  expect(s.agent.sees("/boards/tracked/system-map")).toBeUndefined()

  await s.world.send(disk([board("tracked", "system-map", "Read again")]))
  expect(s.agent.sees("/")).toMatchObject({ boards: [{ title: "Read again" }], rail: [{ board: { title: "Read again" } }] })
})

test("a kept direction comes back whole, and a kept model of another shape comes back empty where it does not fit", () => {
  const direction = {
    name: "desk",
    line: "l",
    turns: [{ said: "s", so: "", t: 1 }],
    understood: [{ text: "u", off: true }],
    rail: [],
    next: { text: "n", who: "person" },
    open: ["o"],
    final: null,
  }

  expect(story(imagine, { model: imagine.restore!({ direction, boards: [board("tracked", "kept")] }) }).agent.sees("/")).toMatchObject({
    name: "desk",
    started: { said: "s" },
    understood: [{ off: true }],
    next: { who: "person" },
    open: ["o"],
    boards: [],
  })
  expect(story(imagine, { model: imagine.restore!({ direction: { name: 3 } }) }).agent.sees("/")).toMatchObject({
    name: "",
    started: null,
    next: { text: "", who: "root" },
    final: null,
  })
  expect(story(imagine, { model: imagine.restore!(null) }).agent.sees("/")).toMatchObject({ name: "", rail: [] })
})
