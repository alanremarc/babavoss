// End-to-end spec of sessions: started, changed, taken back, copied, moved between hosts, and migrated

import { describe, expect, it, setDefaultTimeout } from "bun:test"
import { existsSync } from "node:fs"
import { readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type {
  ExportedSession,
  SessionSummary,
  SessionsResponse,
  SnapshotsResponse,
  StatusResponse,
  ViewResponse,
} from "../../hud/contracts/index.ts"
import { BUILT_SKILLS, isAlive, SPEC_TIMEOUT_MS, until, useHosts } from "./support.ts"
import type { Host } from "./support.ts"

setDefaultTimeout(SPEC_TIMEOUT_MS)

const makeHost = useHosts()

interface Card {
  readonly id: string
  readonly title: string
  readonly x: number
  readonly y: number
}

interface CanvasFacts {
  readonly about: string
  readonly cards: readonly Card[]
  readonly links: readonly { readonly from: string; readonly to: string; readonly label: string }[]
}

const viewOf = (host: Host, ref: string): Promise<ViewResponse> => host.json<ViewResponse>(ref)

const factsOf = async (host: Host, ref: string): Promise<CanvasFacts> =>
  (await viewOf(host, ref)).view.facts as unknown as CanvasFacts

const sessionOf = async (host: Host, name: string): Promise<SessionSummary> => {
  const { sessions } = await host.json<SessionsResponse>("list")
  const session = sessions.find((one) => one.name === name)

  if (!session) {
    throw new Error(`no session ${name}`)
  }

  return session
}

/** A canvas at gen 3: a question, and two cards of one group. */
async function makeCanvas(host: Host, name: string): Promise<void> {
  await host.ok("new", "canvas", "--name", name)
  await host.ok(
    "-e",
    `${name} about text="Why caches"`,
    "-e",
    `${name} add title=Speed`,
    "-e",
    `${name} add title=Cost near=c1`
  )
}

describe("the daemon", () => {
  it("starts with the first command that needs it, and leaves the workdir alone", async () => {
    const host = await makeHost({ distDir: BUILT_SKILLS })

    expect(await host.ok("status")).toContain("not running")
    expect(await host.info()).toBeNull()

    expect(await host.ok("new", "canvas", "--name", "kizi")).toContain("kizi")
    const info = (await host.info())!
    expect(isAlive(info.pid)).toBe(true)
    expect(existsSync(join(host.dataDir, "state", "babavoss.db"))).toBe(true)

    await host.ok("kizi", "add", "title=One")
    expect((await host.info())!.pid).toBe(info.pid)
    expect(await host.json<StatusResponse>("status")).toMatchObject({
      pid: info.pid,
      port: info.port,
      dataDir: host.dataDir,
      distDir: BUILT_SKILLS,
      ephemeral: true,
      totalSessions: 1,
      activeSessions: 1,
    })
    expect(await readdir(host.workdir)).toEqual([])
  })
})

describe("a skill's name in place of a session's", () => {
  it("is refused, with what to do instead", async () => {
    const host = await makeHost({ distDir: BUILT_SKILLS })

    for (const args of [["canvas"], ["canvas", "add", "title=One"]]) {
      const { code, err } = await host.run(...args)

      expect(code).toBe(1)
      expect(err).toContain("babavoss new canvas")
      expect(err).toContain("existing session")
    }
    expect((await host.json<SessionsResponse>("list", "--all")).sessions).toEqual([])
  })
})

describe("a canvas over the CLI", () => {
  it("is read and changed, one gen for each change", async () => {
    const host = await makeHost({ distDir: BUILT_SKILLS })
    await host.ok("new", "canvas", "--name", "kizi")

    const first = await host.ok("kizi")
    expect(first).toStartWith("[gen 0]\n")
    expect(first).toContain("There is no card yet.")

    expect(await host.ok("kizi", "about", "text=Why caches")).toStartWith("[gen 1]\nthe canvas explores: Why caches\n")
    expect(await host.ok("kizi", "add", "title=Speed", "text=Memory is near")).toStartWith(
      "[gen 2]\nadded c1 as a new group\n"
    )
    expect(await host.ok("kizi", "add", "title=Cost", "near=c1")).toStartWith("[gen 3]\nadded c2 right of c1\n")
    expect(await host.ok("kizi", "move", "id=c2", "x=600", "y=400")).toStartWith("[gen 4]\nmoved c2\n")
    expect(await host.ok("kizi", "link", "--data", '{"from":"c1","to":"c2","label":"but"}')).toStartWith(
      "[gen 5]\nc1 → c2 (but)\n"
    )

    const facts = await factsOf(host, "kizi")
    expect(facts.about).toBe("Why caches")
    expect(facts.cards.find((card) => card.id === "c2")).toMatchObject({ title: "Cost", x: 600, y: 400 })
    expect(facts.links).toEqual([{ from: "c1", to: "c2", label: "but" }])
    expect(await host.ok("kizi", "/card/c1")).toContain("Memory is near")
    expect((await sessionOf(host, "kizi")).title).toBe("Why caches")
  })

  it("refuses a bad change with every gap at once, and stays as it was", async () => {
    const host = await makeHost({ distDir: BUILT_SKILLS })
    await makeCanvas(host, "kizi")
    const before = await factsOf(host, "kizi")

    const { code, out, err } = await host.run("kizi", "link", "from=c1", "to=c9", "colour=red")
    expect(code).toBe(2)
    expect(out).toBe("")
    expect(err).toStartWith("[gen 3] refused: ")
    expect(err).toContain("colour= is no param of link")
    expect(err).toContain("to=c9 is no card (c1, c2)")

    const after = await viewOf(host, "kizi")
    expect(after.gen).toBe(3)
    expect(after.view.facts as unknown).toEqual(before)
  })

  it("goes back and starts over, and its gen only grows", async () => {
    const host = await makeHost({ distDir: BUILT_SKILLS })
    await makeCanvas(host, "kizi")
    expect(await host.ok("snapshots", "kizi")).toBe("no snapshots\n")
    const made = await factsOf(host, "kizi")

    expect(await host.json<SessionSummary>("reset", "kizi")).toMatchObject({ gen: 4, canUndo: true })
    expect((await factsOf(host, "kizi")).cards).toEqual([])

    expect((await host.json<SessionSummary>("undo", "kizi")).gen).toBe(5)
    expect(await factsOf(host, "kizi")).toEqual(made)

    // The undo kept what it replaced, so it can be undone, and so can that.
    const { snapshots } = await host.json<SnapshotsResponse>("snapshots", "kizi")
    expect(snapshots.map(({ gen, reason }) => [gen, reason])).toEqual([
      [4, "undo"],
      [3, "reset"],
    ])
    expect((await host.json<SessionSummary>("undo", "kizi", "4")).gen).toBe(6)
    expect((await factsOf(host, "kizi")).cards).toEqual([])
    expect((await host.json<SessionSummary>("undo", "kizi", "3")).gen).toBe(7)
    expect(await factsOf(host, "kizi")).toEqual(made)

    const none = await host.run("undo", "kizi", "99")
    expect(none.code).toBe(1)
    expect(none.err).toContain("no snapshot at gen 99")
  })

  it("is forked as it is and as it was, and renamed", async () => {
    const host = await makeHost({ distDir: BUILT_SKILLS })
    await makeCanvas(host, "kizi")
    await host.ok("reset", "kizi")

    expect(await host.json<SessionSummary>("fork", "kizi", "--name", "empty")).toMatchObject({ name: "empty", gen: 4 })
    expect(await host.json<SessionSummary>("fork", "kizi", "3", "--name", "full")).toMatchObject({
      name: "full",
      gen: 3,
    })
    expect((await factsOf(host, "empty")).cards).toEqual([])
    expect((await factsOf(host, "full")).cards).toHaveLength(2)

    await host.ok("full", "add", "title=Third")
    expect((await factsOf(host, "full")).cards).toHaveLength(3)
    expect((await factsOf(host, "kizi")).cards).toEqual([])

    const { sessionId } = await sessionOf(host, "full")
    expect(await host.json<SessionSummary>("rename", "full", "ideas")).toMatchObject({ name: "ideas", sessionId })
    expect((await viewOf(host, sessionId)).session.name).toBe("ideas")
    expect((await host.run("full")).err).toContain("E_NOT_FOUND")
    expect((await host.run("rename", "ideas", "kizi")).err).toContain("taken")
  })

  it("comes back after it was deleted, under another name when its own is taken", async () => {
    const host = await makeHost({ distDir: BUILT_SKILLS })
    await makeCanvas(host, "kizi")
    const { sessionId } = await sessionOf(host, "kizi")
    const before = await viewOf(host, "kizi")

    await host.ok("rm", "kizi")
    expect((await host.json<SessionsResponse>("list")).sessions).toEqual([])
    await host.ok("restore", "kizi")
    const back = await viewOf(host, "kizi")
    expect([back.gen, back.view.facts]).toEqual([before.gen, before.view.facts])
    expect((await sessionOf(host, "kizi")).sessionId).toBe(sessionId)

    await host.ok("rm", "kizi")
    await host.ok("new", "canvas", "--name", "kizi")
    await host.ok("restore", sessionId)
    const { sessions } = await host.json<SessionsResponse>("list")
    const restored = sessions.find((session) => session.sessionId === sessionId)
    expect(sessions).toHaveLength(2)
    expect(restored?.gen).toBe(before.gen)
    expect(restored?.name).not.toBe("kizi")
  })

  it("moves to another host as JSON", async () => {
    const [here, there] = [await makeHost({ distDir: BUILT_SKILLS }), await makeHost({ distDir: BUILT_SKILLS })]
    await makeCanvas(here, "kizi")
    await here.ok("kizi", "link", "from=c1", "to=c2", "label=so")

    const text = await here.ok("export", "kizi")
    expect(JSON.parse(text) as ExportedSession).toMatchObject({
      skill: "canvas",
      schema: "canvas/1",
      gen: 4,
      name: "kizi",
      title: "Why caches",
    })

    expect(await there.okWith(text, "import")).toContain("kizi")
    expect((await there.info())!.pid).not.toBe((await here.info())!.pid)
    expect(await factsOf(there, "kizi")).toEqual(await factsOf(here, "kizi"))
    expect(await there.ok("kizi", "add", "title=Third")).toStartWith("[gen 5]")
    expect((await viewOf(here, "kizi")).gen).toBe(4)

    // The name is taken by now, so the next copy gets another.
    await writeFile(join(there.workdir, "kizi.json"), text)
    const copy = await there.json<SessionSummary>("import", "kizi.json")
    expect(copy.name).not.toBe("kizi")
    expect(copy.gen).toBe(4)
  })
})

/** A note that a first build keeps as one text, and a second one as lines. */
const NOTE = {
  first: `
    let text = ""
    window.__babavossProgram = {
      schemas: ["note/1"],
      about: { name: "note", description: "Keeps a note" },
      boot(found) { text = found ? found.state.text : "" },
      view: (route) => ({ route, title: "First build", facts: { text }, actions: [{ name: "write", description: "Write the note" }] }),
      act(action, payload) { text = payload.text; return { ok: true } },
      dump: () => ({ text }),
    }`,
  second: `
    let lines = []
    window.__babavossProgram = {
      schemas: ["note/1", "note/2"],
      about: { name: "note", description: "Keeps a note" },
      boot(found) { lines = !found ? [] : found.schema === "note/1" ? [found.state.text] : found.state.lines },
      view: (route) => ({ route, title: "Second build", facts: { lines }, actions: [{ name: "write", description: "Add a line" }] }),
      act(action, payload) { lines = [...lines, payload.text]; return { ok: true } },
      dump: () => ({ lines }),
    }`,
}

describe("a program that changes its schema", () => {
  const stateOf = async (host: Host): Promise<unknown> => (await host.json<ExportedSession>("export", "memo")).state

  /** Puts another build in place, and waits until the session runs it. */
  async function rebuild(host: Host, program: string, title: string): Promise<void> {
    await host.install("note", program)
    await until(`the build called ${title}`, async () => (await viewOf(host, "memo")).view.title === title)
  }

  it("migrates the state, and keeps the old one from the first write on", async () => {
    const host = await makeHost()
    await host.install("note", NOTE.first)
    await host.ok("new", "note", "--name", "memo")
    await host.ok("memo", "write", "text=hello")

    await rebuild(host, NOTE.second, "Second build")
    expect(await viewOf(host, "memo")).toMatchObject({ gen: 1, view: { facts: { lines: ["hello"] } } })
    expect((await host.json<SnapshotsResponse>("snapshots", "memo")).snapshots).toEqual([])

    expect(await host.ok("memo", "write", "text=world")).toStartWith("[gen 2]")
    expect(await sessionOf(host, "memo")).toMatchObject({ schema: "note/2", gen: 2 })
    const { snapshots } = await host.json<SnapshotsResponse>("snapshots", "memo")
    expect(snapshots).toHaveLength(1)
    expect(snapshots[0]).toMatchObject({ gen: 1, reason: "migration", schema: "note/1", state: { text: "hello" } })

    await host.ok("undo", "memo")
    expect(await viewOf(host, "memo")).toMatchObject({ gen: 3, view: { facts: { lines: ["hello"] } } })
  })

  it("leaves a state alone that the build does not know", async () => {
    const host = await makeHost()
    await host.install("note", NOTE.second)
    const foreign = {
      skill: "note",
      schema: "note/99",
      title: "From later",
      gen: 7,
      name: "memo",
      state: { pages: [["a"], ["b"]] },
    }
    await host.okWith(JSON.stringify(foreign), "import")

    for (const args of [["memo"], ["memo", "write", "text=x"]]) {
      const { code, err } = await host.run(...args)

      expect(code).toBe(1)
      expect(err).toContain("E_SCHEMA")
      expect(err).toContain("needs note/99")
    }
    const { sessions } = await host.json<SessionsResponse>("list", "--all")
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({ status: "error", error: "needs note/99", schema: "note/99", gen: 7 })
    expect(await stateOf(host)).toEqual(foreign.state)

    // A build that knows it gets the session going again.
    await host.install(
      "note",
      NOTE.first.replace("note/1", "note/99").replace("found.state.text", "found.state.pages.flat().join()")
    )
    expect(await viewOf(host, "memo")).toMatchObject({
      gen: 7,
      session: { status: "active" },
      view: { facts: { text: "a,b" } },
    })
  })
})
