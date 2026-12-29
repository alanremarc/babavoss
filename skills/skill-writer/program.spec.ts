// Specs of the skill-writer: the grammar it reads, how files lead to each other, what it checks, and how a change is decided

import { describe, expect, it } from "bun:test"
import { readdir, readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { skillFacts } from "./facts.ts"
import type { SkillFacts } from "./facts.ts"
import { parseDoc } from "./grammar.ts"
import { changedLines, createSkillWriterProgram } from "./program.ts"
import { mapSkill, resolveLink } from "./skill.ts"

const SKILL = `---
name: release
description: >-
  Use when the person says to release.
  Not for a commit.
---

# release

> **Operator:** You ship one tree.
> Look before you act.

Run it from the root.

## When asked to release

- **Attend — The tree:** An edit after green
  makes the checks stale.
- **Mute — A green run:** It is no proof.
- ~~Offer a review~~ → **Run the checks:** A failed check makes no tag.
- **Ready to run it** → [steps.md](references/steps.md)

## When writing the changelog

- **What to do > What we did:** They upgrade.
  - **Reject:** "Refactor the bar"
  - **Prefer:** "\`a\` is now \`b\`"
- **Boundary:** Whether to release.
`

const FILES: Readonly<Record<string, string>> = {
  "skills/release/SKILL.md": SKILL,
  "skills/release/references/steps.md": "# Steps\n\n1. Build\n2. Push\n",
  "skills/release/program.ts": "// code, and no part of what an agent reads",
}

/** A host with files in memory. Folders are what the paths imply. */
function memory(files: Record<string, string>) {
  const calls: string[] = []
  const missing = (path: string) => Promise.reject(new Error(`E_NOT_FOUND: ${path}`))
  const host = {
    fs: {
      read({ label, path, listDir }: FsReadParams): Promise<FsReadResult> {
        calls.push(`read ${label}`)
        if (!listDir) {
          return path in files ? Promise.resolve({ path, content: files[path]! }) : missing(path)
        }
        const entries = [
          ...new Set(
            Object.keys(files).flatMap((file) =>
              file.startsWith(`${path}/`) ? [file.slice(path.length + 1).split("/")[0]!] : []
            )
          ),
        ]

        return entries.length > 0 ? Promise.resolve({ path, entries: entries.sort() }) : missing(path)
      },
      write({ label, path, content, remove }: FsWriteParams): Promise<FsWriteResult> {
        calls.push(`write ${label}`)
        if (remove) {
          delete files[path]
        } else {
          files[path] = content!
        }

        return Promise.resolve({ path })
      },
      watch({ label, path }: FsWatchParams): Promise<FsWatchResult> {
        calls.push(`watch ${label} ${path}`)

        return Promise.resolve({ watchId: path })
      },
    },
    exec: () => Promise.reject(new Error("no exec")),
    net: () => Promise.reject(new Error("no net")),
  } satisfies BabavossHost

  return { host, calls, files }
}

async function writer(files: Readonly<Record<string, string>> = FILES, found: BabavossFound | null = null) {
  const disk = memory({ ...files })
  const program = createSkillWriterProgram(() => disk.host)

  await program.boot(found)
  const view = async (route = "/"): Promise<SessionView> => program.view(route)
  const act = async (action: string, payload?: unknown): Promise<ActResult> =>
    program.act(action, payload, { route: "/" })

  return {
    ...disk,
    program,
    view,
    act,
    facts: async (route = "/"): Promise<SkillFacts> => skillFacts((await view(route)).facts),
    names: async (): Promise<string[]> => (await view()).actions.map((action) => action.name),
    /** The text of a route as an agent reads it, with only the names of the actions that are offered. */
    read: async (route = "/"): Promise<string> => {
      const shown = await view(route)
      const names = shown.actions.map((action) => action.name)

      return (await program.text!(shown))
        .map((part) =>
          [part.text, ...(part.actions ?? []).flatMap((name) => (names.includes(name) ? [`  -> ${name}`] : []))].join(
            "\n"
          )
        )
        .join("\n\n")
    },
    saved: async (): Promise<unknown> => JSON.parse(JSON.stringify(await program.dump())),
  }
}

async function opened(files = FILES) {
  const a = await writer(files)

  expect(await a.act("folder", { path: "skills/release" })).toMatchObject({ ok: true })

  return a
}

const EDIT = {
  file: "SKILL.md",
  old: "It is no proof.",
  new: "Open the page and look.",
  why: "a green run hid a broken page",
}

describe("the grammar", () => {
  it("reads every kind of line, with where it stands", () => {
    const doc = parseDoc(SKILL)

    expect(doc.meta).toEqual({ name: "release", description: "Use when the person says to release. Not for a commit." })
    expect(doc.title).toBe("release")
    expect(doc.blocks).toEqual([
      { kind: "framing", name: "Operator", text: "You ship one tree. Look before you act.", line: 10, end: 11 },
      { kind: "text", text: "Run it from the root.", line: 13, end: 13 },
      { kind: "when", text: "When asked to release", line: 15, end: 15 },
      { kind: "attend", name: "The tree", text: "An edit after green makes the checks stale.", line: 17, end: 18 },
      { kind: "mute", name: "A green run", text: "It is no proof.", line: 19, end: 19 },
      {
        kind: "leap",
        from: "Offer a review",
        to: "Run the checks",
        text: "A failed check makes no tag.",
        line: 20,
        end: 20,
      },
      { kind: "open", when: "Ready to run it", target: "references/steps.md", text: "", line: 21, end: 21 },
      { kind: "when", text: "When writing the changelog", line: 23, end: 23 },
      {
        kind: "taste",
        winner: "What to do",
        loser: "What we did",
        text: "They upgrade.",
        reject: '"Refactor the bar"',
        prefer: '"`a` is now `b`"',
        line: 25,
        end: 27,
      },
      { kind: "boundary", text: "Whether to release.", line: 28, end: 28 },
    ])
  })

  it("leaves what is in a fence alone, and closes it only with its own mark", () => {
    const doc = parseDoc(
      "# x\n\n````md\n```\n## No heading\n- **Mute — No cue:** [no](link.md)\n````\n\n## A heading\n"
    )

    expect(doc.blocks.map((block) => block.kind)).toEqual(["text", "when"])
    expect(doc.links).toEqual([])
  })

  it("loses no line: what has no form is plain text", () => {
    const source = "- a plain bullet\n  going on\n1. a step\n\n| a | b |\n|---|---|\n\n### deeper\n"

    expect(parseDoc(source).blocks).toEqual([{ kind: "text", text: source.trimEnd(), line: 1, end: 8 }])
  })

  it("resolves links from the file they are in", () => {
    expect(resolveLink("SKILL.md", "./references/a.md")).toBe("references/a.md")
    expect(resolveLink("references/a.md", "../scripts/b.sh")).toBe("scripts/b.sh")
    expect(resolveLink("references/a.md", "../../other/SKILL.md")).toBeNull()
  })
})

describe("which file leads to which", () => {
  const map = (files: Record<string, string>) => mapSkill("release", Object.keys(files), new Map(Object.entries(files)))
  const reached = (files: Record<string, string>) =>
    Object.fromEntries(map(files).files.map((file) => [file.path, [file.shape, file.from.map((lead) => lead.when)]]))

  it("follows structured files on, and freeform ones not", () => {
    expect(
      reached({
        "SKILL.md": SKILL.replace("steps.md](references/steps.md)", "back.md](references/back.md)"),
        "references/back.md":
          "# Back\n\n> **Responder:** You bring it back.\n\n- **It is down** → [steps.md](steps.md)\n",
        "references/steps.md": "See [more](more.md), and run `scripts/go.sh`",
        "references/more.md": "More",
        "scripts/go.sh": "",
      })
    ).toEqual({
      "SKILL.md": ["structured", []],
      "references/back.md": ["structured", ["Ready to run it"]],
      "references/steps.md": ["freeform", ["It is down"]],
      "references/more.md": ["freeform", []],
      "scripts/go.sh": ["freeform", []],
    })
  })

  it("takes a path in backticks as a lead without a when", () => {
    expect(
      reached({ "SKILL.md": `${SKILL}\nRun \`scripts/go.sh\`.\n`, "references/steps.md": "", "scripts/go.sh": "" })[
        "scripts/go.sh"
      ]
    ).toEqual(["freeform", [""]])
  })

  it("follows a link to a folder to every file in it", () => {
    const files = {
      "SKILL.md": SKILL.replace("steps.md](references/steps.md)", "examples](references/)"),
      "references/a.md": "",
      "references/deep/b.md": "",
    }
    expect(reached(files)["references/a.md"]).toEqual(["freeform", ["Ready to run it"]])
    expect(reached(files)["references/deep/b.md"]).toEqual(["freeform", ["Ready to run it"]])
    expect(map(files).checks).toEqual([])
  })

  it("says what is lost, gone, or outside", () => {
    const { checks } = map({ "SKILL.md": `${SKILL}\nSee [a](../a.md)\n`, "references/old.md": "" })

    expect(checks).toEqual([
      { file: "SKILL.md", line: 21, text: "references/steps.md is not there" },
      { file: "SKILL.md", line: 30, text: "../a.md leaves the skill's folder, so an installed copy does not have it" },
      { file: "references/old.md", text: "no structured line leads to it: say when to open it, or delete it" },
    ])
  })
})

describe("the checks of a structured file", () => {
  const checksOf = (body: string, meta = "---\nname: x\ndescription: Use when x.\n---\n") =>
    mapSkill("x", ["SKILL.md"], new Map([["SKILL.md", meta + body]])).checks.map((check) => check.text)

  it("finds nothing in a file that keeps the form", () => {
    expect(checksOf("> **Role:** You.\n\n## When it runs\n\n- **Mute — a:** b\n")).toEqual([])
  })

  it.each([
    ["no stance", "## When it runs\n", "does not begin with a stance"],
    ["a second stance", "> **A:** a\n\n> **B:** b\n", "second stance"],
    ["only goals", "> **A:** a\n\n- **Attend — a:** b\n", "no line stops a habit"],
    ["a bucket", "> **A:** a\n\n## Rules & notes\n", "names a kind of line"],
    ["taste without cases", "> **A:** a\n\n- **B > C:** d\n- **Mute — a:** b\n", "needs a Reject and a Prefer"],
    ["praise", "> **A:** You write robust code.\n", '"robust" says nothing'],
    [
      "six Attend lines",
      `> **A:** a\n\n- **Mute — a:** b\n${"- **Attend — a:** b\n".repeat(6)}`,
      "6 Attend lines: keep 5",
    ],
    ["eleven lines at once", `> **A:** a\n\n${"- **Mute — a:** b\n".repeat(11)}`, "11 lines ask for attention"],
    ["much plain text", `> **A:** a\n\n${"plain\n".repeat(21)}`, "21 lines are plain text"],
    ["a long file", `> **A:** a\n${"\n".repeat(90)}## When\n`, "every use of the skill reads them all"],
  ])("finds %s", (_, body, said) => {
    const checks = checksOf(body)

    expect(checks).toHaveLength(1)
    expect(checks[0]).toContain(said)
  })

  it("holds the name against the folder, and asks for a description", () => {
    expect(checksOf("> **A:** a\n", "---\nname: y\n---\n")).toEqual([
      'its name is "y", and its folder is x',
      "it has no description, so no agent knows when to load it",
    ])
    expect(checksOf("> **A:** a\n", "")).toEqual([
      "it has no name and description at the top, so no agent can find the skill",
    ])
  })
})

describe("the skills of this repository", () => {
  const REPO = resolve(import.meta.dir, "../..")
  const PARTS = ["references", "scripts", "assets", "babas", "tools"]

  it.each([
    "skills/babavoss",
    "skills/skill-writer",
    "skills/voss",
    "skills/voss-install",
    "skills/babavoss-sessions",
    "examples/canvas",
    "examples/repository",
    "examples/diagnostics",
  ])("%s passes the checks", async (folder) => {
    const all = await readdir(join(REPO, folder), { recursive: true, withFileTypes: true })
    const paths = all
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(join(REPO, folder).length + 1))
      .filter((path) => !/^babas\/[^/]+\/assets\/build\//.test(path))
      .filter((path) => path === "SKILL.md" || PARTS.some((part) => path.startsWith(`${part}/`)))
    const texts = new Map(
      await Promise.all(paths.map(async (path) => [path, await readFile(join(REPO, folder, path), "utf8")] as const))
    )

    expect(paths).toContain("SKILL.md")
    expect(mapSkill(folder.split("/")[1]!, paths, texts).checks).toEqual([])
  })
})

describe("a session without a skill", () => {
  it("asks for the folder, and takes only one where skills are kept", async () => {
    const a = await writer({})

    expect(await a.names()).toEqual(["folder", "case", "note"])
    expect(await a.act("folder", { path: "docs/release" })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("skills/<name>"),
    })
    expect(await a.act("folder", { path: "skills/../x" })).toMatchObject({ ok: false })
    expect(await a.act("folder", {})).toMatchObject({ ok: false, reason: expect.stringContaining("path= is missing") })
    expect(await a.act("folder", { path: "./.claude/skills/release/" })).toMatchObject({ ok: true })
    expect(await a.facts()).toMatchObject({ folder: ".claude/skills/release", name: "release", files: [], checks: [] })
    expect((await a.facts()).trouble).toBeUndefined()
    expect(await a.read()).toContain("has no files yet")
  })

  it("lets the folder be said again only until there is a skill in it", async () => {
    const a = await writer()

    await a.act("folder", { path: "skills/relaese" })
    expect(await a.names()).toContain("folder")
    await a.act("folder", { path: "skills/release" })
    expect(await a.names()).not.toContain("folder")
  })
})

