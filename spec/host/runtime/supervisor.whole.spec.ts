// Process supervisor & serveBaba() end-to-end specs: lazy spawn, strict IFF handshake + /_/health verification,
// bad-handshake rejection, crash detection & restart, cross-platform macOS/Linux stdin-EOF parent-death guard,
// SSE change/notice forwarding, changed code said by the process that loaded it, and reverse-proxying `/_s/<name>/*`;
// a skill linked into a project, and the root skill's baba of an installed package, start with nothing to install.
import { afterEach, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { createServer } from "node:http"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { ResolvedBaba } from "../../../host/runtime/manifest.ts"
import { createSupervisor, verifyHandshake, type Supervisor, type SupervisorEvent } from "../../../host/runtime/supervisor.ts"
import { poll } from "../../support/poll.ts"

const coreIndex = fileURLToPath(new URL("../../../core/index.ts", import.meta.url))
const dirs: string[] = []
const supervisors: Supervisor[] = []

const makeDir = (prefix: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))

  dirs.push(dir)

  return dir
}

const makeCounterPackage = (root: string, name = "counter"): ResolvedBaba => {
  const dir = join(root, name)

  mkdirSync(join(dir, "src"), { recursive: true })
  writeFileSync(
    join(dir, "src/serve.ts"),
    `import { action, detail, serveBaba, baba, view } from ${JSON.stringify(coreIndex)}

type Model = { count: number; note: string }
const bump = action({
  name: "bump",
  description: "increment counter",
  subject: {},
  inputs: { by: "number" },
  update: (m: Model, { by }) => ({
    model: { ...m, count: m.count + by },
    notices: [{ text: \`bumped by \${by}\`, at: "/" }],
  }),
})
const pages = view([bump], {
  "/": (m: Model) => ({
    title: "Counter",
    count: m.count,
    secret: detail(m.note),
    kept: process.env.BABAVOSS_PROJECT_STATE_DIR ?? "",
    bump: bump.bind({}),
  }),
})
const s = baba<Model, { kind: "none" }, never>({
  description: "A counter baba. Use when counting.",
  init: () => ({ count: 0, note: "hidden-detail" }),
  update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => ({ kind: "none" }),
})
await serveBaba(s)
`
  )

  return {
    name,
    source: `./${name}`,
    dir,
    description: "A counter baba. Use when counting.",
    serve: [process.execPath, "src/serve.ts"],
  }
}

