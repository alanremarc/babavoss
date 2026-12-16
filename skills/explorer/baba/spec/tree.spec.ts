// Stories of the tree and the change: the standing map reads in one line and marks the rows it touches; a stroke is
// told how many of its paths the standing map touches, and follows it as the working tree changes; a kept piece and a
// planned stroke mark their rows; reach needs no change; a map is read in steps; the tree reads a directory at a time and opens files.
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, test } from "bun:test"
import { opened } from "./fixtures.ts"

type Entry = { name: string; path: string; changed?: { status?: string; files?: number }; kept?: number; planned?: true }
type Dir = { entries: Entry[] }

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
})

const explorer = async () => {
  const it = await opened()

  cleanups.push(it.project.cleanup)

  return it
}
const rows = (view: unknown) => ((view as Dir | undefined)?.entries ?? []).map((entry) => ({ ...entry }))

test("a stroke's touched count follows the standing map as the working tree changes", async () => {
  const { agent, person, repo, world } = await explorer()

  await agent.call("/", "stroke", { n: 0, title: "Split the clock from the core", why: "The UI reads it too.", paths: "src/core, src/ui, src/clock" })
  expect(agent.sees("/strokes/1")).toMatchObject({ touched: "0 of 3 paths touched", paths: [{ path: "src/core", touched: "not yet" }, { path: "src/ui", touched: "not yet" }, { path: "src/clock", touched: "not yet" }] })

  repo.change(["src/core/clock.ts", "src/core/run.ts"])
  repo.stir()
  await world.idle()
  expect(agent.sees("/strokes/1")).toMatchObject({ touched: "1 of 3 paths touched", paths: [{ path: "src/core", touched: "2 files" }, { touched: "not yet" }, { touched: "not yet" }] })

  repo.change(["src/core/clock.ts", "src/ui/page.ts"])
  repo.stir()
  await world.idle()
  expect(person.sees("/")).toMatchObject({ strokes: [{ title: "Split the clock from the core", state: "planned", touched: "2 of 3 paths touched" }] })
})

test("the standing map reads in one line, and its change marks the rows it touches up the tree", async () => {
  const { agent, person, repo, world } = await explorer()

  expect(agent.sees("/")).toMatchObject({ change: { at: "/maps/branch", said: "nothing changed from main" } })

  repo.change(["src/core/clock.ts"])
  repo.stir()
  await world.idle()
  expect(agent.sees("/")).toMatchObject({ change: { said: "1 file +1 −1 from main, reaching 2 more" } })

  expect(rows(person.sees("/~dir")).find((row) => row.name === "src")).toMatchObject({ changed: { files: 1 } })
  expect(rows(person.sees("/~dir/src/core")).find((row) => row.name === "clock.ts")).toMatchObject({ changed: { status: "modified" } })
  expect(rows(person.sees("/~dir/src/core")).find((row) => row.name === "run.ts")?.changed).toBeUndefined()
})

test("a kept piece and a planned stroke mark their rows and the directories above them; a done stroke marks none", async () => {
  const { agent, person } = await explorer()

  await agent.call("/", "explore", { question: "Where does time start?" })
  await agent.call("/", "keep", { path: "src/core/clock.ts", lines: "3", why: "the start" })
  await agent.call("/", "stroke", { n: 0, title: "Docs for the clock", why: "", paths: "docs" })

  expect(rows(person.sees("/~dir")).map((row) => [row.name, row.kept ?? 0, !!row.planned])).toEqual([
    ["bin", 0, false],
    ["docs", 0, true],
    ["src", 1, false],
    ["package.json", 0, false],
  ])
  expect(rows(person.sees("/~dir/src/core")).find((row) => row.name === "clock.ts")).toMatchObject({ kept: 1 })

  await agent.call("/", "move", { n: 1, state: "done" })
  expect(rows(person.sees("/~dir")).find((row) => row.name === "docs")?.planned).toBeUndefined()
  expect(agent.sees("/")).toMatchObject({ strokes: [], settled: "1 done or dropped, at /strokes" })
})

test("a file opened on the person's pane says its change and the pieces kept on it, by line", async () => {
  const { agent, person, repo, world } = await explorer()

  repo.change(["src/core/clock.ts"])
  repo.stir()
  await world.idle()
  await agent.call("/", "explore", { question: "Where does time start?" })
  await agent.call("/", "keep", { path: "src/core/clock.ts", lines: "5-7", why: "clock returns the start" })
  await agent.call("/", "open", { path: "src/core/clock.ts" })

  expect(person.sees("/")).toMatchObject({ tabs: [{ at: "/open/src/core/clock.ts", path: "src/core/clock.ts", pinned: false }], pointed: { path: "src/core/clock.ts", n: 1 } })
  expect(person.sees("/open/src/core/clock.ts")).toMatchObject({
    path: "src/core/clock.ts",
    change: { status: "modified", plus: 1, minus: 1, at: "/maps/branch/src/core/clock.ts" },
    pieces: [{ lines: "5-7", why: "clock returns the start", status: "holds", question: "Where does time start?" }],
    reach: { files: 2, entries: ["bin cli at 2"] },
    file: { kind: "text", lines: 8 },
  })
})