describe("a skill's view", () => {
  it("tells an agent how the files hang together, and what waits", async () => {
    const a = await opened()

    await a.act("case", { ask: "make the next release", fires: true })
    await a.act("case", { ask: "commit it", fires: "false" })
    await a.act("note", { text: "expected a working page, got a broken one" })
    expect(await a.act("propose", { ...EDIT, note: "n3" })).toEqual({ ok: true, summary: "p4 waits for the person" })
    expect(await a.read()).toMatchInlineSnapshot(`
      "skills/release, 1 proposal waiting for the person
      Its description: Use when the person says to release. Not for a commit.

      You and the person keep one skill good here. Its text is in its files, which you read and write with your own tools.
      - In a skill nobody uses yet, write the files yourself. In one that is in use, propose each change and let the person decide.
      - When the skill failed or confused somebody, or a question is the person's to answer, keep a note first. A proposal that answers it names it with note=, and settles it. Drop a note yourself once the files answer it.

      SKILL.md  structured, 28 lines, always read

      references/steps.md  freeform, 4 lines, opened from SKILL.md:21 "Ready to run it"

      The checks find nothing to fix. They read the form of the lines and not whether they are right.

      Requests to hold the description against:
      - c1 "make the next release" starts it
      - c2 "commit it" does not start it
        -> case

      Notes on what went wrong or is open:
      - n3 expected a working page, got a broken one (answered by p4)
        -> note
        -> drop

      Proposals the person has not decided on:
        -> propose

      p4 SKILL.md:19: a green run hid a broken page (for n3)
         - - **Mute — A green run:** It is no proof.
         + - **Mute — A green run:** Open the page and look.

      Once the person has said so:
        -> accept
        -> decline"
    `)
  })

  it("shows a structured file as its blocks, and a freeform one as its text", async () => {
    const a = await opened()

    expect((await a.facts("/file/SKILL.md")).open).toMatchObject({ shape: "structured", blocks: { length: 10 } })
    expect((await a.facts("/file/references/steps.md")).open).toEqual({
      path: "references/steps.md",
      shape: "freeform",
      text: FILES["skills/release/references/steps.md"]!,
    })
    expect((await a.facts("/file/no.md")).open).toMatchObject({ missing: "there is no no.md" })
    expect(await a.read("/file/SKILL.md")).toMatchInlineSnapshot(`
      "SKILL.md  structured, 28 lines, always read
      Read it at skills/release/SKILL.md

       10   Stance: Operator
       13   Text: 1 plain line
       15 When asked to release
       17   Attend: The tree
       19   Mute: A green run
       20   Leap: not "Offer a review", but "Run the checks"
       21   Open: Ready to run it → references/steps.md
       23 When writing the changelog
       25   Taste: What to do > What we did
       28   Boundary: Whether to release.

      The checks find nothing to fix. They read the form of the lines and not whether they are right.

      No proposal waits.
        -> propose"
    `)
    expect(await a.read("/file/no.md")).toContain("there is no no.md")
  })

  it("reads the files anew every time, and leaves the skill's code out", async () => {
    const a = await opened()

    expect((await a.facts()).files.map((file) => file.path)).toEqual(["SKILL.md", "references/steps.md"])
    a.files["skills/release/babas/runs/assets/build/app.js"] = "generated"
    a.files["skills/release/scripts/deep/go.sh"] = "true"
    expect((await a.facts()).files.map((file) => file.path)).toEqual([
      "SKILL.md",
      "references/steps.md",
      "scripts/deep/go.sh",
    ])
  })

  it("says why when the folder cannot be read", async () => {
    const a = await opened()

    a.host.fs.read = () => Promise.reject(new Error("E_OFF: host calls are off"))
    expect((await a.facts()).trouble).toContain("E_OFF")
    expect(await a.names()).not.toContain("propose")
  })

  it("makes only the calls it declares, and watches each folder once", async () => {
    const a = await opened()

    await a.act("propose", EDIT)
    await a.act("accept", { id: "p1" })
    const declared = (a.program.about.calls ?? []).map((one) => `${one.call.split(".").pop()} ${one.label}`)

    for (const call of a.calls) {
      expect(declared.some((one) => call.startsWith(one))).toBe(true)
    }
    const watches = a.calls.filter((call) => call.startsWith("watch"))

    expect(watches).toHaveLength(new Set(watches).size)
    expect(watches.map((call) => call.split(" ").pop())).toEqual(
      expect.arrayContaining(["skills/release", "skills/release/references"])
    )
  })
})