afterEach(async () => {
  for (const sup of supervisors.splice(0)) await sup.stopAll()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test("verifyHandshake enforces version 1, exact token, and loopback URL", () => {
  expect(verifyHandshake("not json", "tok")).toMatchObject({ error: expect.stringContaining("invalid handshake JSON") })
  expect(verifyHandshake(JSON.stringify({ baba: 2, token: "tok", url: "http://127.0.0.1:4000" }), "tok")).toMatchObject({
    error: expect.stringContaining("unsupported handshake version"),
  })
  expect(verifyHandshake(JSON.stringify({ baba: 1, token: "wrong", url: "http://127.0.0.1:4000" }), "tok")).toMatchObject({
    error: "handshake token mismatch",
  })
  expect(verifyHandshake(JSON.stringify({ baba: 1, token: "tok", url: "https://evil.example:4000" }), "tok")).toMatchObject({
    error: expect.stringContaining("loopback"),
  })
  expect(
    verifyHandshake(JSON.stringify({ baba: 1, token: "tok", url: "http://127.0.0.1:4000/", description: "ok", capabilities: ["http"] }), "tok")
  ).toEqual({
    ok: { baba: 1, token: "tok", url: "http://127.0.0.1:4000", description: "ok", capabilities: ["http"] },
  })
})

test("supervisor spawns lazily, verifies handshake + health, reads/calls/persists across restart, and forwards SSE events", async () => {
  const root = makeDir("baba-sup-")
  const stateDir = join(root, ".state")
  const spec = makeCounterPackage(root)
  const events: SupervisorEvent[] = []
  const sup = createSupervisor({ babas: [spec], stateDir, projectStateDir: join(root, ".project"), onEvent: (e) => events.push(e) })

  supervisors.push(sup)
  // Lazy: stopped before first use.
  expect(sup.status("counter")).toEqual({ state: "stopped" })

  // Read triggers lazy spawn + handshake + health check.
  const first = await sup.read("counter", "/", "agent:test", true)

  expect(first).toMatchObject({ ok: true, view: { title: "Counter", count: 0, secret: { kind: "detail", value: "hidden-detail" } } })
  // The baba is handed its own directory of the project's, for what outlives the session.
  expect(first).toMatchObject({ view: { kept: join(root, ".project", "counter") } })
  const ready = sup.status("counter")

  expect(ready.state).toBe("ready")
  if (ready.state === "ready") expect(ready.routes).toEqual(["/"])
  // Its declared actions cross the supervisor whole, as Edit Mode renders them.
  if (ready.state === "ready") expect(ready.actions).toEqual([{ name: "bump", description: "increment counter", inputs: { by: "number" } }])

  // Call mutates state and emits SSE change + notice.
  const called = await sup.call("counter", "/", "bump", { by: 3 }, "agent:test")

  expect(called).toMatchObject({ outcome: "written", view: { count: 3 } })
  await poll(() => events.some((e) => e.kind === "notice" && e.notice.text === "bumped by 3")).toBe(true)

  // Crash detection: kill the child externally and observe broken status.
  if (ready.state === "ready") process.kill(ready.pid, "SIGKILL")
  await poll(() => sup.status("counter").state).toBe("broken")

  // Restart recovers with persisted state intact!
  const restarted = await sup.restart("counter")

  expect(restarted.state).toBe("ready")
  const after = await sup.read("counter", "/", "person")

  expect(after).toMatchObject({ ok: true, view: { count: 3, secret: "hidden-detail" } })
}, 30_000)

test("a skill linked into a project resolves its dependencies from where its files are, and installs nothing", async () => {
  const root = makeDir("baba-linked-")
  const checkout = join(root, "checkout")
  const spec = makeCounterPackage(join(checkout, "skills/linked"), "baba")
  const linked = join(root, "project/.agents/skills/linked")

  // The checkout is a workspace that installed the dependency; the project only links the skill. Installed anew, it fails.
  mkdirSync(join(checkout, "node_modules/dep"), { recursive: true })
  writeFileSync(join(checkout, "package.json"), JSON.stringify({ name: "checkout", private: true, workspaces: ["skills/*/baba"] }))
  writeFileSync(join(checkout, "node_modules/dep/package.json"), JSON.stringify({ name: "dep", version: "1.0.0" }))
  writeFileSync(join(spec.dir, "package.json"), JSON.stringify({ name: "linked", private: true, dependencies: { dep: "file:./nowhere" } }))
  mkdirSync(join(root, "project/.agents/skills"), { recursive: true })
  symlinkSync(join(checkout, "skills/linked"), linked)

  const sup = createSupervisor({ babas: [{ ...spec, name: "linked", dir: join(linked, "baba") }], stateDir: join(root, ".state") })

  supervisors.push(sup)
  expect(await sup.read("linked", "/")).toMatchObject({ ok: true, view: { title: "Counter" } })
}, 30_000)

test("the root skill's baba of an installed package is linked to the package's SDK as it starts, never as it is discovered", async () => {
  const checkout = fileURLToPath(new URL("../../../", import.meta.url))
  const root = makeDir("baba-installed-")
  const modules = join(root, "lib/node_modules")
  const pkg = join(modules, "babavoss")
  const { dependencies } = JSON.parse(readFileSync(join(checkout, "package.json"), "utf8")) as { dependencies: Record<string, string> }

  // As `bun add -g` lays it out: the package with no node_modules of its own, its dependencies beside it.
  for (const part of ["package.json", "core", "ui", "host", "skill"]) {
    cpSync(join(checkout, part), join(pkg, part), { recursive: true, filter: (from) => !from.split("/").includes("node_modules") })
  }
  for (const dep of Object.keys(dependencies)) {
    mkdirSync(dirname(join(modules, dep)), { recursive: true })
    symlinkSync(join(checkout, "node_modules", dep), join(modules, dep))
  }

  const own = join(pkg, "skill/baba")
  const manifest = (await import(join(pkg, "host/runtime/manifest.ts"))) as typeof import("../../../host/runtime/manifest.ts")
  const supervisor = (await import(join(pkg, "host/runtime/supervisor.ts"))) as typeof import("../../../host/runtime/supervisor.ts")
  const spec = manifest.discoverSkillBabas(makeDir("baba-installed-project-"), makeDir("baba-installed-home-")).find((s) => s.name === "babavoss")

  // Discovery reads: it writes nothing into the package.
  expect(spec?.dir).toBe(own)
  expect(existsSync(join(own, "node_modules"))).toBe(false)

  const sup = supervisor.createSupervisor({ babas: [spec!], stateDir: join(root, ".state"), projectRoot: makeDir("baba-installed-project-") })

  supervisors.push(sup)
  expect(await sup.read("babavoss", "/", "agent:test", true)).toMatchObject({ ok: true })
  expect(realpathSync(join(own, "node_modules/babavoss"))).toBe(realpathSync(pkg))
  expect(realpathSync(join(own, "node_modules/react"))).toBe(realpathSync(join(checkout, "node_modules/react")))
}, 30_000)

test("a baba's process says once that a file it loaded from outside its package changed, by the path its link leads to", async () => {
  const root = makeDir("baba-code-")
  const dir = join(root, "skill/baba")
  const word = join(root, "packages/linked/word.ts")
  const events: SupervisorEvent[] = []

  // The baba imports a workspace package, which is a link in node_modules to a directory elsewhere in the repository.
  for (const made of [join(dir, "src"), join(root, "packages/linked"), join(root, "node_modules")]) mkdirSync(made, { recursive: true })
  symlinkSync(join(root, "packages/linked"), join(root, "node_modules/linked"))
  writeFileSync(word, 'export const word = "one"\n')
  writeFileSync(
    join(dir, "src/serve.ts"),
    `import { serveBaba, baba } from ${JSON.stringify(coreIndex)}
import { word } from "linked/word.ts"

await serveBaba(
  baba<Record<string, never>, { kind: "none" }, never>({
    description: "Says a word of another package.",
    init: () => ({}),
    update: (model) => ({ model }),
    view: (_model, path) => (path === "/" ? { title: "Worded", word } : undefined),
    run: async () => {},
    failed: () => ({ kind: "none" }),
  })
)
`
  )

  const sup = createSupervisor({
    babas: [{ name: "worded", source: "./skill/baba", dir, description: "Says a word of another package.", serve: [process.execPath, "src/serve.ts"] }],
    stateDir: join(root, ".state"),
    onEvent: (e) => events.push(e),
  })
  const said = () => events.filter((e) => e.kind === "code")

  supervisors.push(sup)
  expect(await sup.read("worded", "/")).toMatchObject({ ok: true, view: { word: "one" } })

  // The process goes on as it started, and says the change once.
  writeFileSync(word, 'export const word = "two"\n')
  await poll(said).toEqual([{ kind: "code", name: "worded", file: word }])
  expect(await sup.read("worded", "/")).toMatchObject({ ok: true, view: { word: "one" } })
  await sup.restart("worded")
  expect(await sup.read("worded", "/")).toMatchObject({ ok: true, view: { word: "two" } })
  expect(said()).toHaveLength(1)
}, 30_000)

test("supervisor rejects processes that fail the IFF handshake (bad token, invalid JSON, timeout) and kills them", async () => {
  const root = makeDir("baba-bad-")
  const stateDir = join(root, ".state")
  const mkScript = (name: string, code: string): ResolvedBaba => {
    const dir = join(root, name)

    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "serve.ts"), code)

    return { name, source: `./${name}`, dir, description: name, serve: [process.execPath, "serve.ts"] }
  }

  const badJson = mkScript("bad-json", `console.error("oops stderr"); console.log("not-json"); setInterval(() => {}, 10_000)`)
  const badToken = mkScript(
    "bad-token",
    `console.log(JSON.stringify({ baba: 1, token: "forged", url: "http://127.0.0.1:49999" })); setInterval(() => {}, 10_000)`
  )
  const hangs = mkScript("hangs", `setInterval(() => {}, 10_000)`)

  const sup = createSupervisor({ babas: [badJson, badToken, hangs], stateDir, handshakeTimeoutMs: 400 })

  supervisors.push(sup)

  const r1 = await sup.ensure("bad-json")

  expect(r1).toMatchObject({ state: "broken", error: expect.stringContaining("invalid handshake JSON"), stderr: expect.stringContaining("oops stderr") })

  const r2 = await sup.ensure("bad-token")

  expect(r2).toMatchObject({ state: "broken", error: "handshake token mismatch" })

  const r3 = await sup.ensure("hangs")

  expect(r3).toMatchObject({ state: "broken", error: expect.stringContaining("timed out") })
}, 30_000)

