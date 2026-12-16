// The front door: the one resident process a machine through which the person reaches every session. It lists the
// sessions at its own port, and holds a port of each session's own, `http://127.0.0.1:PORT/`, awake or asleep: what arrives
// there goes to that session's runtime, woken when the person opens the page or an agent calls at it by that address. It
// holds no surface state, and the session's own agent never goes through it.
// At the list's port:
//   GET  /                    text/html         the sessions, as a page
//   *    /NAME/…                                an old address: a navigation is sent on to the session's own port, a
//                                               stream told `event: page` so its page loads again and is sent on
//   GET  /_/…                                   the files of the sessions' page
// At every port:
//   GET  /_front/sessions     application/json  the sessions: name, project, port, awake, last active; and the list's port
//   POST /_front/hold         with its token: holds the port of the session `name`, given now where it has none
//   POST /_front/stop         with its token: it ends, for a newer one to take its place
//   GET  /_front/proof?id&nonce  application/json  the proof over the nonce with the key of the page `id` at this port, as
//                                               the page was given it
// At a session's port, anything else: the session's runtime, the path as it is.
// At every port, a service worker's script is refused, and the origin's caches and storage cleared: baba registers none,
// so one there was left by another process that held the port.
// Only this machine's browser: the door's own rules of host, origin and site (runtime/door.ts) are kept here, where the
// browser's request arrives, with one address per port, and what is sent on carries no token: the person's, or an agent's
// by the address alone where no browser made it.
import { closeSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer, request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders, type Server, type ServerResponse } from "node:http"
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as sleep } from "node:timers/promises"
import type { OpenRoot } from "../../runtime/bv/bv.ts"
import { admitted, foreign, unbrowsed } from "../../runtime/door.ts"
import { FRONT_HEADER, FRONT_ROUTE, REPLACED_EXIT, frontFile, frontPort, personsHome, type Front, type Held } from "../../runtime/front.ts"
import { devMode } from "../../runtime/runtime.ts"
import {
  ACTOR_HEADER,
  Denied,
  ENDPOINT_FILE,
  PROBE_HEADER,
  SERVICE_HEADER,
  alive,
  findService,
  holdLock,
  serviceClient,
  type Endpoint,
} from "../../runtime/service.ts"
import { PROOF_META, PROOF_PATH, saidName } from "../../../core/session.ts"
import { SESSION_NAME, sessionOfName, sessions } from "../../runtime/state/names.ts"
import { FIRST_PORT, LAST_PORT, drawPort, keepPort, portOf } from "../../runtime/state/ports.ts"
import { sessionCwd } from "../../runtime/state/state.ts"
import { BodyTooLargeError, readBody } from "../../../core/surface/http.ts"
import { VERSION } from "../../runtime/update.ts"
import type { SessionRow } from "../ui/pages/sessions.ts"
import { shellUi } from "./hosting.ts"

export type FrontOptions = {
  env?: NodeJS.ProcessEnv
  log?: (line: string) => void
  /** How the process ends, with its exit code; for specs. */
  exit?: (code: number) => void
  /** How often it looks whether it is still this home's front door, where not every LOOK_MS or as BABAVOSS_LOOK_MS says, in ms; for specs. */
  lookMs?: number
  /** Whether sessions are given ports from the range, as only the person's own home is; for specs, in a home of their own. */
  ranged?: boolean
  /** How a port of the range is drawn; for specs. */
  random?: () => number
}

export const LOOK_MS = 3000
/** How long a session's port that another process holds is tried again, as a front door that leaves lets its ports go. */
export const HELD_MS = 2000
/** The one hostname the door answers to, so that each port is one address and one origin. */
const ONE: ReadonlySet<string> = new Set(["127.0.0.1"])
/** What the door adds to every page it sends: no page of another origin, another session's port among them, frames it. */
const FRAMED = { "content-security-policy": "frame-ancestors 'self'" }
/** What the answer to a service worker's script carries: what another process left at the port's origin goes. */
export const CLEAR = '"cache", "storage"'
/** The length of the home's key, in bytes; a key file that holds less, or not hex, is made anew. */
const KEY_BYTES = 32
/** What is the front door's or the browser's own to say, never sent on to a runtime or back from one. */
const NOT_SENT = new Set([
  "host",
  "origin",
  "referer",
  "connection",
  "keep-alive",
  "content-length",
  "transfer-encoding",
  SERVICE_HEADER,
  ACTOR_HEADER,
  PROBE_HEADER,
  FRONT_HEADER,
])
const NOT_RETURNED = new Set(["connection", "keep-alive", "content-length", "transfer-encoding", SERVICE_HEADER])

