// The front door as a process: started by the first `baba` command of a home, it gives every session one address, sends
// the person's requests to the session's runtime, wakes a sleeping session only when its page is opened, keeps the door's
// rules of host and origin, and leaves when asked, when another holds its home, or when its home is gone.
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "bun:test"
import { FRONT_HEADER, REPLACED_EXIT, findFront, frontFile, type Front } from "../../framework/core/runtime/front.ts"
import { alive } from "../../framework/core/runtime/service.ts"
import { FRONT_ROUTE, offeredName } from "../../framework/core/session.ts"
import { VERSION } from "../../framework/core/update.ts"
import { poll } from "../support/poll.ts"

const checkout = fileURLToPath(new URL("../..", import.meta.url))
const entry = join(checkout, "framework/host/scripts/front.ts")
const NAVIGATION = { accept: "text/html", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", "sec-fetch-site": "none" }

/** A home of the spec's own, whose front door takes any free port. */
const homeOf = (label: string) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `baba-front-${label}-`)))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: root,
    BABAVOSS_HOME: join(root, ".baba"),
    BABAVOSS_PORT: "0",
    BABAVOSS_LOOK_MS: "50",
    BABAVOSS_DEV: "0",
    CLAUDE_CODE_SESSION_ID: "",
    CODEX_THREAD_ID: "",
    ANTIGRAVITY_CONVERSATION_ID: "",
  }

  return { root, env }
}
const front = (env: NodeJS.ProcessEnv) => JSON.parse(readFileSync(frontFile(env), "utf8")) as Front
const run = (args: string[], cwd: string, env: NodeJS.ProcessEnv) => {
  return spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd, encoding: "utf8", env })
}

test("the first baba command starts the front door, which gives the session its address and wakes it only for its page", async () => {
  const { root, env } = homeOf("cli")
  const session = "front-sess"
  const name = offeredName(session)
  const baba = (args: string[]) => run(["--session", session, ...args], root, env)

  try {
    const opened = baba(["/"])

    expect(opened.status, opened.stderr).toBe(0)

    const { port, pid } = front(env)
    const origin = `http://127.0.0.1:${port}`
    const at = `${origin}/${name}`
    const listed = async () => ((await (await fetch(`${origin}${FRONT_ROUTE}/sessions`)).json()) as { sessions: { name: string; awake: boolean }[] }).sessions

    expect(opened.stdout).toContain(`page: ${at}/`)
    expect(await listed()).toMatchObject([{ name, awake: true }])

    // The session's page and its views, through the front door: the page says its mount and names its files below it.
    const html = await (await fetch(`${at}/`, { headers: { accept: "text/html" } })).text()

    expect(html).toContain(`<meta name="babavoss:mount" content="/${name}">`)
    expect(html).toContain(`src="/${name}/_/`)
    expect(await (await fetch(`${at}/`, { headers: { accept: "application/json" } })).json()).toMatchObject({ tabs: [] })
    expect((await fetch(`${at}/_/settings.json`)).status).toBe(200)
    // A page of an older SDK asks at the root: its session is the one its Referer names.
    expect((await fetch(`${origin}/_/settings.json`, { headers: { referer: `${at}/_s/canvas/` } })).status).toBe(200)
    expect((await fetch(`${origin}/_/settings.json`)).status).toBe(404)
    expect((await fetch(`${origin}/no-such-session/`, { headers: { accept: "application/json" } })).status).toBe(404)

    // The door's rules hold here: another host or another origin is refused, and a call carries no token of the agent's.
    expect((await fetch(`${at}/`, { headers: { host: "evil.example" } })).status).toBe(403)
    const elsewhere = { origin: "http://evil.example", "content-type": "application/json" }

    expect((await fetch(`${at}/`, { method: "POST", headers: elsewhere, body: "{}" })).status).toBe(403)
    expect((await fetch(`${at}/`, { headers: { accept: "text/plain" } })).status).toBe(401)

    // The front door's own page lists the sessions.
    const index = await (await fetch(`${origin}/`, { headers: { accept: "text/html" } })).text()

    expect(index).toContain(`<meta name="babavoss:front" content="${VERSION}">`)
    expect(index).toContain(`src="${FRONT_ROUTE}/_/`)

    // Asleep: what a page asks by itself is told so and wakes nothing; opening the page wakes it.
    expect(baba(["sleep"]).status).toBe(0)
    await poll(async () => (await listed())[0]?.awake).toBe(false)

    const asked = await fetch(`${at}/`, { headers: { accept: "text/html" } })

    expect(asked.status).toBe(503)
    expect(await asked.json()).toMatchObject({ asleep: true })
    expect((await fetch(`${at}/`, { headers: { accept: "text/event-stream" } })).status).toBe(503)
    expect((await listed())[0]?.awake).toBe(false)

    const woken = await fetch(`${at}/`, { headers: NAVIGATION })

    expect(woken.status).toBe(200)
    expect(await woken.text()).toContain(`babavoss:mount`)
    expect((await listed())[0]?.awake).toBe(true)

    // The next command finds the front door that runs: the address stands, so it is not named again.
    expect(baba(["/"]).stdout).not.toContain("page:")
    expect(front(env).pid).toBe(pid)

    // Its home gone, it leaves.
    expect(baba(["sleep"]).status).toBe(0)
    rmSync(root, { recursive: true, force: true })
    await poll(() => alive(pid), { timeout: 15_000 }).toBe(false)
  } finally {
    const left = findFront(env)

    if (left) process.kill(left.pid, "SIGTERM")
    rmSync(root, { recursive: true, force: true })
  }
}, 60_000)

