// The front door as a process: started by the first `baba` command of a home, it gives every session a port of its own,
// sends the person's requests there to the session's runtime, wakes a sleeping session only when its page is opened, sends
// an old address on, keeps the door's rules of host and origin with one address per port, and leaves when asked, when
// another holds its home, or when its home is gone.
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { get as httpGet } from "node:http"
import { createServer } from "node:net"
import { gunzipSync } from "node:zlib"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "bun:test"
import { FRONT_HEADER, REPLACED_EXIT, findFront, frontFile, type Front } from "../../../host/runtime/front.ts"
import { alive } from "../../../host/runtime/service.ts"
import { FRONT_ROUTE, PROOF_META, PROOF_PATH, offeredName, saidName } from "../../../core/session.ts"
import { FIRST_PORT, LAST_PORT, drawPort, portOf } from "../../../host/runtime/state/ports.ts"
import { CLEAR, pageKey, proof, startFront } from "../../../host/shell/src/front.ts"
import { VERSION } from "../../../host/runtime/update.ts"
import { poll } from "../../support/poll.ts"

const checkout = fileURLToPath(new URL("../../..", import.meta.url))
const entry = join(checkout, "host/shell/scripts/front.ts")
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
type Row = { name: string; port?: number; awake: boolean }
const rowsAt = async (list: number) => (await (await fetch(`http://127.0.0.1:${list}${FRONT_ROUTE}/sessions`)).json()) as { sessions: Row[]; front: number }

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
    const listed = async () => (await rowsAt(port)).sessions
    const own = (await listed())[0]?.port ?? 0
    const at = `http://127.0.0.1:${own}`

    expect(own).toBeGreaterThan(0)
    expect(opened.stdout).toContain(`page: ${at}/  ${saidName(name)}, a new address`)
    expect(await rowsAt(port)).toMatchObject({ sessions: [{ name, awake: true }], front: port })

    // The session's page and its views at the root of its own port, framed by no other origin, its files named as built.
    const page = await fetch(`${at}/`, { headers: { accept: "text/html" } })
    const html = await page.text()

    expect(page.headers.get("content-security-policy")).toBe("frame-ancestors 'self'")
    expect(html).toContain(`src="/_/`)
    expect(html).not.toContain("babavoss:mount")
    // Pre-gzipped session scripts pass through the front door compressed when the browser accepts gzip.
    const script = /src="(\/_\/[^"]+\.js)"/.exec(html)?.[1]

    expect(script).toBeDefined()
    const compressed = await new Promise<{ status: number; encoding: string | undefined; body: Buffer }>((done, fail) => {
      httpGet(`${at}${script}`, { headers: { "accept-encoding": "gzip" } }, (res) => {
        const chunks: Buffer[] = []

        res.on("data", (chunk: Buffer) => chunks.push(chunk))
        res.on("end", () => done({ status: res.statusCode ?? 0, encoding: res.headers["content-encoding"], body: Buffer.concat(chunks) }))
        res.on("error", fail)
      }).on("error", fail)
    })

    expect(compressed.status).toBe(200)
    expect(compressed.encoding).toBe("gzip")
    expect(gunzipSync(compressed.body).length).toBeGreaterThan(compressed.body.length)
    expect(await (await fetch(`${at}/`, { headers: { accept: "application/json" } })).json()).toMatchObject({ tabs: [] })
    expect((await fetch(`${at}/_/settings.json`)).status).toBe(200)
    // At the list's port, `/_/` is the sessions' page's own, and a baba's path is no session's.
    expect((await fetch(`${origin}/_/settings.json`)).status).toBe(200)
    expect((await fetch(`${origin}/_s/canvas/`, { headers: { accept: "application/json" } })).status).toBe(404)
    expect((await fetch(`${origin}/no-such-session/`, { headers: { accept: "application/json" } })).status).toBe(404)
    // The rail's menu asks for the sessions at its own origin.
    expect(await (await fetch(`${at}${FRONT_ROUTE}/sessions`)).json()).toMatchObject({ sessions: [{ name, port: own }], front: port })

    // The door's rules hold here: another host or another origin is refused, and a call carries no token of the agent's: a
    // browser's text read is shut, and a program's, by the address alone, is read.
    expect((await fetch(`${at}/`, { headers: { host: "evil.example" } })).status).toBe(403)
    expect((await fetch(`${at}/`, { headers: { host: `evil.example:${own}` } })).status).toBe(403)
    const elsewhere = { origin: "http://evil.example", "content-type": "application/json" }

    expect((await fetch(`${at}/`, { method: "POST", headers: elsewhere, body: "{}" })).status).toBe(403)
    expect((await fetch(`${at}/`, { headers: { accept: "text/plain", "sec-fetch-site": "same-origin" } })).status).toBe(401)
    expect((await fetch(`${at}/`, { headers: { accept: "text/plain" } })).status).toBe(200)

    // One address per port: a tab opened at another name of it is sent to the one; anything else asked there is refused.
    const named = await fetch(`${at}/tabs/1?x=1`, { headers: { ...NAVIGATION, host: `localhost:${own}` }, redirect: "manual" })

    expect([named.status, named.headers.get("location")]).toEqual([302, `${at}/tabs/1?x=1`])
    expect((await fetch(`${at}/`, { headers: { ...NAVIGATION, host: `[::1]:${own}` }, redirect: "manual" })).status).toBe(302)
    expect((await fetch(`${at}/`, { headers: { accept: "application/json", host: `localhost:${own}` } })).status).toBe(403)

    // The front door's own page lists the sessions.
    const listing = await fetch(`${origin}/`, { headers: { accept: "text/html" } })
    const index = await listing.text()

    expect(listing.headers.get("content-security-policy")).toBe("frame-ancestors 'self'")
    expect(index).toContain(`<meta name="babavoss:front" content="${VERSION}">`)
    expect(index).toContain(`src="/_/`)

    // Asleep: what a page asks by itself is told so and wakes nothing; opening the page wakes it.
    expect(baba(["sleep"]).status).toBe(0)
    await poll(async () => (await listed())[0]?.awake).toBe(false)

    const asked = await fetch(`${at}/`, { headers: { accept: "text/html" } })

    expect(asked.status).toBe(503)
    expect(await asked.json()).toMatchObject({ asleep: true })
    expect((await fetch(`${at}/`, { headers: { accept: "text/event-stream" } })).status).toBe(503)
    expect((await listed())[0]?.awake).toBe(false)

    // An old address, asleep: a navigation is sent to the session's port with its path and query and wakes nothing itself;
    // a page's stream there is told to load again.
    const old = await fetch(`${origin}/${name}/files/src?x=1`, { headers: NAVIGATION, redirect: "manual" })

    expect([old.status, old.headers.get("location"), old.headers.get("cache-control")]).toEqual([302, `${at}/files/src?x=1`, "no-store"])
    expect((await listed())[0]?.awake).toBe(false)

    const stream = await fetch(`${origin}/${name}/`, { headers: { accept: "text/event-stream" } })

    expect([stream.status, await stream.text()]).toEqual([200, "event: page\ndata: {}\n\n"])
    expect(await (await fetch(`${origin}/${name}/`, { headers: { accept: "application/json" } })).json()).toMatchObject({ page: `${at}/` })

    const woken = await fetch(`${at}/`, { headers: NAVIGATION })

    expect(woken.status).toBe(200)
    expect(await woken.text()).toContain(`src="/_/`)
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

    expect(opened.stdout).toContain(`page: http://127.0.0.1:${port}/  ${saidName(offeredName("no-front"))}, a new address`)
  } finally {
    baba(["sleep"])
    rmSync(root, { recursive: true, force: true })
  }
}, 30_000)