test("reach needs no change: it names who reaches a file or a directory, by distance, up to the entries", async () => {
  const { agent } = await explorer()

  await agent.call("/", "reach", { path: "src/core" })
  expect(agent.sees("/")).toMatchObject({ reached: { path: "src/core", files: 1, rings: "1 at 1", nearest: ["bin/cli.ts"], entries: ["bin cli at 1"] } })

  expect(await agent.call("/", "reach", { path: "src/nowhere.ts" })).toMatchObject({ outcome: "refused", reason: "no such path: src/nowhere.ts" })
})

test("a map is read from another base by name, then in steps: the whole, a directory, a file's hunks; an unknown base is told", async () => {
  const { agent, repo, world } = await explorer()

  repo.change(["src/core/clock.ts", "src/ui/page.ts"])
  await agent.call("/", "map", { base: "v1.0" })
  await world.idle()

  expect(agent.sees("/maps")).toMatchObject({ maps: [{ name: "branch", state: "read" }, { name: "v1.0", state: "read", said: "2 files +2 −2 from v1.0, reaching 2 more" }] })
  expect(agent.sees("/maps/v1.0")).toMatchObject({ files: 2, first: [{ path: "src/core/clock.ts" }, { path: "src/ui/page.ts" }], entries: { reached: [{ name: "bin cli", at: 2 }] } })
  expect(agent.sees("/maps/v1.0/src/core")).toMatchObject({ kind: "dir", touched: 1, children: [{ name: "clock.ts", touched: 1 }, { name: "run.ts", outside: 1 }] })
  expect(agent.sees("/maps/v1.0/src/core/clock.ts/~diff")).toMatchObject({ hunks: [{ line: 1, text: "  -was\n1 +now\n" }] })

  await agent.call("/", "map", { base: "nowhere" })
  await world.idle()
  expect(agent.noticed()).toEqual(["no base nowhere: git knows no branch, tag, commit or tree by that name"])
})

test("the tree is read a directory at a time, dotfiles at their own path, names found by the page's own filter, and keeps one preview tab beside pinned ones", async () => {
  const { agent, person, project } = await explorer()

  project.write(".env", "SECRET=1\n")
  expect(rows(person.sees("/~dir")).map((row) => row.name)).toEqual(["bin", "docs", "src", "package.json"])

  expect(rows(person.sees("/~all")).map((row) => row.name)).toContain(".env")
  expect(rows(person.sees("/~dir/src/core")).map((row) => row.name)).toEqual(["clock.ts", "run.ts"])
  expect(person.sees("/~dir/package.json")).toBeUndefined()
  expect(person.sees("/~find/clock")).toMatchObject({ query: "clock", hits: ["src/core/clock.ts"] })

  await agent.call("/", "search", { query: "clock" })
  expect(agent.sees("/")).toMatchObject({ found: { query: "clock", hits: ["src/core/clock.ts"] } })

  await agent.call("/", "open", { path: "src/core/run.ts" })
  await agent.call("/", "open", { path: "src/core/clock.ts" })
  await person.call("/", "pin", { path: "docs/notes.md" })
  expect(person.sees("/")).toMatchObject({ tabs: [{ path: "src/core/clock.ts", pinned: false }, { path: "docs/notes.md", pinned: true }] })

  await person.call("/", "close", { path: "docs/notes.md" })
  expect(person.sees("/")).toMatchObject({ tabs: [{ path: "src/core/clock.ts" }] })

})

test("a file whose name needs escaping reads at the raw `at` handed out and at that `at` escaped as `baba` sends it; so does one 30 directories down", async () => {
  const { agent, project, repo, world } = await explorer()
  const deep = `${Array.from({ length: 30 }, (_, i) => `d${i}`).join("/")}/leaf.md`
  const escaped = (at: string) => at.split("/").map(encodeURIComponent).join("/")

  for (const path of ["docs/a b.md", "notes/café.md", "50%.md", deep]) project.write(path, "# Here\n")
  await agent.call("/", "explore", { question: "Do odd names read?" })

  for (const path of ["docs/a b.md", "notes/café.md", "50%.md", deep]) {
    await agent.call("/", "open", { path })

    const tab = (agent.sees("/") as { tabs: { at: string; path: string }[] }).tabs.find((it) => it.path === path)!

    expect(tab.at).toBe(`/open/${path}`)
    expect(agent.sees(tab.at)).toMatchObject({ path })
    expect(agent.sees(escaped(tab.at))).toMatchObject({ path })
  }

  await agent.call("/", "keep", { path: "docs/a b.md", why: "a space" })
  expect(agent.sees("/journal/1")).toMatchObject({ pieces: [{ piece: "docs/a b.md", at: "/open/docs/a b.md" }] })

  repo.change(["docs/a b.md", deep])
  repo.stir()
  await world.idle()
  expect(agent.sees(escaped("/maps/branch/docs/a b.md/~diff"))).toMatchObject({ path: "docs/a b.md" })
  expect(agent.sees(`/maps/branch/${deep}/~diff`)).toMatchObject({ path: deep })
})