describe("a proposal", () => {
  it("is written to the file once accepted, and settles its note", async () => {
    const a = await opened()

    await a.act("note", { text: "the page was broken" })
    await a.act("propose", { ...EDIT, note: "n1" })
    expect((await a.facts()).proposals).toEqual([
      {
        id: "p2",
        file: "SKILL.md",
        why: EDIT.why,
        note: "n1",
        does: "edit",
        fits: true,
        line: 19,
        removed: "- **Mute — A green run:** It is no proof.",
        added: "- **Mute — A green run:** Open the page and look.",
      },
    ])
    expect(await a.act("drop", { id: "n1" })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("a proposal answers n1"),
    })
    expect(a.files["skills/release/SKILL.md"]).toBe(SKILL)
    expect(await a.act("accept", { id: "p2" })).toEqual({ ok: true, summary: "p2 is in SKILL.md" })
    expect(a.files["skills/release/SKILL.md"]).toBe(SKILL.replace(EDIT.old, EDIT.new))
    expect(await a.facts()).toMatchObject({ proposals: [], notes: [], declined: [] })
  })

  it("puts the new text in as it is, also when it looks like a pattern", async () => {
    const a = await opened()

    await a.act("propose", { ...EDIT, new: "$& $1 $$" })
    await a.act("accept", { id: "p1" })
    expect(a.files["skills/release/SKILL.md"]).toContain("$& $1 $$")
  })

  it("can make a file and delete one", async () => {
    const a = await opened()

    await a.act("propose", { file: "references/back.md", new: "# Back", why: "a way back" })
    await a.act("propose", { file: "references/steps.md", delete: true, why: "old" })
    expect((await a.facts()).proposals).toMatchObject([
      { does: "create", fits: true, added: "# Back" },
      { does: "delete", fits: true },
    ])
    await a.act("accept", { id: "p1" })
    await a.act("accept", { id: "p2" })
    expect((await a.facts()).files.map((file) => file.path)).toEqual(["SKILL.md", "references/back.md"])
    expect(a.files["skills/release/references/back.md"]).toBe("# Back\n")
  })

  it("is not written over a file that has changed since", async () => {
    const a = await opened()

    await a.act("propose", EDIT)
    a.files["skills/release/SKILL.md"] = SKILL.replace(EDIT.old, "Something else.")
    expect((await a.facts()).proposals).toMatchObject([{ fits: false }])
    expect(await a.names()).not.toContain("accept")
    expect(await a.read()).toContain("no longer fits")
    await a.act("propose", { ...EDIT, old: "Something else." })
    expect(await a.act("accept", { id: "p1" })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("propose it again"),
    })
    expect(a.files["skills/release/SKILL.md"]).toContain("Something else.")
  })

  it("stays open when the file cannot be written", async () => {
    const a = await opened()

    await a.act("propose", EDIT)
    a.host.fs.write = () => Promise.reject(new Error("read-only"))
    expect(await a.act("accept", { id: "p1" })).toEqual({
      ok: false,
      status: 422,
      reason: "accept: SKILL.md could not be written: read-only",
    })
    expect((await a.facts()).proposals).toHaveLength(1)
  })

  it("is remembered once declined", async () => {
    const a = await opened()

    await a.act("propose", EDIT)
    expect(await a.act("decline", { id: "p1", because: "too strict" })).toMatchObject({ ok: true })
    expect(a.files["skills/release/SKILL.md"]).toBe(SKILL)
    expect(await a.read()).toContain("- p1 SKILL.md: a green run hid a broken page (too strict)")
  })

  it.each([
    [{}, ["file= is missing", "why= is missing", "new= is missing"]],
    [{ ...EDIT, old: "nowhere", by: "me" }, ["by= is unknown", "does not hold the text"]],
    [{ ...EDIT, old: "**" }, ["times: take in more"]],
    [{ ...EDIT, new: EDIT.old }, ["are the same"]],
    [{ ...EDIT, old: undefined }, ["is there already"]],
    [{ ...EDIT, file: "references/no.md" }, ["there is no references/no.md"]],
    [{ ...EDIT, file: "../../etc/passwd" }, ["must be SKILL.md, or a path in"]],
    [{ ...EDIT, file: "references/../../x.md" }, ["must be SKILL.md, or a path in"]],
    [{ ...EDIT, file: "babas/runs/assets/build/app.js" }, ["generated bundle"]],
    [{ ...EDIT, file: "program.ts" }, ["must be SKILL.md, or a path in"]],
    [{ ...EDIT, delete: true }, ["takes no old="]],
    [{ ...EDIT, note: "n9" }, ["there is no note n9"]],
  ])("is refused with every gap named: %j", async (payload, gaps) => {
    const a = await opened()
    const before = await a.saved()
    const result = await a.act("propose", payload)

    expect(result.ok).toBe(false)
    for (const gap of gaps) {
      expect(result.ok ? "" : result.reason).toContain(gap)
    }
    expect(await a.saved()).toEqual(before)
  })
})