/**
 * Where a request is for: the front door's own page or paths, the session of the port it came in on, an old address that
 * names a session, with what follows its name, or a path at the list's root that names none.
 */
export type Routed =
  | { to: "index" }
  | { to: "front"; path: string }
  | { to: "session"; name: string }
  | { to: "moved"; name: string; rest: string }
  | { to: "ui"; path: string }
  | { to: "nothing" }

/** Where `url` is for, at the port of the session `held`, or at the list's port where none is given. */
export function routed(url: string, held?: string): Routed {
  const parsed = new URL(url, "http://127.0.0.1")
  const path = parsed.pathname

  if (path === FRONT_ROUTE || path.startsWith(`${FRONT_ROUTE}/`)) return { to: "front", path: path.slice(FRONT_ROUTE.length) || "/" }
  if (held) return { to: "session", name: held }
  if (path === "/") return { to: "index" }
  if (path.startsWith("/_/")) return { to: "ui", path }

  const name = path.split("/")[1]!

  return SESSION_NAME.test(name) ? { to: "moved", name, rest: (path.slice(name.length + 1) || "/") + parsed.search } : { to: "nothing" }
}

/**
 * Whether the person asks for the page itself: a navigation of the tab, which wakes a sleeping session. What a page asks
 * by itself, a stream that reconnects or a look whether its runtime is back, never does.
 */
export const opens = (req: Pick<IncomingMessage, "method" | "headers">): boolean =>
  req.method === "GET" && req.headers["sec-fetch-mode"] === "navigate" && req.headers["sec-fetch-dest"] === "document"

const home = (env: NodeJS.ProcessEnv) => env.BABAVOSS_HOME ?? join(homedir(), ".baba")
/** The session's entry as this front door has it, for a session whose own was moved by an update. */
const ENTRY = fileURLToPath(new URL("../scripts/open.ts", import.meta.url))
const registry = (id: string, env: NodeJS.ProcessEnv): OpenRoot | undefined => {
  try {
    const root = (JSON.parse(readFileSync(join(home(env), "sessions", id, "open.json"), "utf8")) as Record<string, OpenRoot>).baba

    return root && !existsSync(root.entry) ? { ...root, entry: ENTRY } : root
  } catch {
    return undefined
  }
}

/** The sessions of this home that were opened, each with what the person tells them apart by. */
export function listed(env: NodeJS.ProcessEnv = process.env): SessionRow[] {
  return sessions(env).flatMap(({ id, name }) => {
    const root = registry(id, env)

    if (!root) return []

    const directory = sessionCwd(root.state) ?? root.directory
    let awake = false
    let active = 0

    try {
      const endpoint = JSON.parse(readFileSync(join(root.state, ENDPOINT_FILE), "utf8")) as Endpoint

      awake = !endpoint.closing && alive(endpoint.pid)
    } catch {}
    for (const file of ["service.log", "shell.json", "gens.json", "session.json"]) {
      active = Math.max(active, statSync(join(root.state, file), { throwIfNoEntry: false })?.mtimeMs ?? 0)
    }

    const port = portOf(id, env)

    return [
      { name, said: saidName(name), ...(directory && { project: basename(directory), directory }), ...(port && { port }), awake, active: Math.round(active) },
    ]
  })
}

/**
 * The home's key, kept beside its front door's file, so a door that takes another's place proves the same. Written whole,
 * to a file of its own first, so it is never read half written; one not of the full length is made anew, never used.
 * Where the file cannot be read or written, the door still starts: it proves itself with a key it holds in memory alone.
 */