test("each session has a port of its own, kept across a new front door, never another's, and moved where another process holds it", async () => {
  const { root, env } = homeOf("ports")
  const baba = (session: string, args: string[]) => run(["--session", session, ...args], root, env)
  const squatter = createServer()

  try {
    expect(baba("ports-a", ["/"]).status).toBe(0)
    expect(baba("ports-b", ["/"]).status).toBe(0)

    const first = front(env)
    const ports = async (list: number) => Object.fromEntries((await rowsAt(list)).sessions.map((row) => [row.name, row.port ?? 0]))
    const was = await ports(first.port)
    const [a, b] = [was[offeredName("ports-a")]!, was[offeredName("ports-b")]!]

    // A home not the person's takes the ports the system gives, never one of the range the person's own sessions are given.
    const outside = (p: number) => p > 0 && (p < FIRST_PORT || p > LAST_PORT)

    expect([outside(a), outside(b)]).toEqual([true, true])
    expect(a).not.toBe(b)

    // One session's page cannot ask another's: another port is another origin, and the browser says same-site.
    const across = await fetch(`http://127.0.0.1:${b}/`, {
      headers: { accept: "application/json", origin: `http://127.0.0.1:${a}`, "sec-fetch-site": "same-site", "sec-fetch-mode": "cors" },
    })

    expect(across.status).toBe(403)

    // A new front door holds each session at the port it had; one that another process took meanwhile moves on, never back.
    process.kill(first.pid, "SIGTERM")
    await poll(() => alive(first.pid)).toBe(false)
    await new Promise<void>((done) => squatter.listen(a, "127.0.0.1", done))

    const again = baba("ports-a", ["/"])

    expect(again.status, again.stderr).toBe(0)
    expect(again.stdout).toContain(`the old address http://127.0.0.1:${a}/ is held by another process`)

    const now = await ports(front(env).port)
    const moved = now[offeredName("ports-a")]!

    expect(now[offeredName("ports-b")]).toBe(b)
    expect(outside(moved)).toBe(true)
    expect([a, b]).not.toContain(moved)
    expect(again.stdout).toContain(`page: http://127.0.0.1:${moved}/`)
    expect(readFileSync(join(env.BABAVOSS_HOME!, "ports", String(a)), "utf8")).toBe("ports-a")

    // The next session is given a port no session had.
    expect(baba("ports-c", ["/"]).status).toBe(0)

    const c = (await ports(front(env).port))[offeredName("ports-c")]!

    expect(outside(c)).toBe(true)
    expect([a, b, moved]).not.toContain(c)
  } finally {
    squatter.close()
    for (const session of ["ports-a", "ports-b", "ports-c"]) baba(session, ["sleep"])

    const left = findFront(env)

    if (left) process.kill(left.pid, "SIGTERM")
    rmSync(root, { recursive: true, force: true })
  }
}, 60_000)