test("a home has one front door: a second ends at once, and the one that runs leaves as a failure when asked with its token", async () => {
  const { root, env } = homeOf("one")
  const first = spawn(process.execPath, [entry], { env, stdio: "ignore" })
  const ended = new Promise<number | null>((done) => first.once("exit", (code) => done(code)))

  try {
    await poll(() => existsSync(frontFile(env))).toBe(true)

    const { port, token, version } = front(env)

    expect(version).toBe(VERSION)
    expect(spawnSync(process.execPath, [entry], { env, encoding: "utf8" }).status).toBe(0)
    expect(front(env).token).toBe(token)
    expect(await (await fetch(`http://127.0.0.1:${port}${FRONT_ROUTE}/health`)).json()).toEqual({ version: VERSION })

    // Without its token it does not leave; with it, it ends as a failure, which a service manager answers by starting it again.
    expect((await fetch(`http://127.0.0.1:${port}${FRONT_ROUTE}/stop`, { method: "POST" })).status).toBe(404)
    expect((await fetch(`http://127.0.0.1:${port}${FRONT_ROUTE}/stop`, { method: "POST", headers: { [FRONT_HEADER]: token } })).status).toBe(200)
    expect(await ended).toBe(REPLACED_EXIT)
    expect(existsSync(frontFile(env))).toBe(false)
  } finally {
    first.kill("SIGKILL")
    rmSync(root, { recursive: true, force: true })
  }
}, 30_000)

test("a home with no front door starts none, and its session's page is at its runtime's own port", () => {
  const { root, env } = homeOf("none")
  const baba = (args: string[]) => run(["--session", "no-front", ...args], root, { ...env, BABAVOSS_PORT: "none" })

  try {
    const opened = baba(["/"])

    expect(opened.status, opened.stderr).toBe(0)
    expect(existsSync(frontFile(env))).toBe(false)

    const port = readFileSync(join(env.BABAVOSS_HOME!, "sessions/no-front/baba/port"), "utf8")

    expect(opened.stdout).toContain(`page: http://127.0.0.1:${port}/${offeredName("no-front")}/`)
  } finally {
    baba(["sleep"])
    rmSync(root, { recursive: true, force: true })
  }
}, 30_000)
