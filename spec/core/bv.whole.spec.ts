// The standalone client and root door, exercised with isolated machine, bin and state directories: the word's runs, sessions and answers.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { SERVICE_HEADER } from "../../framework/core/bv/bv.ts"
import { client, setup, cleanup } from "../support/word.ts"

afterEach(cleanup)

for (const variable of ["CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID", "ANTIGRAVITY_CONVERSATION_ID"] as const)
  it(`uses ${variable}`, () => {
    const s = setup()

    s.env.CLAUDE_CODE_SESSION_ID = ""
    s.env.CODEX_THREAD_ID = ""
    s.env.ANTIGRAVITY_CONVERSATION_ID = ""
    s.env[variable] = "S"
    expect(s.run().status).toBe(0)
  })
it("rejects conflicting session variables", () => {
  const s = setup()

  s.env.CODEX_THREAD_ID = "C"
  expect(s.run()).toMatchObject({ status: 2 })
  expect(s.run().err).toContain("CLAUDE_CODE_SESSION_ID and CODEX_THREAD_ID")
  s.env.CODEX_THREAD_ID = ""
  s.env.ANTIGRAVITY_CONVERSATION_ID = "A"
  expect(s.run()).toMatchObject({ status: 2 })
  expect(s.run().err).toContain("CLAUDE_CODE_SESSION_ID and ANTIGRAVITY_CONVERSATION_ID")
})
it("rejects neither session variable", () => {
  const s = setup()

  s.env.CLAUDE_CODE_SESSION_ID = ""
  expect(s.run().status).toBe(2)
  expect(s.run().err).toContain("agent's shell")
})
it("accepts --session over both variables", () => {
  const s = setup()

  s.env.CODEX_THREAD_ID = "C"
  expect(s.run(["--session", "S"]).status).toBe(0)
})
it("says nothing is open", () => expect(setup().run().out).toContain("nothing is open in this session"))
it("opens one root with client usage", () => {
  const s = setup()

  expect(s.open().status).toBe(0)

  const answer = s.run()

  expect(answer.status, answer.err).toBe(0)
  expect(answer.out).toContain("demo: demo")
  expect(s.run(["demo", "/"]).out).toContain("notes.count: 0")
})
it("lists two roots and requires a name", () => {
  const s = setup()

  s.open()

  const file = join(s.root, "sessions/S/open.json")
  const roots = JSON.parse(readFileSync(file, "utf8"))

  writeFileSync(file, JSON.stringify({ ...roots, other: roots.demo }))
  expect(s.run().out).toBe("demo: demo\nother: demo\n")
  expect(s.run(["/"]).status).toBe(2)
  expect(s.run(["demo", "/"]).status).toBe(0)
})
it("reads a path", () => {
  const s = setup()

  s.open()
  expect(s.run(["/notes"]).status).toBe(0)
})
it("calls with name=value", () => {
  const s = setup()

  s.open()
  expect(s.run(["--gen", "1", "/", "add", "text=Pharmacy"]).status).toBe(0)
  expect(s.run(["/notes"]).out).toContain("Pharmacy")
})
it("reads stdin containing an apostrophe", () => {
  const s = setup()

  s.open()
  expect(s.run(["--gen", "1", "/", "add", "text=@-"], client, "person's note").status).toBe(0)
  expect(s.run(["/notes"]).out).toContain("person's note")
})
it("reads a value @PATH from its file, refuses one with no file, and keeps other text that begins with @", () => {
  const s = setup()
  const note = join(s.root, "note.md")

  writeFileSync(note, "# From a file\n")
  s.open()
  expect(s.run(["--gen", "1", "/", "add", `text=@${note}`]).status).toBe(0)
  expect(s.run(["/notes"]).out).toContain("From a file")

  const missing = s.run(["--gen", "2", "/", "add", `text=@${join(s.root, "none.md")}`])

  expect(missing.status).toBe(2)
  expect(missing.err).toContain(`no file at ${join(s.root, "none.md")}`)
  expect(s.run(["--gen", "2", "/", "add", "text=@alice says hi"]).status).toBe(0)
  expect(s.run(["--gen", "3", "/", "add", "text=@-"], client, "@/not/a/file").status).toBe(0)
  expect(s.run(["/notes"]).out).toContain("@alice says hi")
  expect(s.run(["/notes"]).out).toContain("@/not/a/file")
})
it("returns exit 1 for refusal", () => {
  const s = setup()

  s.open()
  expect(s.run(["--gen", "1", "/", "add", "text= "]).status).toBe(1)
})
it("returns exit 1 for missing path", () => {
  const s = setup()

  s.open()
  expect(s.run(["/missing"]).status).toBe(1)
})
it("returns exit 2 for usage", () => {
  const s = setup()

  s.open()
  expect(s.run(["--gen", "1", "/", "add", "bad"]).status).toBe(2)
})
it("wait is released by a person's call", async () => {
  const s = setup()

  s.open()

  const waiting = Bun.spawn([process.execPath, client, "wait", "3"], { env: s.env, stdout: "pipe" })
  const e = s.endpoint()

  await fetch(`http://127.0.0.1:${e.port}/`, {
    method: "POST",
    headers: { accept: "application/json", [SERVICE_HEADER]: e.token },
    body: JSON.stringify({ handle: "add", args: { text: "person" } }),
  })
  expect(await new Response(waiting.stdout).text()).toContain("person")
  expect(await waiting.exited).toBe(0)
})
it("supports unlocked calls with piggybacked diffs, optional --gen CAS locks, and auto-tracks generation inside -e programs", async () => {
  const s = setup()

  s.open()

  // Unlocked call (without --gen) succeeds immediately and reports gen: 2.
  const first = s.run(["/", "add", "text=first"])

  expect(first.status).toBe(0)
  expect(first.out).toContain("gen: 2")

  const e = s.endpoint()
  // Person edits freely at any time without headers, advancing gen to 3.
  const personEdit = await fetch(`http://127.0.0.1:${e.port}/`, {
    method: "POST",
    headers: { accept: "application/json", [SERVICE_HEADER]: e.token },
    body: JSON.stringify({ handle: "add", args: { text: "person edited" } }),
  })

  expect(personEdit.status).toBe(200)

  // Stale --gen 2 is refused with the person's net diff, refreshed view, and current gen 3.
  const stale = s.run(["--gen", "2", "/", "add", "text=stale"])

  expect(stale.status).toBe(1)
  expect(stale.out).toContain("changed by the person:")
  expect(stale.out).toContain("person edited")
  expect(stale.out).toContain("gen: 3")
  expect(stale.out).toContain("stale generation for / (passed 2, current is 3)")

  // Retrying with matching --gen 3 succeeds (gen: 4).
  const retry = s.run(["--gen", "3", "/", "add", "text=aware"])

  expect(retry.status).toBe(0)
  expect(retry.out).toContain("gen: 4")

  // Another person edit (gen 5), followed by an unlocked call: succeeds and piggybacks the person's diff (gen: 6).
  await fetch(`http://127.0.0.1:${e.port}/`, {
    method: "POST",
    headers: { accept: "application/json", [SERVICE_HEADER]: e.token },
    body: JSON.stringify({ handle: "add", args: { text: "person two" } }),
  })
  const piggybacked = s.run(["/", "add", "text=additive"])

  expect(piggybacked.status).toBe(0)
  expect(piggybacked.out).toContain("changed by the person:")
  expect(piggybacked.out).toContain("person two")
  expect(piggybacked.out).toContain("gen: 6")

  // `-e` programs auto-track gen from read() and advance it on each call().
  const batch = s.run(["-e", 'await read("/"); await call("/", "add", { text: "batch1" }); await call("/", "add", { text: "batch2" })'])

  expect(batch.status).toBe(0)
  expect(batch.out).toContain("2 calls done")
  expect(batch.out).toContain("gen: 8")
})
it("sleep then call, at once, wakes the runtime at the address the session had, so nothing is announced; close is sleep's old name", async () => {
  const s = setup()

  s.open()

  const port = s.endpoint().port
  const slept = s.run(["sleep"])

  expect(slept.out).toContain("asleep; any call wakes it")
  expect(slept.out).not.toContain("page:")
  expect(s.run(["/"]).status).toBe(0)
  expect(s.run(["close"]).out).toContain("asleep; any call wakes it")
  // No pause: the runtime before it may still be letting go of the session, and the call waits that out.
  expect(s.run(["/"])).toMatchObject({ status: 0, out: expect.not.stringContaining("page:") })
  expect(s.endpoint().port).toBe(port)
})
it("keeps its address after an unannounced runtime death", async () => {
  const s = setup()

  s.open()

  const port = s.endpoint().port

  process.kill(s.endpoint().pid, "SIGKILL")
  await Bun.sleep(100)
  expect(s.run(["/"]).out).not.toContain("a new address")
  expect(s.endpoint().port).toBe(port)
})
