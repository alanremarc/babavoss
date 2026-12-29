// End-to-end spec of host calls: what a program may reach, what the audit keeps of it, and the journal beside it

import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type {
  AuditEvent,
  AuditEventsResponse,
  JournalsResponse,
  SSEViewChangeEvent,
  ViewResponse,
} from "../../hud/contracts/index.ts"
import { SPEC_TIMEOUT_MS, until, useHosts } from "./support.ts"
import type { Host } from "./support.ts"

setDefaultTimeout(SPEC_TIMEOUT_MS)

const makeHost = useHosts()

/** Makes the one host call that an act asks for, and shows how it ended. It also watches a file and shows what is in it. */
const PROBE = `
const host = window.__babavossHost
// Looked up in a turn: a program that only loads, to say what it is, has no host.
const calls = {
  read: (params) => host.fs.read(params),
  write: (params) => host.fs.write(params),
  exec: (params) => host.exec(params),
  net: (params) => host.net(params),
}
let last = null
window.__babavossProgram = {
  schemas: ["probe/1"],
  about: {
    name: "probe",
    description: "Tries host calls",
    paths: { read: ["notes"], write: ["notes/**"], watch: ["notes/live.txt"] },
    calls: [
      { call: "host.fs.read", label: "read a note" },
      { call: "host.fs.read", label: "read the live note" },
      { call: "host.fs.write", label: "write a note" },
      { call: "host.fs.watch", label: "follow the live note" },
      { call: "host.exec", label: "run a tool" },
      { call: "host.exec", label: "log in", sensitive: true },
      { call: "host.net", label: "ask the secret service", sensitive: true },
    ],
  },
  async boot(found) {
    last = found ? found.state.last : null
    await host.fs.watch({ path: "notes/live.txt", label: "follow the live note" }).catch(() => {})
  },
  async view(route) {
    const live = await host.fs.read({ path: "notes/live.txt", label: "read the live note" }).then((file) => file.content, (error) => error.code)
    return { route, title: "Probe", facts: { last, live }, actions: Object.keys(calls).map((name) => ({ name, description: "Call the host" })) }
  },
  async act(action, params) {
    last = await calls[action](params).then((value) => ({ value }), (error) => ({ code: error.code }))
    return { ok: true }
  },
  dump: () => ({ last }),
}`

async function makeProbe(env: Readonly<Record<string, string>> = {}): Promise<Host> {
  const host = await makeHost({ env })
  await mkdir(join(host.workdir, "notes"))
  await writeFile(join(host.workdir, "notes", "live.txt"), "before")
  await host.install("probe", PROBE)
  await host.ok("new", "probe", "--name", "kizi")

  return host
}

type Outcome = { readonly value: Readonly<Record<string, unknown>> } | { readonly code: string }

/** Has the program make a call, and returns what it got. */
async function call(host: Host, action: "read" | "write" | "exec" | "net", params: object): Promise<Outcome> {
  await host.ok("kizi", action, "--data", JSON.stringify(params))

  return (await host.json<ViewResponse>("kizi")).view.facts.last as Outcome
}

/** The host calls of the acts, the oldest first. Those of views and of the boot are left out. */
async function callsOf(host: Host): Promise<AuditEvent[]> {
  const { events } = await host.json<AuditEventsResponse>(
    "audit",
    "--session",
    "kizi",
    "--kind",
    "call",
    "--limit",
    "1000"
  )

  return events.filter((event) => event.causeOp?.startsWith("act ")).reverse()
}

