// Specs of the author blueprint: what a round shows and accepts, read and acted on as an agent and a person would

import { describe, expect, test } from "bun:test"
import { formatViewRead, MockHostError, story, type MockHostHandlers } from "babavoss/core"
import { createAuthor } from "./blueprint.ts"
import { compare, parseSections, replaceBody } from "./design.ts"

const BASE = `# babavoss

A baba is a program with its state.

## 1. What a Baba Is

One folder.

## 2. Words

- baba
- host
`

const NOW = `# babavoss

A baba is a program with its state.

## 1. What a Baba Is

One folder.

## 2. What a Voss Is

It runs babas.

## 3. Words

- baba
- voss
`

/** A home with a design file and a git that knows one base. */
function home(start: string | null = NOW) {
  const files = { design: start }
  const shell = { running: false }
  const handlers: MockHostHandlers = {
    fsRead: (params) => {
      if (files.design === null) {
        throw new MockHostError({ code: "E_NOT_FOUND", message: `${params.path} does not exist` })
      }

      return { path: params.path, content: files.design }
    },
    fsWrite: (params) => {
      files.design = params.content ?? null

      return { path: params.path, bytesWritten: params.content?.length ?? 0 }
    },
    exec: ({ command, args = [] }) => {
      const out = (stdout: string) => ({ exitCode: 0, stdout, stderr: "" })

      if (command === "bun") {
        shell.running = args[1] === "start" || (args[1] === "status" && shell.running)

        return out(JSON.stringify(shell.running ? { running: true, url: "http://localhost:4100/", builtAt: "2026-12-23T14:00:00.000Z" } : { running: false }))
      }
      const no = { exitCode: 1, stdout: "", stderr: "fatal: not found" }

      if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return out("design-round\n")
      if (args[0] === "rev-parse") return args[3] === "main^{commit}" ? out("abc1234def\n") : no
      if (args[0] === "merge-base") return args[2] === "main" ? out("abc1234def\n") : no
      if (args[0] === "show") return out(BASE)

      return no
    },
  }

  return { files, handlers }
}

const DECLARED = { read: ["$BABA_HOME/docs"], write: ["$BABA_HOME/docs/DESIGN.md"], watch: ["$BABA_HOME/docs"] }

async function round(at = home()) {
  const a = await story({ skill: "author", declaredPaths: DECLARED, host: at.handlers, create: (host) => createAuthor(host) })

  return { ...at, a }
}

describe("the design as sections", () => {
  test("joined again, the sections give the document back", () => {
    expect(parseSections(NOW).map((s) => s.raw).join("")).toBe(NOW)
    expect(parseSections(NOW).map((s) => s.key)).toEqual(["top", "what-a-baba-is", "what-a-voss-is", "words"])
  })

  test("a heading inside a code block starts no section", () => {
    const text = "## One\n\n```md\n## Not one\n```\n\n## Two\n\nx\n"

    expect(parseSections(text).map((s) => s.key)).toEqual(["one", "two"])
  })

  test("a renumbered section keeps its key, and a changed one keeps what it was", () => {
    const diff = compare(parseSections(NOW), parseSections(BASE))

    expect(Object.fromEntries(diff.standing)).toEqual({ top: "same", "what-a-baba-is": "same", "what-a-voss-is": "new", words: "changed" })
    expect(diff.was.get("words")).toBe("- baba\n- host")
    expect(diff.removed).toEqual([])
  })

  test("replacing a body leaves every other section as it was", () => {
    const next = replaceBody(NOW, "what-a-voss-is", "It keeps babas alive.")

    expect(next).toBe(NOW.replace("It runs babas.", "It keeps babas alive."))
    expect(replaceBody(NOW, "nothing", "x")).toBeNull()
  })
})

