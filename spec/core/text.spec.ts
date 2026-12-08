// Pull-based text door & single-owner CLI semantics without a harness.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { defineRoot } from "../../framework/core/root.ts"
import { startRuntime } from "../../framework/core/runtime/runtime.ts"
import { ACTOR_HEADER, endpointFile, SERVICE_HEADER, type Endpoint } from "../../framework/core/runtime/service.ts"
import { readJsonFile } from "../../framework/core/state/json-file.ts"
import { handle } from "../../framework/core/surface/view.ts"
import { poll } from "../support/poll.ts"

const dirs: string[] = []
const closes: (() => Promise<void>)[] = []
const setup = async () => {
  const dir = mkdtempSync(join(tmpdir(), "text-runtime-"))

  dirs.push(dir)

  const root = defineRoot({
    name: "text",
    ui: dir,
    surface: {
      description: "text fixture",
      init: () => ({ n: 0, yes: false }),
      update: (m: { n: number; yes: boolean }, msg) =>
        msg.kind === "call"
          ? msg.handle === "later"
            ? { model: m, commands: [{ kind: "count" }] }
            : msg.handle === "say"
              ? { model: m, notices: [msg.args.text as string] }
              : { model: { n: msg.args.n as number, yes: msg.args.yes as boolean } }
          : msg.kind === "counted"
            ? { model: { ...m, n: m.n + 1 } }
            : { model: m },
      view: (m, path) =>
        path === "/" || path === "/one" || path === "/two"
          ? {
              n: m.n,
              yes: m.yes,
              later: handle("later", "Count one, by a command"),
              say: handle("say", "Notice a line", {}, { text: "string" }),
              rows: [
                { at: "/one", text: "two words", do: handle("set", "Set values", { id: 1 }, { n: "number", yes: "boolean" }) },
                ...(path === "/two" ? [{ at: "/two", text: "other", do: handle("set", "Set values", { id: 2 }, { n: "number", yes: "boolean" }) }] : []),
              ],
            }
          : undefined,
      run: async (_command: { kind: string }, send: (event: { kind: string }) => void) => send({ kind: "counted" }),
      failed: () => ({ kind: "failed" }),
    },
  })

  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1" }))

  let ended = 0
  const start = async () => {
    const runtime = await startRuntime(root, ["--session", "S"], {
      entry: join(dir, "scripts/open.ts"),
      env: { BABAVOSS_HOME: dir },
      strengths: { weak: 60_000 },
      watch: [],
      log: () => {},
      exit: () => {
        ended++
      },
    })

    if (!runtime) throw new Error("not started")
    closes.push(() => runtime.close())

    const endpoint = readJsonFile<Endpoint>(endpointFile(join(dir, "sessions", "S", "text")))!
    const request = async (path: string, call?: unknown, plain = true, actor?: string) =>
      fetch(`http://127.0.0.1:${runtime.port}${path}`, {
        method: call ? "POST" : "GET",
        headers: { accept: plain ? "text/plain" : "application/json", [SERVICE_HEADER]: endpoint.token, ...(actor && { [ACTOR_HEADER]: actor }) },
        ...(call ? { body: JSON.stringify(call) } : {}),
      })

    return { runtime, request }
  }

  return { ...(await start()), start, ended: () => ended }
}