describe("files", () => {
  it("are read and written inside the workdir, where the program declares it", async () => {
    const host = await makeProbe()

    expect(await call(host, "write", { path: "notes/sub/a.txt", content: "hello", label: "write a note" })).toEqual({
      value: { path: "notes/sub/a.txt", bytesWritten: 5 },
    })
    expect(await readFile(join(host.workdir, "notes", "sub", "a.txt"), "utf8")).toBe("hello")
    expect(await call(host, "read", { path: "notes/sub/a.txt", label: "read a note" })).toEqual({
      value: { path: "notes/sub/a.txt", content: "hello" },
    })
    expect(await call(host, "read", { path: "notes", listDir: true, label: "read a note" })).toMatchObject({
      value: { entries: ["live.txt", "sub"] },
    })
  })

  it("stay out of reach outside of the declared paths and of the workdir", async () => {
    const host = await makeProbe()
    const outside = join(host.root, "outside")
    await mkdir(outside)
    await writeFile(join(outside, "secret.txt"), "secret")
    await writeFile(join(host.workdir, "private.txt"), "private")
    await symlink(join(outside, "secret.txt"), join(host.workdir, "notes", "link.txt"))
    await symlink(outside, join(host.workdir, "notes", "way-out"))
    await symlink(join(host.workdir, "private.txt"), join(host.workdir, "notes", "sideways.txt"))

    const read = (path: string) => call(host, "read", { path, label: "read a note" })
    const write = (path: string) => call(host, "write", { path, content: "x", label: "write a note" })

    expect(await read("private.txt")).toEqual({ code: "E_NOT_DECLARED" })
    expect(await write("private.txt")).toEqual({ code: "E_NOT_DECLARED" })
    expect(await read("notes/sideways.txt")).toEqual({ code: "E_NOT_DECLARED" })

    expect(await read("../outside/secret.txt")).toEqual({ code: "E_OUTSIDE" })
    expect(await read("notes/../../outside/secret.txt")).toEqual({ code: "E_OUTSIDE" })
    expect(await read(join(outside, "secret.txt"))).toEqual({ code: "E_OUTSIDE" })
    expect(await read("notes/link.txt")).toEqual({ code: "E_OUTSIDE" })
    expect(await write("notes/link.txt")).toEqual({ code: "E_OUTSIDE" })
    expect(await write("notes/way-out/new.txt")).toEqual({ code: "E_OUTSIDE" })

    expect(await readFile(join(outside, "secret.txt"), "utf8")).toBe("secret")
    expect(await readFile(join(host.workdir, "private.txt"), "utf8")).toBe("private")
    expect(existsSync(join(outside, "new.txt"))).toBe(false)
    expect((await callsOf(host)).map((event) => event.outcome)).toEqual(Array.from({ length: 9 }, () => "failed"))
  })

  it("that are watched change the view without a new gen", async () => {
    const host = await makeProbe()
    const before = await host.json<ViewResponse>("kizi")
    expect(before.view.facts.live).toBe("before")
    const stream = await host.stream("/__api/sessions/kizi/events")
    expect((await stream.find<SSEViewChangeEvent>("view_change")).view.facts.live).toBe("before")

    await writeFile(join(host.workdir, "notes", "live.txt"), "after")
    // An editor may be seen between emptying the file and filling it.
    const change = await stream.find<SSEViewChangeEvent>("view_change", ({ view }) => view.facts.live === "after")
    stream.close()

    expect(change.gen).toBe(before.gen)
    expect(await host.json<ViewResponse>("kizi")).toMatchObject({ gen: before.gen, view: { facts: { live: "after" } } })
  })
})

describe("the audit", () => {
  const seen: string[] = []
  let service: ReturnType<typeof Bun.serve>

  beforeAll(() => {
    service = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        seen.push(request.url)

        return new Response("pong", { status: 201 })
      },
    })
  })
  afterAll(() => service.stop(true))

  it("tells the declared calls from the others, and hides what is sensitive", async () => {
    const host = await makeProbe()
    const address = `http://127.0.0.1:${service.port}/secret-path?key=hunter2`

    expect(await call(host, "exec", { command: "printf", args: ["%s", "plain"], label: "run a tool" })).toEqual({
      value: { exitCode: 0, stdout: "plain", stderr: "" },
    })
    expect(await call(host, "exec", { command: "printf", args: ["loose"] })).toMatchObject({
      value: { stdout: "loose" },
    })
    expect(await call(host, "exec", { command: "printf", args: ["hunter2"], label: "log in" })).toMatchObject({
      value: { stdout: "hunter2" },
    })
    expect(await call(host, "net", { url: address, label: "ask the secret service" })).toMatchObject({
      value: { status: 201, body: "pong" },
    })
    expect(seen).toEqual([address])

    const calls = await callsOf(host)
    expect(
      calls.map(({ callName, label, unnamed, outcome }) => [callName, label ?? "", unnamed ?? false, outcome])
    ).toEqual([
      ["host.exec", "run a tool", false, "ok"],
      ["host.exec", "", true, "ok"],
      ["host.exec", "log in", false, "ok"],
      ["host.net", "ask the secret service", false, "ok"],
    ])
    expect(calls[0]!.target).toContain("plain")
    expect(calls[1]!.target).toContain("loose")
    expect(calls[2]!.target).not.toContain("hunter2")
    expect(calls[3]!.target).not.toContain("hunter2")
    expect(calls.every((event) => event.causeActor === "agent")).toBe(true)

    const unnamed = await host.json<AuditEventsResponse>("audit", "--unnamed")
    expect(unnamed.events.map((event) => event.id)).toEqual([calls[1]!.id])
    const overHttp = (await (await host.fetch("/__api/audit/events?unnamedOnly=true")).json()) as AuditEventsResponse
    expect(overHttp).toEqual(unnamed)
    const printed = await host.ok("audit", "--unnamed")
    expect(printed).toContain("[unnamed]")
    expect(printed).toContain("loose")
    expect(printed).not.toContain("plain")
  })
})

