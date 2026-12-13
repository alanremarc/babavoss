// The session board client and root door, exercised with isolated machine and state directories: runs, sessions, deaf runtimes, and answers.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { afterEach, describe, expect, it } from "bun:test"
import type { Subprocess } from "bun"
import { SERVICE_HEADER } from "../../framework/core/bv/bv.ts"
import { poll } from "../support/poll.ts"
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

describe("a runtime alive with nothing listening at its port", () => {
  const fakes: Subprocess[] = []
  const fake = async (s: ReturnType<typeof setup>, mode: "deaf" | "holding", as = [s.entry, "--serve", "S"]) => {
    const script = join(s.root, "fake.ts")
    const service = resolve("framework/core/runtime/service.ts")

    writeFileSync(
      script,
      `// A session's runtime as its client finds it, without the runtime.
import { createServer } from "node:http"
import { ownService } from ${JSON.stringify(service)}
const [dir, mode] = process.argv.slice(-2)
const owner = ownService(dir)!
const server = createServer((req, res) => {
  res.setHeader("babavoss-service", owner.identity.token)
  if (req.headers["babavoss-probe"]) return res.end("{}")
  setTimeout(() => res.end("held answer"), 1500)
})
await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()))
const port = (server.address() as { port: number }).port
if (mode === "deaf") await new Promise<void>((done) => server.close(() => done()))
owner.publish(port, mode === "deaf" ? Date.now() - 60_000 : undefined)
console.log("ready")
setInterval(() => {}, 60_000)
`
    )

    const state = join(s.root, "sessions/S/demo")
    const child = Bun.spawn([process.execPath, script, ...as, state, mode], { stdout: "pipe", stderr: "inherit" })
    const reader = child.stdout.getReader()

    fakes.push(child)
    await reader.read()
    reader.releaseLock()

    return child
  }
  const settle = async (s: ReturnType<typeof setup>) => {
    s.open()
    expect(s.run(["--gen", "1", "/", "add", "text=Pharmacy"]).status).toBe(0)

    const { pid } = s.endpoint()

    s.run(["close"])
    await poll(() => existsSync(join(s.root, "sessions/S/demo/service.json"))).toBe(false)
    await poll(() => {
      try {
        process.kill(pid, 0)

        return true
      } catch {
        return false
      }
    }).toBe(false)
  }
  const alive = (child: Subprocess) => child.exitCode === null && child.signalCode === null

  afterEach(() => {
    for (const child of fakes.splice(0)) child.kill("SIGKILL")
  })

  it("is ended, once it refuses past the time a runtime takes to close, and a fresh one answers with the state kept, saying so", async () => {
    const s = setup()

    await settle(s)

    const deaf = await fake(s, "deaf")
    const command = Bun.spawn([process.execPath, client, "/notes"], { env: s.env, stdout: "pipe", stderr: "pipe" })
    const [out, err] = await Promise.all([new Response(command.stdout).text(), new Response(command.stderr).text()])

    expect(await command.exited, err).toBe(0)
    expect(out).toStartWith("demo: the runtime had stopped answering and was started again; its state is kept\n")
    expect(out).toContain("Pharmacy")
    await deaf.exited
    expect(s.endpoint().pid).not.toBe(deaf.pid)
    expect(s.run(["/notes"]).out).not.toContain("stopped answering")
  })

  it("is never signalled where its command line is not this session's runtime of this root: the command fails as before", async () => {
    const s = setup()

    await settle(s)

    const other = await fake(s, "deaf", [s.entry, "--serve", "another"])
    const answer = s.run(["/notes"])

    expect(answer.status).toBe(1)
    expect(answer.err).toContain("cannot listen on or reach this machine’s runtime")
    expect(alive(other)).toBe(true)
  })

  it("is left alone while it listens, however long it holds a request", async () => {
    const s = setup()

    await settle(s)

    const holding = await fake(s, "holding")
    const answer = s.run(["/notes"])

    expect(answer.out).toContain("held answer")
    expect(answer.out).not.toContain("stopped answering")
    expect(alive(holding)).toBe(true)
  })
})

it("refused registry names what the harness must allow", () => {
  const s = setup()

  s.env.BABAVOSS_HOME = join(s.root, "file")
  writeFileSync(s.env.BABAVOSS_HOME, "occupied")

  const answer = s.open()

  expect(answer.status).toBe(1)
  expect(answer.err.trim()).toBe("cannot register the root in its state folder; allow writing the registry (under a sandbox, in the harness settings)")
})
it("refused runtime names what the harness must allow", () => {
  const s = setup()
  const dead = join(s.root, "dead.ts")

  writeFileSync(dead, "// A runtime refused by its machine.\nprocess.exit(1)\n")
  mkdirSync(join(s.root, "sessions/S"), { recursive: true })
  mkdirSync(s.env.BABAVOSS_HOME, { recursive: true })
  writeFileSync(join(s.root, "sessions/S/open.json"), JSON.stringify({ dead: { entry: dead, directory: s.root, state: s.env.BABAVOSS_HOME } }))

  const answer = s.run(["dead", "/"])

  expect(answer.status).toBe(1)
  expect(answer.err.trim()).toBe(
    `cannot listen on or reach this machine’s runtime; allow resident processes and loopback listening and connections (under a sandbox, in the harness settings); see ${join(s.env.BABAVOSS_HOME, "service.log")}`
  )
})
