// Stories of the journal: a question is asked before anything is kept; a kept piece says by itself, from the tree, that
// it holds, moved, changed or is gone; each traced call leaves one line in the open exploration and none without one;
// an answer closes it; the memory outlives the session, is shared with another session, and is never overwritten by a
// stale copy; and nothing of it is written into the repository.
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, test } from "bun:test"
import { story } from "babavoss/core"
import { folder, memory, type Exploration } from "../src/journal.ts"
import { createExplorer } from "../src/surface.ts"
import { opened, snapshot, standIn } from "./fixtures.ts"

type Piece = { k: number; piece: string; why: string; status: string; now?: string }
type Asked = { pieces: Piece[]; trace: string[]; open: boolean; answered: string }

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
})

const explorer: typeof opened = async (options) => {
  const it = await opened(options)

  cleanups.push(it.project.cleanup)

  return it
}
/** A state directory on disk, as a session's `BABAVOSS_PROJECT_STATE_DIR` is. */
const stateDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "explorer-state-"))

  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))

  return dir
}
/** Waits until `ok` holds, as long as a file event takes to be heard, and no longer. */
const poll = async (ok: () => boolean, timeout = 3000) => {
  const until = Date.now() + timeout

  while (!ok()) {
    if (Date.now() > until) throw new Error("never came to hold")
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

test("keep is refused with no open exploration, and the refusal says to ask first", async () => {
  const { agent } = await explorer()

  expect(await agent.call("/", "keep", { path: "src/core/clock.ts", lines: "5-7", why: "the clock" })).toEqual({
    outcome: "refused",
    reason: "no exploration is open: ask first with `explore question=…`, then keep the places that answer it",
  })

  await agent.call("/", "explore", { question: "Where does time start?" })
  await agent.call("/", "answer", { n: 1, text: "At one." })

  expect(await agent.call("/", "keep", { path: "src/core/clock.ts", lines: "5-7", why: "the clock" })).toMatchObject({ outcome: "refused", reason: "exploration 1 is answered: `reopen n=1` to keep more in it, or `explore question=…` to ask a new one" })
})

test("keep is refused for a path outside the project and a range outside the file", async () => {
  const { agent } = await explorer()

  await agent.call("/", "explore", { question: "Where does time start?" })

  expect(await agent.call("/", "keep", { path: "../elsewhere.ts", why: "no" })).toMatchObject({ outcome: "refused", reason: "../elsewhere.ts is outside the project: a piece is a place in this tree" })
  expect(await agent.call("/", "keep", { path: "src/core/clock.ts", lines: "6-12", why: "no" })).toMatchObject({ outcome: "refused", reason: "lines 6-12 are outside src/core/clock.ts, which has 7 lines" })
  expect(await agent.call("/", "keep", { path: "src/core", lines: "1-2", why: "no" })).toMatchObject({ outcome: "refused", reason: "src/core is a directory: keep it whole, with no lines" })
})

test("a piece holds, then moved after lines are inserted above it, then changed once its text is edited, then gone once its file is deleted", async () => {
  const { agent, person, project, repo, world } = await explorer()

  await agent.call("/", "explore", { question: "Where does time start?" })
  await agent.call("/", "keep", { path: "src/core/clock.ts", lines: "5-7", why: "clock returns the start" })
  await agent.call("/", "keep", { path: "src/core", why: "all of time lives here" })

  const stands = () => (person.sees("/journal/1") as Asked).pieces.map((piece) => [piece.piece, piece.status, piece.now ?? ""])

  expect(stands()).toEqual([
    ["src/core/clock.ts:5-7", "holds", ""],
    ["src/core", "holds", ""],
  ])

  project.write("src/core/clock.ts", `// A header.\n// Two lines of it.\n${project.read("src/core/clock.ts")}`)
  expect(stands()[0]).toEqual(["src/core/clock.ts:5-7", "moved", "7-9"])

  project.write("src/core/clock.ts", project.read("src/core/clock.ts").replace("return start", "return start + 1"))
  expect(stands()[0]).toEqual(["src/core/clock.ts:5-7", "changed", ""])

  project.remove("src/core/clock.ts")
  expect(stands()).toEqual([
    ["src/core/clock.ts:5-7", "gone", ""],
    ["src/core", "holds", ""],
  ])

  // Nobody said so: the person's page is read again once the working tree is heard to change.
  repo.stir()
  await world.idle()
  expect(person.sees("/~tree")).toMatchObject({ stirred: 1 })
})

test("a traced call adds exactly one trace line to the open exploration, none without one, and none for the person's own clicks", async () => {
  const { agent, person } = await explorer()
  const traced = () => (agent.sees("/journal/1") as Asked).trace

  await agent.call("/", "search", { query: "clock" })
  await agent.call("/", "open", { path: "src/core/clock.ts" })
  await agent.call("/", "explore", { question: "Who reaches the clock?" })
  expect(traced()).toEqual([])

  await agent.call("/", "reach", { path: "src/core/clock.ts" })
  expect(traced()).toHaveLength(1)
  expect(traced()[0]).toMatch(/reach src\/core\/clock\.ts → 2 files reach it, 1 at 1, 1 at 2; entries bin cli at 2$/)

  await agent.call("/", "search", { query: "clock" })
  await agent.call("/", "open", { path: "src/core/run.ts" })
  await agent.call("/", "map", { base: "main" })
  await agent.call("/", "keep", { path: "src/core/run.ts", lines: "3", why: "run is what starts the clock" })
  expect(traced().map((line) => line.split(" ")[1])).toEqual(["reach", "search", "open", "map", "keep"])

  await person.call("/", "open", { path: "docs/notes.md" })
  await person.call("/", "search", { query: "notes" })
  expect(traced()).toHaveLength(5)

  await agent.call("/", "answer", { n: 1, text: "The CLI, through run." })
  await agent.call("/", "search", { query: "page" })
  expect(traced()).toHaveLength(5)
})

test("an answer closes an exploration, is rewritten by answering again, and reopen opens it again as the current one", async () => {
  const { agent } = await explorer()

  await agent.call("/", "explore", { question: "Where does time start?" })
  await agent.call("/", "answer", { n: 1, text: "At zero." })
  await agent.call("/", "answer", { n: 1, text: "At one." })
  expect(agent.sees("/journal/1")).toMatchObject({ open: false, answered: "At one." })

  await agent.call("/", "explore", { question: "What reads the clock?" })
  await agent.call("/", "reopen", { n: 1 })
  expect(agent.sees("/")).toMatchObject({ now: { n: 1, open: true } })
  expect(agent.sees("/journal")).toMatchObject({ explorations: [{ n: 2, open: true }, { n: 1, open: true }] })
})

test("the journal and strokes written in one session are read by a fresh surface over the same store", async () => {
  const store = memory()
  const first = await explorer({ store })

  await first.agent.call("/", "explore", { question: "Where does time start?" })
  await first.agent.call("/", "keep", { path: "src/core/clock.ts", lines: "3", why: "the start is one" })
  await first.agent.call("/", "stroke", { n: 0, title: "Move the clock into its own package", why: "Two packages read it.", paths: "src/core, src/clock" })
  await first.world.idle()

  const project = first.project
  const repo = standIn(project.dir)
  const second = story(createExplorer({ project: project.dir, store, git: repo.git }), { effects: "real" })

  await second.world.idle()

  expect(second.agent.sees("/journal/1")).toMatchObject({ title: "Where does time start?", pieces: [{ piece: "src/core/clock.ts:3", why: "the start is one", status: "holds" }] })
  expect(second.agent.sees("/strokes/1")).toMatchObject({ title: "Move the clock into its own package", state: "planned", paths: [{ path: "src/core" }, { path: "src/clock" }] })
  // A new session has no current exploration of its own.
  expect(second.agent.sees("/")).toMatchObject({ now: "no exploration is current: `explore question=…` opens one" })
})

test("a write from another session is heard and shown, and never overwritten by this session's stale copy", async () => {
  const { agent, person, store, world } = await explorer()

  await agent.call("/", "explore", { question: "Where does time start?" })
  await world.idle()

  const theirs = store.read().explorations[0]!

  // Heard: another session answers it, and the page shows that answer.
  store.outside("explorations", { ...theirs, v: theirs.v + 1, answer: "Another session says: at one.", open: false })
  await world.idle()
  expect(person.sees("/journal/1")).toMatchObject({ answered: "Another session says: at one.", open: false })

  // Not yet heard: another session writes between two looks, and this one writes from the copy it holds.
  const now = store.read().explorations[0]!

  store.outside("explorations", { ...now, v: now.v + 1, answer: "The newest word, from elsewhere." }, false)
  await agent.call("/", "reopen", { n: 1 })
  await world.idle()

  expect(store.read().explorations[0]).toMatchObject({ answer: "The newest word, from elsewhere.", open: false })
  expect(person.sees("/journal/1")).toMatchObject({ answered: "The newest word, from elsewhere.", open: false })
  expect(agent.noticed()).toEqual(["another session changed exploration 1 first: its version stands, and this one was not written"])
})

test("once a write is refused as stale, no later write of this session lands on the stored record until it holds that record", async () => {
  const { agent, person, store, world } = await explorer()

  await agent.call("/", "explore", { question: "Where does time start?" })
  await world.idle()

  const now = store.read().explorations[0]!

  // Another session answers between two looks; this one keeps twice from the copy it holds, before it hears that answer.
  store.outside("explorations", { ...now, v: now.v + 1, answer: "THEIRS", open: false }, false)
  await Promise.all([
    agent.call("/", "keep", { path: "src/core/clock.ts", lines: "3", why: "the start" }),
    agent.call("/", "keep", { path: "src/core/run.ts", lines: "3", why: "run starts it" }),
    agent.call("/", "keep", { path: "src/core", why: "all of time" }),
  ])
  await world.idle()

  expect(store.read().explorations[0]).toMatchObject({ answer: "THEIRS", open: false, pieces: [] })
  expect(person.sees("/journal/1")).toMatchObject({ answered: "THEIRS", open: false, pieces: [] })
  expect(agent.noticed()).toContain("another session changed exploration 1 first: its version stands, and this one was not written")

  // Once it holds the stored record, this session writes again.
  await agent.call("/", "reopen", { n: 1 })
  await agent.call("/", "keep", { path: "src/core/clock.ts", lines: "3", why: "the start" })
  await world.idle()
  expect(store.read().explorations[0]).toMatchObject({ answer: "THEIRS", open: true, pieces: [{ path: "src/core/clock.ts" }] })
})

test("nothing is written into the repository: exploring, keeping, planning and reading leave the project's files as they were", async () => {
  const { agent, person, project, world } = await explorer()
  const before = snapshot(project.dir)

  await agent.call("/", "explore", { question: "Where does time start?" })
  await agent.call("/", "keep", { path: "src/core/clock.ts", lines: "3", why: "the start" })
  await agent.call("/", "stroke", { n: 0, title: "Split the clock", why: "", paths: "src/core" })
  await agent.call("/", "move", { n: 1, state: "doing" })
  await agent.call("/", "open", { path: "src/core/clock.ts" })
  await agent.call("/", "reach", { path: "src/core" })
  await person.call("/", "fold", { path: "src" })
  await agent.call("/", "answer", { n: 1, text: "At one." })
  await world.idle()

  expect(snapshot(project.dir)).toEqual(before)
})

test("on disk, a write of one session is heard by another, and a burst built on a refused write never lands over the other's record", async () => {
  const dir = stateDir()
  const first = await explorer({ store: folder(dir) })
  const second = await explorer({ store: folder(dir), project: first.project })

  await first.agent.call("/", "explore", { question: "Where does time start?" })
  await first.world.idle()
  await poll(() => (second.person.sees("/journal") as { explorations: unknown[] }).explorations.length === 1)
  expect(second.person.sees("/journal/1")).toMatchObject({ title: "Where does time start?", open: true })

  // The second session answers; the first keeps three times at once, before the file event of that answer is heard.
  const stored = folder(dir).read().explorations[0]!

  expect(folder(dir).write("explorations", { ...stored, v: stored.v + 1, answer: "THEIRS", open: false }, stored)).toBe(true)
  await Promise.all([
    first.agent.call("/", "keep", { path: "src/core/clock.ts", lines: "3", why: "the start" }),
    first.agent.call("/", "keep", { path: "src/core/run.ts", lines: "3", why: "run starts it" }),
    first.agent.call("/", "keep", { path: "src/core", why: "all of time" }),
  ])
  await first.world.idle()

  expect(folder(dir).read().explorations[0]).toMatchObject({ answer: "THEIRS", open: false, pieces: [] })
  await poll(() => (first.person.sees("/journal/1") as Asked).answered === "THEIRS")
  expect(first.person.sees("/journal/1")).toMatchObject({ open: false, pieces: [] })
  // Written whole: no temporary file is left beside the record.
  expect(readdirSync(join(dir, "explorations"))).toEqual(["1.json"])
})

test("on disk, a write made from anything but the stored record is refused and leaves the file as it was", () => {
  const store = folder(stateDir())
  const asked: Exploration = { n: 1, v: 1, question: "Where?", answer: "", open: true, pieces: [], trace: [], dropped: 0, t: 0 }

  expect(store.write("explorations", asked, undefined)).toBe(true)
  // A second first write of the same n: the file is there, so it is refused.
  expect(store.write("explorations", { ...asked, question: "Elsewhere?" }, undefined)).toBe(false)
  // Made from a copy at the same version but other content: refused.
  expect(store.write("explorations", { ...asked, v: 2, answer: "mine" }, { ...asked, answer: "a copy never stored" })).toBe(false)
  expect(store.read().explorations).toEqual([asked])
  // Made from the stored record: written.
  expect(store.write("explorations", { ...asked, v: 2, answer: "At one." }, asked)).toBe(true)
  expect(store.read().explorations[0]).toMatchObject({ v: 2, answer: "At one." })
})