describe("a host for sessions that are not trusted", () => {
  it("makes no call at all", async () => {
    const host = await makeProbe({ BABAVOSS_UNTRUSTED: "1" })

    expect(await call(host, "read", { path: "notes/live.txt", label: "read a note" })).toEqual({ code: "E_OFF" })
    expect(await call(host, "write", { path: "notes/new.txt", content: "x", label: "write a note" })).toEqual({
      code: "E_OFF",
    })
    expect(await call(host, "exec", { command: "printf", args: ["x"], label: "run a tool" })).toEqual({ code: "E_OFF" })
    expect(await call(host, "net", { url: "http://127.0.0.1:9/", label: "ask the secret service" })).toEqual({
      code: "E_OFF",
    })
    expect(existsSync(join(host.workdir, "notes", "new.txt"))).toBe(false)
    expect((await callsOf(host)).map((event) => event.outcome)).toEqual(["off", "off", "off", "off"])
    // Being on this machine is not enough here.
    expect((await host.fetch("/__api/sessions")).status).toBe(401)
  })
})

describe("the journal", () => {
  it("keeps a note with where it was written, and marks it once the program is another", async () => {
    const host = await makeProbe()
    await host.ok("kizi", "read", "path=notes/live.txt")
    await host.ok("kizi", "journal", "the probe forgets its past calls")
    await host.ok("probe", "journal", "a note about the skill")

    const read = async () => (await host.json<JournalsResponse>("journal", "--skill", "probe")).entries
    const [aboutSkill, aboutSession] = await read()
    expect(aboutSession).toMatchObject({
      skill: "probe",
      gen: 1,
      workdir: host.workdir,
      text: "the probe forgets its past calls",
      stale: false,
    })
    expect(aboutSession!.afterEventId).toBeGreaterThan(0)
    expect(aboutSkill).toMatchObject({
      skill: "probe",
      hash: aboutSession!.hash,
      text: "a note about the skill",
      stale: false,
    })

    await host.install("probe", `${PROBE}\n// another build`)
    const entries = await until("the notes to be about an older build", async () => {
      const now = await read()

      return now.every((entry) => entry.stale) && now
    })
    expect(entries.map((entry) => entry.hash)).toEqual([aboutSession!.hash, aboutSession!.hash])
    expect(await host.ok("journal")).toContain("[written about an older build]")

    // A note written after waking on the new build (even before any act write) carries the new build's hash and is not stale.
    await host.ok("kizi")
    await host.ok("kizi", "journal", "a fresh note on the rebuilt program")
    const [freshNote, ...olderNotes] = await read()
    expect(freshNote).toMatchObject({ text: "a fresh note on the rebuilt program", stale: false })
    expect(freshNote!.hash).not.toBe(aboutSession!.hash)
    expect(olderNotes.every((entry) => entry.stale)).toBe(true)

    await host.install("probe", PROBE)
    await until("the older notes to match PROBE again", async () => {
      const now = await read()

      return now[0]?.stale === true && now.slice(1).every((entry) => !entry.stale)
    })
  })
})