test("supervised serveBaba process exits cleanly on stdin EOF (macOS & Linux parent-death guard)", async () => {
  const root = makeDir("baba-eof-")
  const spec = makeCounterPackage(root)
  const child = spawn(spec.serve![0]!, spec.serve!.slice(1), {
    cwd: spec.dir,
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, BABAVOSS_TOKEN: "eof-tok", BABAVOSS_SUPERVISED: "1", BABAVOSS_SURFACE_PORT: "0" },
  })

  try {
    const line = await new Promise<string>((done, fail) => {
      let buf = ""

      child.stdout?.setEncoding("utf8")
      child.stdout?.on("data", (chunk: string) => {
        buf += chunk
        const nl = buf.indexOf("\n")

        if (nl !== -1) done(buf.slice(0, nl))
      })
      child.once("error", fail)
    })

    expect(verifyHandshake(line, "eof-tok")).toMatchObject({ ok: { baba: 1, token: "eof-tok" } })

    const exited = new Promise<number | null>((done) => child.once("exit", (code) => done(code)))

    // Closing stdin simulates supervisor death (even SIGKILL where macOS has no PR_SET_PDEATHSIG).
    child.stdin?.end()
    const code = await Promise.race([exited, new Promise<string>((done) => setTimeout(() => done("timeout"), 5_000))])

    expect(code).toBe(0)
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL")
  }
}, 20_000)