function homeKey(env: NodeJS.ProcessEnv, log: (line: string) => void): Buffer {
  const file = join(home(env), "front.key")
  const key = randomBytes(KEY_BYTES)
  const temporary = `${file}.${randomUUID()}.tmp`
  const unkept = (did: string, error: unknown) =>
    log(`front.key cannot be ${did} (${(error as NodeJS.ErrnoException).code ?? error}): this door proves itself with a key of its own, so a page open across its start shows its address as held until it loads again`)
  let kept: string | undefined

  try {
    kept = readFileSync(file, "utf8").trim()
    if (new RegExp(`^[0-9a-f]{${KEY_BYTES * 2}}$`).test(kept)) return Buffer.from(kept, "hex")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return unkept("read", error), key
  }

  try {
    writeFileSync(temporary, key.toString("hex"), { mode: 0o600 })
    renameSync(temporary, file)
    log(kept !== undefined ? "front.key held no whole key: a new one is made, so a page that was open shows its address as held until it loads again" : "front.key is made")
  } catch (error) {
    rmSync(temporary, { force: true })
    unkept("written", error)
  }

  return key
}

/** What a page's id and a nonce are: letters a URL carries as they are. */
const TOKEN = /^[\w-]{16,128}$/
/**
 * The key of the page `id` at `port`, which the page is given as it loads and the door derives again to prove itself: a
 * process that loads a page gets its own, never an open tab's, and the proof of one port is never that of another.
 */
export const pageKey = (key: Buffer, port: number, id: string): string => createHmac("sha256", key).update(`${port}/${id}`).digest("hex")
/** The proof over `nonce` with a page's key, as the page checks it. */
export const proof = (key: string, nonce: string): string => createHmac("sha256", key).update(nonce).digest("hex")

const same = (given: unknown, secret: string) => {
  if (typeof given !== "string") return false

  const a = Buffer.from(given)
  const b = Buffer.from(secret)

  return a.length === b.length && timingSafeEqual(a, b)
}
const json = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  res.end(JSON.stringify(value))
}
const wantsHtml = (req: IncomingMessage) => req.method === "GET" && (req.headers.accept ?? "").includes("text/html")

/**
 * Starts this home's front door, or returns undefined where another process is it already, or the home has none. It asks
 * for the home's port and takes any free one where that is taken, which its file then says.
 */