describe("a round", () => {
  test("a new round says what it stands on and offers only what can succeed", async () => {
    const { a } = await round()
    const { view, read } = await a.agent.view("/")

    expect(view.title).toBe("A round without a goal")
    expect(view.facts).toMatchObject({
      goal: "none yet",
      branch: "design-round",
      base: "main at abc1234",
      design: "4 sections: 1 changed, 1 new, 0 removed",
      changed: ["words"],
      new: ["what-a-voss-is"],
      proposals: "none",
      shell: "does not run",
    })
    expect(view.actions.map((x) => x.name)).toEqual(["goal", "base", "propose", "edit", "build"])
    expect(formatViewRead("author", read)).toMatchInlineSnapshot(`
      "author / (gen 0) — A round without a goal
      facts:
        base: "main at abc1234"
        branch: "design-round"
        changed: ["words"]
        design: "4 sections: 1 changed, 1 new, 0 removed"
        goal: "none yet"
        new: ["what-a-voss-is"]
        proposals: "none"
        shell: "does not run"
      actions:
        - goal(text:string) — Say what this round is after, in one line
        - base(ref:string) — Compare the round with another branch, tag, or commit
        - propose(text:string, section?:string) — Add a proposal: one change to the design, stated so it can be settled or dropped
        - edit(rev:string, section:string, text:string) — Replace the text under one heading of docs/DESIGN.md
        - build — Build this home's shell and run it on a spare port, beside the live one
      links: /design"
    `)
  })

  test("a proposal is settled or dropped with its reason, and opened again", async () => {
    const { a } = await round()

    expect(await a.agent.act("goal", { text: "Name the host" }, { gen: 0 })).toMatchObject({ ok: true, gen: 1 })
    expect(await a.agent.act("propose", { text: "Call the host a voss", section: "words" }, { gen: 1 })).toMatchObject({ ok: true, summary: "proposal 1 added" })
    expect(await a.person.act("propose", { text: "Give the voss a face" })).toMatchObject({ ok: true, gen: 3 })
    expect(await a.person.act("drop", { id: 2 })).toMatchObject({ ok: false, status: 422, reason: "drop needs why= (the reason, so the round keeps it)" })
    expect(await a.person.act("drop", { id: "2", why: "the avatar already is one" })).toMatchObject({ ok: true })
    expect(await a.agent.act("settle", { id: 1 }, { gen: 4 })).toMatchObject({ ok: true, summary: "proposal 1 is settled" })

    const { view } = await a.agent.view("/")

    expect(view.title).toBe("Name the host")
    expect(view.facts).toMatchObject({
      proposals: "0 open, 1 settled, 1 dropped",
      "proposal 1": { status: "settled", text: "Call the host a voss", section: "words" },
      "proposal 2": { status: "dropped", text: "Give the voss a face", why: "the avatar already is one" },
    })
    expect(view.actions.map((x) => x.name)).toEqual(["goal", "base", "propose", "reopen", "reword", "remove", "edit", "build"])
    expect(await a.agent.act("settle", { id: 1 }, { gen: 5 })).toMatchObject({ status: 422, reason: "settle needs id= (one of: none)" })
    expect(await a.agent.act("reopen", { id: 2 }, { gen: 5 })).toMatchObject({ ok: true, summary: "proposal 2 is open" })
    expect((await a.roundTrip("/")).identical).toBe(true)
  })

  test("refusals name every gap and change nothing", async () => {
    const { a } = await round()

    expect(await a.agent.act("goal", {}, { gen: 0 })).toMatchObject({ status: 422, gen: 0 })
    expect(await a.agent.act("propose", { text: "x", section: "nowhere" }, { gen: 0 })).toMatchObject({
      status: 422,
      reason: "section= must be one of: top, what-a-baba-is, what-a-voss-is, words",
    })
    expect(await a.agent.act("base", { ref: "nowhere" }, { gen: 0 })).toMatchObject({ status: 422, reason: "nowhere is no branch, tag or commit here" })
    expect(await a.agent.act("fly", {}, { gen: 0 })).toMatchObject({ status: 422 })
    expect(a.gen).toBe(0)
  })

  test("an old gen never runs", async () => {
    const { a } = await round()

    await a.agent.view("/")
    await a.person.act("goal", { text: "Name the host" })
    expect(await a.agent.act("propose", { text: "x" }, { gen: 0 })).toMatchObject({ status: 409, currentGen: 1 })
  })
})

