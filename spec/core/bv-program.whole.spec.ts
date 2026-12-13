// The session board client and root door, exercised with isolated machine and state directories: the program door.
import { afterEach, describe, expect, it } from "bun:test"
import { join } from "node:path"
import { ACTOR_HEADER, CALL_ID_HEADER, DEAF_MS, ENDPOINT_FILE, SERVICE_HEADER, shaped, summed, under } from "../../framework/core/bv/bv.ts"
import { ACTOR_HEADER as actorHeader, CALL_ID_HEADER as callIdHeader, DEAF_MS as deafMs, SERVICE_HEADER as serviceHeader, endpointFile } from "../../framework/core/runtime/service.ts"
import { client, setup, cleanup } from "../support/word.ts"

afterEach(cleanup)

describe("the program door", () => {
  it("names the call's header as the runtime does", () => expect(CALL_ID_HEADER).toBe(callIdHeader))
  it("sums calls up: the same change once, its places together, past ten elided; each refusal with its inputs; latest gen line once", () => {
    const calls = Array.from({ length: 12 }, (_, i) => ({
      path: `/queue/issues/${i + 3}`,
      handle: "note",
      args: { text: "x" },
      changed: `+ note: "x"\ngen: ${i + 2}`,
    }))

    expect(summed([...calls, { path: "/queue/issues/20", handle: "note", args: { text: "a long note, said in more words than forty" }, refused: "refused: issue 20 is done" }], true)).toBe(
      [
        "12 calls done, 1 refused",
        '/queue/issues/{3,4,5,6,7,8,9,10,…} note ×12: + note: "x"',
        'refused: /queue/issues/20 note text="a long note, said in more words than fo…": issue 20 is done',
        "the refusal ended the program: no call after it was made",
        "gen: 13",
      ].join("\n"),
    )
    expect(summed([{ path: "/a", handle: "go", args: {}, changed: "" }, { path: "/b/c", handle: "go", args: {}, changed: "" }])).toBe("2 calls done\n/a /b/c go ×2: nothing changed")
  })
  it("reads a view as data: each action as its handle, its fixed args and its inputs, each input an object that can say more later", () => {
    expect(shaped({ n: 1, rows: [{ done: { kind: "handle", name: "done", args: { n: 1 }, open: { why: "string" }, description: "Mark it done" } }] })).toEqual({
      n: 1,
      rows: [{ done: { handle: "done", args: { n: 1 }, inputs: { why: { type: "string" } } } }],
    })
  })
  it("takes a relative path under the path given before -e", () => {
    expect([under("/queue", "issues/3"), under("/queue", "/notes"), under("/queue/issues", "../lanes"), under("/queue"), under("/", "./a/")]).toEqual([
      "/queue/issues/3",
      "/notes",
      "/queue/lanes",
      "/queue",
      "/a",
    ])
  })
  it("runs a program on standard input, under the path before -e, and answers what it printed, then one summary of its calls", () => {
    const s = setup()

    s.open()

    const program = `
      await read("/")
      for (const text of ["a", "b", "c"]) await call("/", "add", { text })
      const view: { notes: { at: string; remind: { handle: string; args: object; inputs: object } }[] } = await read("notes")
      print(view.notes.length, view.notes[0].remind)
      for (const note of view.notes) await call(note.at, note.remind.handle, { seconds: 60 })
      // One fact of a view by its path, as the command's own read gives it: its value alone.
      const fact = (await read("/notes/notes")) as unknown[]
      print("fact", fact.length)
    `
    const answer = s.run(["/", "-e", "-"], client, program)

    expect(answer.status, answer.err).toBe(0)
    expect(answer.out).toContain('3 {"handle":"remind","args":{"n":1},"inputs":{"seconds":{"type":"number"}}}\nfact 3\n6 calls done\n')
    expect(answer.out).toMatch(/\n\/notes\/\{1,2,3\} remind ×3: .*due/)
    expect(answer.out).not.toContain("refused")
  })
  it("ends the program at a refusal: the calls before it stay done, and the summary says what was not", () => {
    const s = setup()

    s.open()

    const answer = s.run(["--gen", "1", "-e", "-"], client, 'await call("/", "add", { text: "a" })\nawait call("/", "add", { text: "" })\nawait call("/", "add", { text: "b" })')

    expect(answer.status).toBe(1)
    expect(answer.out).toContain('1 call done, 1 refused\n')
    expect(answer.out).toContain('refused: / add text="": A note needs text\nthe refusal ended the program: no call after it was made')
    expect(s.run(["/"]).out).toContain("notes.count: 1")
  })
  it("goes on past a refusal the program catches", () => {
    const s = setup()

    s.open()

    const answer = s.run(["--gen", "1", "-e", "-"], client, 'for (const text of ["a", "", "b"]) await call("/", "add", { text }).catch((e) => print(e.message))')

    expect(answer.status).toBe(0)
    expect(answer.out).toStartWith("refused: / add: A note needs text\n2 calls done, 1 refused\n")
    expect(answer.out).not.toContain("ended the program")
  })
  it("omits undefined args, rejects null args, and updates tracked gen on 409 stale refusal so retry succeeds", async () => {
    const s = setup()

    s.open()

    // Undefined args are omitted rather than stringified to "undefined"; null args throw TypeError.
    const undef = s.run(["-e", 'await call("/", "add", { text: "clean", ignored: undefined })'])

    expect(undef.status, undef.err).toBe(0)
    expect(s.run(["/notes"]).out).toContain("clean")

    const nul = s.run(["-e", 'await call("/", "add", { text: null })'])

    expect(nul.status).toBe(1)
    expect(nul.err).toContain("cannot be null")

    // Person bumps gen behind the program's back; catching the 409 updates tracked gen so the retry succeeds!
    const e = s.endpoint()

    await fetch(`http://127.0.0.1:${e.port}/`, {
      method: "POST",
      headers: { accept: "application/json", [SERVICE_HEADER]: e.token },
      body: JSON.stringify({ handle: "add", args: { text: "from-person" } }),
    })

    const retried = s.run(
      ["--gen", "2", "-e", "-"],
      client,
      `try { await call("/", "add", { text: "stale" }) } catch {}
await call("/", "add", { text: "retried" })`
    )

    expect(retried.status, retried.err).toBe(0)
    expect(retried.out).toContain("1 call done, 1 refused")
    expect(s.run(["/notes"]).out).toContain("retried")
  })
  it("refuses a program that came as more than one word, saying why, and runs one that came as one", () => {
    const s = setup()

    s.open()

    const split = s.run(["-e", 'await call("/", "add", { text: "it', 's" })'])

    expect(split.status).toBe(2)
    expect(split.err).toContain("the program came as 2 words, not one: a quote inside it ended the shell's. Give it on standard input: demo -e - <<'EOF'")
    expect(s.run(["--gen", "1", "-e", 'await call("/", "add", { text: "one" })']).out).toContain('1 call done\n/ add: notes.count: 0 → 1; latest: null → "one"; + action clear')
    expect(s.run(["/", "add", "-e", "-"]).err).toContain("-e follows a path alone: demo / -e - <<'EOF' with the program")
    expect(s.run(["-e", `await call("/", "add", { text: "its })`]).err).toContain("a quote inside it may have ended the shell's")
  })
})
it("opens with the page and the command, and of the command's words only what the skill does not say; no pointer to a fuller guide", () => {
  const out = setup().open().out

  expect(out).toMatch(/^page: http:\/\/127\.0\.0\.1:\d+  a new address\ncommand: demo; demo wait \[SECONDS\] waits for the person, then tells what changed\n/)
  expect(out).not.toContain("help")
})
it("door takes a request", () => {
  const s = setup()

  expect(s.run(["--gen", "1", "/", "add", "text=door"], s.entry).status).toBe(0)
  expect(s.run(["/notes"]).out).toContain("door")
})
it("shares the framework's constants directly", () => {
  expect(SERVICE_HEADER).toBe(serviceHeader)
  expect(ACTOR_HEADER).toBe(actorHeader)
  expect(DEAF_MS).toBe(deafMs)
  expect(endpointFile("state")).toBe(join("state", ENDPOINT_FILE))
})