test("supervisor reverse-proxies /_s/<name>/* over a single shell port", async () => {
  const root = makeDir("baba-proxy-")
  const stateDir = join(root, ".state")
  const spec = makeCounterPackage(root)
  const sup = createSupervisor({ babas: [spec], stateDir })

  supervisors.push(sup)

  const shellServer = createServer((req, res) => {
    void sup.proxy("counter", req, res)
  })

  await new Promise<void>((done) => shellServer.listen(0, "127.0.0.1", done))
  try {
    const { port } = shellServer.address() as { port: number }
    const res = await fetch(`http://127.0.0.1:${port}/_s/counter/`, { headers: { accept: "application/json" } })

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ title: "Counter", count: 0 })

    const post = await fetch(`http://127.0.0.1:${port}/_s/counter/`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ handle: "bump", args: { by: 7 } }),
    })

    expect(post.status).toBe(200)
    expect(await post.json()).toMatchObject({ outcome: "written", view: { count: 7 } })
  } finally {
    await new Promise<void>((done) => shellServer.close(() => done()))
  }
}, 30_000)

test("supervisor proxy blocks untrusted babavoss-actor spoofing and emits proxied-write synchronously only for non-quiet writes", async () => {
  const root = makeDir("baba-actor-spoof-")
  const stateDir = join(root, ".state")
  const dir = join(root, "echo")
  const events: SupervisorEvent[] = []

  mkdirSync(join(dir, "src"), { recursive: true })
  writeFileSync(
    join(dir, "src/serve.ts"),
    `import { action, serveBaba, baba, view } from ${JSON.stringify(coreIndex)}
type Model = { lastActor: string; n: number }
const act = action({
  name: "act",
  description: "record actor",
  subject: {},
  inputs: {},
  update: (m: Model, _a, call) => ({ model: { lastActor: call.actor, n: m.n + 1 } }),
})
const hush = action({
  name: "hush",
  description: "quiet actor",
  subject: {},
  inputs: {},
  quiet: true,
  update: (m: Model, _a, call) => ({ model: { lastActor: call.actor, n: m.n + 1 } }),
})
const pages = view([act, hush], {
  "/": (m: Model) => ({ title: "Echo", lastActor: m.lastActor, n: m.n, act: act.bind({}), hush: hush.bind({}) }),
})
await serveBaba(baba<Model, { kind: "none" }, never>({
  description: "Echo actor",
  init: () => ({ lastActor: "", n: 0 }),
  update: (m, msg) => (msg.kind === "call" ? pages.update(m, msg) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => ({ kind: "none" }),
}))
`
  )

  const sup = createSupervisor({
    babas: [{ name: "echo", source: "./echo", dir, description: "Echo actor", serve: [process.execPath, "src/serve.ts"] }],
    stateDir,
    onEvent: (e) => events.push(e),
  })

  supervisors.push(sup)

  const shellServer = createServer((req, res) => {
    const trusted = req.headers["x-test-trusted"] === "1"

    void sup.proxy("echo", req, res, undefined, { trusted })
  })

  await new Promise<void>((done) => shellServer.listen(0, "127.0.0.1", done))
  try {
    const { port } = shellServer.address() as { port: number }
    // Untrusted client attempting to spoof babavoss-actor: agent:S is forced to "person".
    const spoof = await fetch(`http://127.0.0.1:${port}/_s/echo/`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "babavoss-actor": "agent:S" },
      body: JSON.stringify({ handle: "act", args: {} }),
    })

    expect(spoof.status).toBe(200)
    expect(await spoof.json()).toMatchObject({ outcome: "written", view: { lastActor: "person", n: 1 } })
    // proxied-write was emitted synchronously BEFORE fetch resolved!
    expect(events.filter((e) => e.kind === "proxied-write")).toEqual([{ kind: "proxied-write", name: "echo", version: 1, actor: "person" }])

    // Quiet POST does NOT emit proxied-write.
    const quiet = await fetch(`http://127.0.0.1:${port}/_s/echo/`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ handle: "hush", args: {} }),
    })

    expect(quiet.status).toBe(200)
    expect(events.filter((e) => e.kind === "proxied-write")).toHaveLength(1)

    // A trusted caller forwards its verified actor, which the baba is told of as an agent, never as which one.
    const trustedRes = await fetch(`http://127.0.0.1:${port}/_s/echo/`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "babavoss-actor": "agent:S", "x-test-trusted": "1" },
      body: JSON.stringify({ handle: "act", args: {} }),
    })

    expect(trustedRes.status).toBe(200)
    expect(await trustedRes.json()).toMatchObject({ outcome: "written", view: { lastActor: "agent", n: 3 } })
  } finally {
    await new Promise<void>((done) => shellServer.close(() => done()))
  }
}, 30_000)