test("in the person's range a port is drawn, kept once bound, clears a worker left there, proves itself to each page, and is routed by id", async () => {
  const { root, env } = homeOf("range")
  // The door runs in this process, so a command is awaited, never run synchronously, which would stop the door it asks.
  const baba = (session: string, args: string[]) =>
    new Promise<{ status: number | null }>((done) => {
      const child = spawn(process.execPath, [join(checkout, "bin/baba.ts"), "--session", session, ...args], { cwd: root, env, stdio: "ignore" })

      child.once("exit", (status) => done({ status }))
    })
  const lines: string[] = []
  const warned: string[] = []
  const warn = (warning: Error) => void warned.push(warning.message)
  const draw = () => 0.9
  const squat = (port: number) => {
    const server = createServer()

    return new Promise<ReturnType<typeof createServer>>((done) => {
      server.once("error", () => done(server))
      server.listen(port, "127.0.0.1", () => done(server))
    })
  }
  const start = () => startFront({ env, ranged: true, random: draw, log: (line) => void lines.push(line), exit: () => {} })
  const busy = drawPort(undefined, env, draw)!
  const squatters = [await squat(busy)]
  let door = await start()

  process.on("warning", warn)
  try {
    expect(door).toBeDefined()
    expect((await baba("range-a", ["/"])).status).toBe(0)

    const a = portOf("range-a", env)!
    const at = `http://127.0.0.1:${a}`

    // k29, k25: drawn from the range, not the next; the port that would not bind is skipped and never spent.
    expect(a).toBeGreaterThanOrEqual(FIRST_PORT)
    expect(a).toBeLessThanOrEqual(LAST_PORT)
    expect(a).not.toBe(busy)
    expect(existsSync(join(env.BABAVOSS_HOME!, "ports", String(busy)))).toBe(false)

    // k37, k35: a worker's script is refused at every port, always, and clears the origin; no other answer clears it,
    // however many pages were loaded there first, by whom.
    const page = await fetch(`${at}/`, { headers: NAVIGATION })
    const html = await page.text()

    expect([page.status, page.headers.get("clear-site-data"), page.headers.get("cache-control")]).toEqual([200, null, "no-store"])
    expect((await fetch(`${at}/`, { headers: { accept: "application/json" } })).headers.get("clear-site-data")).toBeNull()
    for (const worker of [{ "service-worker": "script" }, { "sec-fetch-dest": "serviceworker", "sec-fetch-site": "same-origin" }] as Record<string, string>[]) {
      for (const where of [`${at}/sw.js`, `http://127.0.0.1:${door!.port}/sw.js`]) {
        const refused = await fetch(where, { headers: worker })

        expect([refused.status, refused.headers.get("clear-site-data")]).toEqual([404, CLEAR])
      }
    }

    // k38: each page is given an id of its own and a key derived from it; the door proves itself over a nonce with it.
    const homeKey = () => Buffer.from(readFileSync(join(env.BABAVOSS_HOME!, "front.key"), "utf8"), "hex")
    const given = (text: string) => new RegExp(`<meta name="${PROOF_META}" content="(\\w+) (\\w+)">`).exec(text)!.slice(1) as [string, string]
    const [id, key] = given(html)
    const nonce = "a-nonce-of-the-pages-own"

    expect(key).toBe(pageKey(homeKey(), a, id))
    expect(await (await fetch(`${at}${PROOF_PATH}?id=${id}&nonce=${nonce}`)).json()).toEqual({ proof: proof(key, nonce) })
    expect((await fetch(`${at}${PROOF_PATH}?id=${id}&nonce=short`)).status).toBe(400)
    expect((await fetch(`${at}${PROOF_PATH}?nonce=${nonce}`)).status).toBe(400)
    // A process that loads the page gets an id and key of its own, never the open tab's.
    expect(given(await (await fetch(`${at}/`, { headers: NAVIGATION })).text())[0]).not.toBe(id)
    // The door at another port, asked for the tab's id, proves nothing a squatter at the tab's port could pass on.
    expect(await (await fetch(`http://127.0.0.1:${door!.port}${PROOF_PATH}?id=${id}&nonce=${nonce}`)).json()).not.toEqual({ proof: proof(key, nonce) })

    // k31: a port is the session's it was given to, by id: a name that comes to name another session does not move it.
    expect((await baba("range-b", ["/"])).status).toBe(0)
    expect((await baba("range-b", ["sleep"])).status).toBe(0)
    writeFileSync(join(env.BABAVOSS_HOME!, "names", offeredName("range-a")), "range-b")
    expect((await fetch(`${at}/`, { headers: { accept: "application/json" } })).status).toBe(200)
    writeFileSync(join(env.BABAVOSS_HOME!, "names", offeredName("range-a")), "range-a")

    // k26: a new door that finds a session's port held tries it again for a while and piles up no listeners as it does.
    await door!.close()
    // The old door's port goes as its listener closes: the squatter tries until it holds it.
    await poll(async () => {
      const server = await squat(a)

      if (server.listening) squatters.push(server)

      return server.listening
    }).toBe(true)
    door = await start()

    const moved = portOf("range-a", env)!

    expect(moved, lines.join("\n")).not.toBe(a)
    expect(lines.some((line) => line.includes(`${a} of ${offeredName("range-a")} is held by another process`))).toBe(true)
    expect(warned.filter((line) => line.includes("listeners"))).toEqual([])
    // The key is the home's and nothing is kept in memory: the new door proves itself to a page the old one gave a key.
    const b = portOf("range-b", env)!

    expect(await (await fetch(`http://127.0.0.1:${b}${PROOF_PATH}?id=${id}&nonce=${nonce}`)).json()).toEqual({ proof: proof(pageKey(homeKey(), b, id), nonce) })
  } finally {
    process.off("warning", warn)
    for (const session of ["range-a", "range-b"]) await baba(session, ["sleep"])
    await door?.close()
    for (const server of squatters) server.close()
    rmSync(root, { recursive: true, force: true })
  }
}, 60_000)