export async function startFront(options: FrontOptions = {}): Promise<{ port: number; token: string; close(): Promise<void> } | undefined> {
  const env = options.env ?? process.env
  const write = options.log ?? ((line: string) => console.error(line))
  const log = (line: string) => write(`${new Date().toISOString()} ${line}`)
  const exit = options.exit ?? ((code: number) => process.exit(code))
  const asked = frontPort(env)

  if (asked === undefined) return undefined
  mkdirSync(home(env), { recursive: true, mode: 0o700 })

  let lock: number | undefined

  try {
    lock = holdLock(join(home(env), "front.lock"))
  } catch (error) {
    if (!(error instanceof Denied)) throw error
    log(`the front door needs a file lock here: ${error.message}`)

    return undefined
  }
  if (lock === undefined) return undefined

  const token = randomUUID()
  const key = homeKey(env, log)
  const endpoints = new Map<string, Endpoint>()
  let port = 0
  /** Whether sessions are given ports from the range: only in the person's own home, its door at the port it asked for. */
  let ranged = false
  /** Each session's port the door holds, and the session it is the port of. */
  const held = new Map<number, { id: string; name: string }>()
  const servers = new Map<number, Server>()
  const holding = new Map<string, Promise<Held>>()
  /** The port each moved session was at, until a command is told so. */
  const moves = new Map<string, number>()

  const answer = (req: IncomingMessage, res: ServerResponse) => {
    void handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) {
        const status = error instanceof BodyTooLargeError ? 413 : 502

        json(res, status, { error: error instanceof Error ? error.message : String(error) })
      } else if (!res.writableEnded) res.end()
    })
  }
  const server = createServer(answer)
  const ui = shellUi(new URL("../ui/", import.meta.url), { follow: devMode(undefined, env) })
  let hosted: ReturnType<typeof ui> | undefined
  const hostUi = () => (hosted ??= ui(server))

  const said = (res: ServerResponse, status: number, title: string, line: string) => {
    const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

    res.writeHead(status, { "content-type": "text/html", "cache-control": "no-store", ...FRAMED })
    res.end(
      `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>${escaped(title)}</title>` +
        `<body style="font:15px/1.5 system-ui;max-width:36rem;margin:18vh auto;padding:0 1.5rem"><h1 style="font-size:1.1rem">${escaped(title)}</h1>` +
        `<p>${escaped(line)}</p><p><a href="http://127.0.0.1:${port}/">All sessions</a></p>`
    )
  }

  /** Sends the request on to the session's runtime as it came, and its answer back as it is given, compressed or streamed. */
  const send = (endpoint: Endpoint, req: IncomingMessage, res: ServerResponse, given: Buffer | undefined): Promise<void> =>
    new Promise<void>((done, fail) => {
      const dest = req.headers["sec-fetch-dest"]
      const injecting = dest === "document" || dest === "iframe"
      const headers: OutgoingHttpHeaders = {}

      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value !== "string" || NOT_SENT.has(name)) continue
        if (injecting && name === "accept-encoding") continue
        headers[name] = value
      }
      if (given) headers["content-length"] = String(given.length)

      let aborted = false
      const upstream = httpRequest(
        { host: "127.0.0.1", port: endpoint.port, path: req.url ?? "/", method: req.method ?? "GET", headers },
        (upstreamRes) => {
          const back: OutgoingHttpHeaders = {}

          for (const [name, value] of Object.entries(upstreamRes.headers)) {
            if (value !== undefined && !NOT_RETURNED.has(name)) back[name] = value
          }
          // A document the page loads is given an id and its key, and kept out of every cache, so no later holder of the port reads it.
          const contentType = typeof back["content-type"] === "string" ? back["content-type"] : ""

          if (injecting && contentType.startsWith("text/html")) {
            const chunks: Buffer[] = []

            upstreamRes.on("data", (chunk: Buffer) => chunks.push(chunk))
            upstreamRes.on("end", () => {
              if (aborted) return done()

              const id = randomBytes(16).toString("hex")
              const givenKey = `${id} ${pageKey(key, req.socket.localPort ?? 0, id)}`
              const html = Buffer.concat(chunks).toString("utf8").replace("</head>", `<meta name="${PROOF_META}" content="${givenKey}"></head>`)

              res.writeHead(upstreamRes.statusCode ?? 200, { ...back, "cache-control": "no-store", ...FRAMED })
              res.end(html)
              done()
            })
            upstreamRes.on("error", (error) => (aborted ? done() : fail(error)))

            return
          }
          res.writeHead(upstreamRes.statusCode ?? 200, { ...back, ...FRAMED })
          res.flushHeaders()
          upstreamRes.on("data", (chunk: Buffer) => {
            if (!aborted && !res.writableEnded) res.write(chunk)
          })
          upstreamRes.on("end", () => {
            if (!res.writableEnded) res.end()
            done()
          })
          upstreamRes.on("error", (error) => (aborted ? done() : fail(error)))
        }
      )
      const closed = () => {
        if (!res.writableEnded) {
          aborted = true
          upstream.destroy()
          done()
        }
      }

      res.once("close", closed)
      upstream.on("error", (error) => {
        res.off("close", closed)
        if (aborted) done()
        else fail(error)
      })
      upstream.on("close", () => res.off("close", closed))
      if (given) upstream.end(given)
      else upstream.end()
    })

  /** The request, sent to the session `id`, named `name`: its runtime where it is up, woken where the person opens its address. */
  const session = async (id: string, name: string, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const root = registry(id, env)

    if (!root) {
      if (!wantsHtml(req)) return json(res, 404, { error: `no session named ${name}` })

      return said(res, 404, "No such session", `No session on this machine is named ${name}.`)
    }

    const asleep = () => json(res, 503, { error: `${name} is asleep; it wakes when its page is opened or the agent next works with it`, asleep: true })
    const reach = async (): Promise<Endpoint | undefined> => {
      const up = await findService(root.state)

      // An agent that reaches the session by its address wakes it, as the session's own agent's command does.
      const agent = unbrowsed(req) && (req.headers.accept ?? "").includes("text/plain")

      if (up || !(opens(req) || agent)) return up
      log(`${name} is woken: ${agent ? "an agent called at" : "the person opened"} its address`)

      return serviceClient(root.state, id, root.entry, env, { ...(root.command && { command: root.command }), cwd: root.directory, name: "baba" }).ready()
    }
    const known = endpoints.get(id)
    const given = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req)

    // The runtime it last reached is tried as it was: one that is gone refuses at once, and is looked for again.
    if (known) {
      try {
        return await send(known, req, res, given)
      } catch (error) {
        endpoints.delete(id)
        if (res.headersSent) throw error
      }
    }

    let endpoint: Endpoint | undefined

    try {
      endpoint = await reach()
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)

      log(`${name} did not wake: ${why}`)

      return wantsHtml(req) ? said(res, 502, `${saidName(name)} did not wake`, why) : json(res, 502, { error: why })
    }
    if (!endpoint) return asleep()
    endpoints.set(id, endpoint)

    return send(endpoint, req, res, given)
  }

  /** Listens at `on` for the door, tried again for HELD_MS where `patient` and another holds it; false where it stays taken. */
  const bind = async (on: number, patient: boolean): Promise<boolean> => {
    const listener = createServer(answer)

    for (const until = Date.now() + (patient ? HELD_MS : 0); ; await sleep(100)) {
      const failed = await listen(listener, on)

      if (!failed) {
        servers.set(on, listener)

        return true
      }
      if (failed.code !== "EADDRINUSE") throw failed
      if (Date.now() >= until) return false
    }
  }
  /** Lets a port it bound go. */
  const release = async (on: number) => {
    const listener = servers.get(on)

    servers.delete(on)
    if (listener) await new Promise((done) => listener.close(done))
  }
  /** Holds the session's port: the one it has, else a new one, where another process holds it or it has none. */
  const take = async (id: string, name: string): Promise<Held> => {
    const was = portOf(id, env)

    if (was !== undefined && (await bind(was, true))) {
      held.set(was, { id, name })

      return { port: was }
    }

    const tried = new Set<number>()

    for (;;) {
      const next = ranged ? await drawn(id, tried) : await given(id)

      if (next === undefined) continue
      held.set(next, { id, name })
      if (was !== undefined) {
        moves.set(id, was)
        log(`${was} of ${name} is held by another process; ${name} is at ${next} now`)
      }

      return { port: next }
    }
  }
  /**
   * A port of the range drawn at random and bound, then kept as the session's; undefined where another holds it or a claim
   * at the same time kept it, so it is drawn again. Throws where the range has none left.
   */
  const drawn = async (id: string, tried: Set<number>): Promise<number | undefined> => {
    const next = drawPort((p) => p !== port && !servers.has(p) && !tried.has(p), env, options.random)

    if (next === undefined) throw new Error(`no port from ${FIRST_PORT} to ${LAST_PORT} is free that no session of this home was given`)
    tried.add(next)
    if (!(await bind(next, false))) return undefined
    if (keepPort(id, next, env)) return next

    return void (await release(next))
  }
  /** A port the system gives, kept as the session's; undefined where this home gave it to a session before. */
  const given = async (id: string): Promise<number | undefined> => {
    const listener = createServer(answer)
    const failed = await listen(listener, 0)

    if (failed) throw failed

    const on = (listener.address() as { port: number }).port

    if (!keepPort(id, on, env)) return void (await new Promise((done) => listener.close(done)))
    servers.set(on, listener)

    return on
  }
  const hold = (id: string, name: string): Promise<Held> => {
    const known = holding.get(id)

    if (known) return known

    const taking = take(id, name)

    holding.set(id, taking)
    taking.catch(() => holding.delete(id))

    return taking
  }

  /** An old address, `/NAME/REST` at the list's port: the person's tab is sent on to the session's own port. */
  const moved = async (name: string, rest: string, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const id = sessionOfName(name, env)

    if (!id || !registry(id, env)) {
      if (!wantsHtml(req)) return json(res, 404, { error: `no session named ${name}` })

      return said(res, 404, "No such session", `No session on this machine is named ${name}.`)
    }

    let page: string

    try {
      page = `http://127.0.0.1:${(await hold(id, name)).port}${rest}`
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)

      return wantsHtml(req) ? said(res, 502, `${saidName(name)} has no address`, why) : json(res, 502, { error: why })
    }
    if (opens(req)) {
      res.writeHead(302, { location: page, "cache-control": "no-store" })

      return void res.end()
    }
    // A page open at the old address loads again, by its stream's word, and is sent on as a navigation is.
    if ((req.headers.accept ?? "").includes("text/event-stream")) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" })

      return void res.end("event: page\ndata: {}\n\n")
    }

    return json(res, 404, { error: `${name} is at its own address now`, page })
  }

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const local = req.socket.localPort ?? 0
    const own = local === port ? undefined : held.get(local)

    if (local !== port && !own) return json(res, 404, { error: "nothing here" })

    const at = routed(req.url ?? "/", own?.name)

    if (at.to === "front" && req.method === "POST" && same(req.headers[FRONT_HEADER], token)) {
      if (at.path === "/stop") {
        res.once("finish", () => void close().then(() => exit(REPLACED_EXIT)))
        log("asked to leave, for a newer front door to take its place")

        return json(res, 200, { stopped: true })
      }
      if (at.path === "/hold") {
        const name = (JSON.parse((await readBody(req)).toString("utf8") || "{}") as { name?: unknown }).name
        const id = typeof name === "string" ? sessionOfName(name, env) : undefined

        if (!id || typeof name !== "string") return json(res, 404, { error: `no session named ${String(name)}` })

        const given = await hold(id, name)
        const was = moves.get(id)

        moves.delete(id)

        return json(res, 200, { port: given.port, ...(was !== undefined && { moved: was }) })
      }
    }

    // One address per port: a tab opened at another name of this port is sent to the one, which is its only origin.
    const other = /^(localhost|\[::1\]):(\d+)$/.exec(req.headers.host ?? "")

    if (opens(req) && other?.[2] === String(local)) {
      res.writeHead(302, { location: `http://127.0.0.1:${local}${req.url ?? "/"}`, "cache-control": "no-store" })

      return void res.end()
    }
    if (!admitted(req, local, ONE)) return json(res, 403, { error: "not this machine's client" })
    if (foreign(req)) return json(res, 403, { error: "not this page's request: another site started it" })
    // A browser asks for a worker's script itself, as it registers one and as it looks for its update, which the worker
    // cannot answer: baba registers none, so the one asked for is foreign, and goes with all else left at the origin.
    if (req.headers["service-worker"] === "script" || req.headers["sec-fetch-dest"] === "serviceworker") {
      res.writeHead(404, { "content-type": "application/json", "cache-control": "no-store", "clear-site-data": CLEAR })

      return void res.end(JSON.stringify({ error: "baba registers no service worker" }))
    }
    if (at.to === "session") return session(own!.id, own!.name, req, res)
    if (at.to === "moved") return moved(at.name, at.rest, req, res)
    if (at.to === "ui") return (await hostUi()).assets(req, res, () => json(res, 404, { error: `nothing at ${at.path}` }))
    if (at.to === "index") {
      if (!wantsHtml(req)) return json(res, 200, { sessions: listed(env) })

      const html = await (await hostUi()).page("/")

      if (html === undefined) return said(res, 500, "Baba Voss", "The page of the sessions could not be built.")
      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store", ...FRAMED })

      const metas = `<meta name="babavoss:front" content="${VERSION}">`

      return void res.end(html.replace("</head>", `${metas}</head>`))
    }
    if (at.to === "front") {
      if (at.path === "/sessions" && req.method === "GET") return json(res, 200, { sessions: listed(env), front: port })
      if (at.path === "/health" && req.method === "GET") return json(res, 200, { version: VERSION })
      if (`${FRONT_ROUTE}${at.path}` === PROOF_PATH && req.method === "GET") {
        const asked = new URL(req.url ?? "/", "http://127.0.0.1").searchParams
        const [id, nonce] = [asked.get("id") ?? "", asked.get("nonce") ?? ""]

        if (!TOKEN.test(id) || !TOKEN.test(nonce)) return json(res, 400, { error: "a proof needs a page's id and a nonce, each of 16 to 128 letters" })

        return json(res, 200, { proof: proof(pageKey(key, local, id), nonce) })
      }
    }

    return wantsHtml(req) ? said(res, 404, "Nothing here", "A session's page is at its own port, listed here.") : json(res, 404, { error: "nothing here" })
  }

  /** Listens at `on`; the error where it cannot. Each try takes its listeners off again, so tries never pile them up. */
  const listen = (listener: Server, on: number) =>
    new Promise<NodeJS.ErrnoException | undefined>((done) => {
      const failed = (error: NodeJS.ErrnoException) => {
        listener.off("listening", up)
        done(error)
      }
      const up = () => {
        listener.off("error", failed)
        done(undefined)
      }

      listener.once("error", failed)
      listener.once("listening", up)
      listener.listen(on, "127.0.0.1")
    })
  const taken = await listen(server, asked)
  const failed = taken && asked !== 0 ? await listen(server, 0) : taken

  if (failed) {
    log(`the front door has no port to listen on: ${failed.message}`)

    return undefined
  }
  port = (server.address() as { port: number }).port
  ranged = options.ranged ?? (personsHome(env) && asked !== 0 && port === asked)
  if (taken) log(`port ${asked} is taken (${taken.code ?? taken.message}); the front door answers at ${port} instead`)
  // Every session that was opened is at its port before the door names itself, so a command finds them held.
  await Promise.all(
    sessions(env)
      .filter(({ id }) => registry(id, env))
      .map(({ id, name }) => hold(id, name).catch((error: unknown) => log(`${name} has no port: ${error instanceof Error ? error.message : String(error)}`)))
  )

  const file = frontFile(env)
  const mine = () => {
    try {
      return (JSON.parse(readFileSync(file, "utf8")) as Front).token === token
    } catch {
      return false
    }
  }
  const named: Front = { port, pid: process.pid, version: VERSION, token, ...(env.BABAVOSS_SERVICE === "1" && { managed: true }) }
  const temporary = `${file}.${token}.tmp`

  writeFileSync(temporary, JSON.stringify(named), { mode: 0o600 })
  renameSync(temporary, file)
  log(`front door ${VERSION} on 127.0.0.1:${port}, for ${home(env)}${named.managed ? ", kept up by the service manager" : ""}`)

  let closing: Promise<void> | undefined
  const close = () =>
    (closing ??= (async () => {
      clearInterval(looking)
      if (mine()) rmSync(file, { force: true })
      if (hosted) await hosted.then((h) => h.close()).catch(() => {})

      const all = [server, ...servers.values()]
      const closed = Promise.all(all.map((listener) => new Promise<void>((done) => listener.close(() => done()))))

      for (const listener of all) listener.closeAllConnections()
      await closed
      // Its home is free for the next front door, in this process too.
      closeSync(lock!)
    })())
  // A home that is gone, or names another front door, is no longer this one's: it leaves.
  const looking = setInterval(() => {
    if (existsSync(home(env)) && mine()) return
    log("this home names no front door, or another: this one leaves")
    void close().then(() => exit(0))
  }, options.lookMs ?? (Number(env.BABAVOSS_LOOK_MS) || LOOK_MS))

  looking.unref()
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => void close().then(() => exit(0)))

  return { port, token, close }
}