afterEach(async () => {
  for (const close of closes.splice(0)) await close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("1: reads relative facts, quoted table rows and handle declarations; unknown paths are 404", async () => {
  const { request } = await setup()
  const response = await request("/one")
  const text = await response.text()

  expect(response.headers.get("content-type")).toBe("text/plain")
  expect(text).toContain('rows: at\ttext\n"/one"\t"two words"')
  expect(text).toContain("actions: bv text /one ACTION name=value…\n  later   Count one, by a command\n  say text=string   Notice a line\n  set id=1 n=number yes=boolean   Set values")
  expect(text).toContain("n: 0")

  const missing = await request("/missing")

  expect([missing.status, await missing.text()]).toEqual([404, "nothing at /missing"])
})

it("2: opens without client use lines and marks the session told", async () => {
  const { request } = await setup()
  const text = await (await request("/?open")).text()

  expect(text.startsWith("text 1\n")).toBe(true)
  expect(text).not.toContain("use:")
  expect(await (await request("/")).text()).not.toContain("since your last read")
})

it("3: converts numbers and booleans, refuses invalid text and ambiguous fixed arguments, returns changes + steering footer", async () => {
  const { request } = await setup()

  await request("/?open")

  const call = { handle: "set", args: { n: "2", yes: "true" } }
  const answer = await request("/one", call)
  const text = await answer.text()

  expect(answer.status).toBe(200)
  expect(text).toContain("n: 0 → 2")
  expect(text).toContain("yes: false → true")
  expect(text).toContain("baba: you hold / (1 edit) — run `bv text done` when finished")
  expect(text).not.toContain("rows:")
  for (const args of [
    { n: "oops", yes: "true" },
    { n: "2", yes: "yes" },
  ]) {
    const bad = await request("/one", { handle: "set", args })

    expect(bad.status).toBe(409)
    expect(await bad.text()).toMatch(/refused: .*must be a (number|boolean)/)
  }
  expect((await request("/two", call)).status).toBe(409)
  expect((await request("/two", { handle: "set", args: { ...call.args, id: "2" } })).status).toBe(200)
  expect(await (await request("/one", call)).text()).toContain("nothing changed")
})

it("4: pull-based net diffs appear on next read of / or tab, and clear once pulled", async () => {
  const { request } = await setup()

  await request("/?open")
  await request("/one", { handle: "set", args: { id: 1, n: 3, yes: true } }, false)

  const pulled = await (await request("/")).text()

  expect(pulled).toContain("changed by the person:")
  expect(pulled).toContain("n: 0 → 3")
  expect(pulled).toContain("yes: false → true")
  // Already pulled: second read has no diff header.
  expect(await (await request("/")).text()).not.toContain("changed by the person:")
})

it("5: wait listens for a person's call and times out when nothing changes", async () => {
  const { request } = await setup()

  await request("/?open")

  const waiting = request("/_/wait?seconds=2")

  await request("/one", { handle: "set", args: { id: 1, n: 4, yes: false } }, false)

  const waited = await (await waiting).text()

  expect(waited).toContain("n: 0 → 4")
  expect(await (await request("/_/wait?seconds=0.01")).text()).toBe("nothing changed")
})

it("6: sleeps and carries the told view across a restart so person changes made meanwhile are pulled", async () => {
  const { request, ended, start } = await setup()

  await request("/?open")
  await request("/one", { handle: "set", args: { id: 1, n: 9, yes: true } }, false)
  expect(await (await request("/_/close", {})).text()).toBe("text asleep; any call wakes it, its state kept")
  await poll(() => ended()).toBe(1)

  const next = await start()
  const pulled = await (await next.request("/_/wait?seconds=0")).text()

  expect(pulled).toContain("n: 0 → 9")
  expect(await (await next.request("/_/wait?seconds=0")).text()).toBe("nothing changed")
})

it("7: ignores agent-only writes in pull diffs, and diffs person changes from the agent's last value", async () => {
  const { request } = await setup()

  await request("/?open")
  await request("/one", { handle: "set", args: { id: 1, n: 5, yes: true } }, false, "agent:S")
  expect(await (await request("/_/wait?seconds=0")).text()).toBe("nothing changed")

  // Release ownership so the person can edit without taking control.
  await request("/_/owner", { do: "done", path: "/" })
  await request("/one", { handle: "set", args: { id: 1, n: 8, yes: true } }, false)

  const pulled = await (await request("/_/wait?seconds=0")).text()

  expect(pulled).toContain("n: 5 → 8")
  expect(pulled).not.toContain("yes:")
})

it("8: attributes changes by person and surface commands", async () => {
  const { request } = await setup()

  await request("/?open")
  await request("/one", { handle: "set", args: { id: 1, n: 3, yes: false } }, false)
  await request("/", { handle: "later", args: {} }, false)
  await poll(async () => (await request("/", undefined, false)).json()).toMatchObject({ n: 4 })

  const pulled = await (await request("/_/wait?seconds=0")).text()

  expect(pulled).toContain("changed by the person and the surface:")
  expect(pulled).toContain("n: 0 → 4")
})