describe("the lines a change touches", () => {
  it.each([
    ["a\nb\nc\n", "a\nB\nc\n", { line: 2, removed: "b", added: "B" }],
    ["a\nc\n", "a\nb\nc\n", { line: 2, removed: "", added: "b" }],
    ["a\nb\nc\n", "a\nc\n", { line: 2, removed: "b", added: "" }],
    ["a\na\n", "a\na\na\n", { line: 3, removed: "", added: "a" }],
  ])("%j to %j", (before, after, change) => expect(changedLines(before, after)).toEqual(change))
})

describe("saved state", () => {
  it("comes back whole, and no id is used twice", async () => {
    const a = await opened()

    await a.act("case", { ask: "ship it", fires: true })
    await a.act("note", { text: "x" })
    await a.act("propose", { ...EDIT, note: "n2" })
    await a.act("propose", { file: "references/steps.md", delete: true, why: "old" })
    await a.act("decline", { id: "p4" })
    const b = await writer(FILES, { schema: "skill-writer/1", hash: "0".repeat(40), state: await a.saved() })

    expect(await b.view()).toEqual(await a.view())
    await b.act("drop", { id: "p3" })
    expect(await b.act("note", { text: "y" })).toEqual({ ok: true, summary: "kept n5" })
  })

  it.each([
    [{}, "cases is not a list"],
    [{ folder: "../x", cases: [], notes: [], proposals: [], declined: [], next: 1 }, "folder is not"],
    [{ folder: "", cases: [{ id: "c1" }], notes: [], proposals: [], declined: [], next: 2 }, "cases[0] is not whole"],
    [
      { folder: "", cases: [], notes: [{ id: "n3", text: "x" }], proposals: [], declined: [], next: 2 },
      "next is not above n3",
    ],
  ])("is refused when it is not whole: %j", async (state, reason) => {
    expect(writer({}, { schema: "skill-writer/1", hash: "", state })).rejects.toThrow(reason)
  })

  it("refuses an action that is not offered", async () => {
    expect(await (await writer()).act("accept", { id: "p1" })).toEqual({
      ok: false,
      status: 422,
      reason: '"accept" cannot be done now. What can: folder, case, note',
    })
  })
})