describe("the shell of the home", () => {
  test("build runs it and stop ends it, and neither changes the round", async () => {
    const { a } = await round()

    expect(await a.agent.act("build", {}, { gen: 0 })).toMatchObject({ ok: true, gen: 0, quiet: true, summary: "the shell runs at http://localhost:4100/" })
    const { view } = await a.agent.view("/")

    expect(view.facts.shell).toBe("runs at http://localhost:4100/, built 2026-12-23T14:00:00.000Z")
    expect(view.actions.map((x) => x.name)).toContain("stop")
    expect(a.calls.filter((c) => c.method === "host.exec" && (c.params as { command: string }).command === "bun").at(-1)).toMatchObject({
      params: { command: "bun", args: ["scripts/preview.ts", "start"], label: "Build and run the shell", kind: "run" },
    })
    expect(await a.person.act("stop")).toMatchObject({ ok: true, quiet: true, summary: "the shell is stopped" })
    expect((await a.agent.view("/")).view.facts.shell).toBe("does not run")
    expect(a.saved).toBeUndefined()
  })
})

describe("the design of the home", () => {
  test("a section shows its text, what it was, and the proposals about it", async () => {
    const { a } = await round()

    await a.agent.act("propose", { text: "Call the host a voss", section: "words" })
    expect((await a.agent.view("/design")).view.facts.sections).toEqual([
      "top · same · babavoss",
      "what-a-baba-is · same · 1. What a Baba Is",
      "what-a-voss-is · new · 2. What a Voss Is",
      "words · changed · 3. Words",
    ])
    expect((await a.agent.view("/design/words")).view.facts).toMatchObject({
      heading: "3. Words",
      standing: "changed",
      text: "- baba\n- voss",
      was: "- baba\n- host",
      proposals: [1],
    })
  })

  test("edit writes the file, and only from the text the caller read", async () => {
    const { a, files } = await round()
    const { rev } = (await a.agent.view("/design/what-a-voss-is")).view.facts as { rev: string }

    expect(await a.agent.act("edit", { section: "what-a-voss-is", text: "It keeps babas alive.", rev }, { gen: 0 })).toMatchObject({ ok: true, gen: 1 })
    expect(files.design).toBe(NOW.replace("It runs babas.", "It keeps babas alive."))
    expect(a.calls.filter((c) => c.method === "host.fs.write")).toMatchObject([
      { allowed: true, params: { path: "docs/DESIGN.md", label: "Write the design", kind: "change" } },
    ])
    expect(await a.agent.act("edit", { section: "what-a-voss-is", text: "Again.", rev }, { gen: 1 })).toMatchObject({ status: 422 })
    expect(await a.agent.act("edit", { text: "" }, { gen: 1 })).toMatchObject({
      status: 422,
      reason: "edit needs section= (one of: top, what-a-baba-is, what-a-voss-is, words) and text= (the new Markdown under the heading) and rev= (the rev you read at /design/<section>)",
    })
  })

  test("the round holds no copy of the design", async () => {
    const { a } = await round()

    await a.agent.act("goal", { text: "Name the host" })
    expect(a.saved).toEqual({ goal: "Name the host", base: "main", proposals: [], nextId: 1 })
  })

  test("without a design file the round still stands, and offers no edit", async () => {
    const { a } = await round(home(null))
    const { view } = await a.agent.view("/")

    expect(view.facts.design).toBe("docs/DESIGN.md is missing")
    expect(view.actions.map((x) => x.name)).toEqual(["goal", "base", "propose", "build"])
  })

  test("the page of the screen carries every section and proposal at once", async () => {
    const { a } = await round()

    await a.agent.act("propose", { text: "Call the host a voss" })
    const facts = (await a.agent.view("/page")).view.facts as unknown as { sections: { key: string; was?: string }[]; list: unknown[] }

    expect(facts.sections.map((s) => s.key)).toEqual(["top", "what-a-baba-is", "what-a-voss-is", "words"])
    expect(facts.sections.filter((s) => s.was !== undefined).map((s) => s.key)).toEqual(["words"])
    expect(facts.list).toEqual([{ id: 1, status: "open", text: "Call the host a voss" }])
  })
})