test("makes the home's key anew where its file holds no whole key, written whole, and keeps a whole one (k33)", async () => {
  const { root, env } = homeOf("key")
  const file = join(env.BABAVOSS_HOME!, "front.key")
  const lines: string[] = []
  const start = () => startFront({ env, log: (line) => void lines.push(line), exit: () => {} })

  try {
    mkdirSync(env.BABAVOSS_HOME!, { recursive: true })
    for (const left of ["", "not hex at all", "ab".repeat(16)]) {
      writeFileSync(file, left)

      const door = await start()
      const made = readFileSync(file, "utf8")

      await door!.close()
      expect(made).toMatch(/^[0-9a-f]{64}$/)
      expect(statSync(file).mode & 0o777).toBe(0o600)
      expect(lines.some((line) => line.includes("front.key held no whole key"))).toBe(true)
      lines.length = 0
    }

    const kept = readFileSync(file, "utf8")
    const door = await start()

    await door!.close()
    expect(readFileSync(file, "utf8")).toBe(kept)
    expect(readdirSync(env.BABAVOSS_HOME!).filter((name) => name.endsWith(".tmp"))).toEqual([])

    // A key file that cannot be read never keeps the door from starting (k42): it says which file, and goes on.
    rmSync(file)
    mkdirSync(file)
    lines.length = 0

    const keyless = await start()

    await keyless!.close()
    expect(lines.some((line) => line.includes("front.key cannot be read (EISDIR)"))).toBe(true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}, 30_000)