test("a stroke over the project's root, said `.` or `./`, is touched by any change, and is said `.`", async () => {
  const { agent, repo, world } = await explorer()

  await agent.call("/", "stroke", { n: 0, title: "Touch everything", why: "", paths: "." })
  await agent.call("/", "stroke", { n: 0, title: "Touch everything again", why: "", paths: "./" })
  repo.change(["src/core/clock.ts"])
  repo.stir()
  await world.idle()

  for (const n of [1, 2]) expect(agent.sees(`/strokes/${n}`)).toMatchObject({ touched: "1 of 1 paths touched", paths: [{ path: ".", at: "/maps/branch", touched: "1 file" }] })
})

test("a symlink that leaves the project is outside it: nothing through it opens, is kept, unfolds or reads; one that stays in reads", async () => {
  const { agent, project } = await explorer()
  const away = mkdtempSync(join(tmpdir(), "explorer-away-"))

  cleanups.push(() => rmSync(away, { recursive: true, force: true }))
  writeFileSync(join(away, "id_rsa"), "secret\n")
  symlinkSync(away, join(project.dir, "docs/out"))
  symlinkSync(join(project.dir, "src/core"), join(project.dir, "docs/core"))
  await agent.call("/", "explore", { question: "What does docs reach?" })

  expect(await agent.call("/", "open", { path: "docs/out/id_rsa" })).toMatchObject({ outcome: "refused", reason: "docs/out/id_rsa is outside the project" })
  expect(await agent.call("/", "keep", { path: "docs/out/id_rsa", why: "no" })).toMatchObject({ outcome: "refused" })
  expect(agent.sees("/~dir/docs/out")).toBeUndefined()
  expect(await agent.call("/", "stroke", { n: 0, title: "Out", why: "", paths: "docs/out/new" })).toMatchObject({ outcome: "refused" })
  expect(agent.sees("/open/docs/out/id_rsa")).toBeUndefined()

  await agent.call("/", "open", { path: "docs/core/clock.ts" })
  expect(agent.sees("/open/docs/core/clock.ts")).toMatchObject({ path: "docs/core/clock.ts" })
})

test("only the agent points the person's pages: a file, a directory, a name; what the person does in one browser tab moves no other", async () => {
  const { agent, person } = await explorer()

  await person.call("/", "open", { path: "src/core/run.ts" })
  expect(person.sees("/")).toMatchObject({ tabs: [{ path: "src/core/run.ts" }] })
  expect(person.sees("/")).not.toHaveProperty("pointed")

  await agent.call("/", "open", { path: "src/core/clock.ts" })
  expect(person.sees("/")).toMatchObject({ pointed: { at: "/open/src/core/clock.ts", path: "src/core/clock.ts", n: 1 } })

  await agent.call("/", "open", { path: "src/core" })
  expect(person.sees("/")).toMatchObject({ pointed: { path: "src/core", dir: true, n: 2 } })
  expect((person.sees("/") as { pointed: object }).pointed).not.toHaveProperty("at")

  await agent.call("/", "search", { query: "notes" })
  expect(person.sees("/")).toMatchObject({ pointed: { query: "notes", n: 3 } })
  expect(await person.call("/", "search", { query: "page" })).toMatchObject({ outcome: "refused" })

  await person.call("/", "pin", { path: "docs/notes.md" })
  await person.call("/", "close", { path: "src/core/clock.ts" })
  expect(person.sees("/")).toMatchObject({ pointed: { query: "notes", n: 3 } })

  await agent.call("/", "open", { path: "src/core/clock.ts" })
  expect(person.sees("/")).toMatchObject({ pointed: { path: "src/core/clock.ts", n: 4 } })
  expect((person.sees("/") as { pointed: object }).pointed).not.toHaveProperty("query")

  await agent.call("/", "search", { query: "" })
  expect(person.sees("/")).toMatchObject({ pointed: { query: "", n: 5 } })
  expect(person.sees("/")).not.toHaveProperty("found")
})

test("a file whose name holds an escape, as `pct%20x/100%.ts`, reads at its `at` escaped, never as the name it unescapes to", async () => {
  const { agent, project } = await explorer()
  const path = "pct%20x/100%.ts"
  const escaped = (at: string) => at.split("/").map(encodeURIComponent).join("/")

  project.write(path, "export {}\n")
  project.write("pct x/100%.ts", "wrong\n")
  await agent.call("/", "open", { path })

  const seen = agent.sees("/") as { tabs: { at: string }[]; pointed: { at: string } }

  expect(seen.pointed.at).toBe(`/open/${path}`)
  expect(agent.sees(escaped(seen.tabs[0]!.at))).toMatchObject({ path })
  expect(agent.sees(escaped(seen.pointed.at))).toMatchObject({ path })
})
