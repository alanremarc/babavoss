// The front door: the one resident process a machine through which the person reaches every session. It lists the
// sessions at its own port, and holds a port of each session's own, `http://127.0.0.1:PORT/`, awake or asleep: what arrives
// there goes to that session's runtime, woken when the person opens the page. It holds no surface state, and the agent
// never goes through it.
// At the list's port:
//   GET  /                    text/html         the sessions, as a page
//   *    /NAME/…                                an old address: a navigation is sent on to the session's own port, a
//                                               stream told `event: page` so its page loads again and is sent on
//   GET  /_/…                                   the files of the sessions' page
// At every port:
//   GET  /_front/sessions     application/json  the sessions: name, project, port, awake, last active; and the list's port
//   POST /_front/hold         with its token: holds the port of the session `name`, given now where it has none
//   POST /_front/stop         with its token: it ends, for a newer one to take its place
//   GET  /_front/proof?nonce  application/json  the proof over the nonce with the port's key, which a page it sent was given
// At a session's port, anything else: the session's runtime, the path as it is.
// A port it binds, at each start or claim, clears its origin's caches and storage until the first page loads there.
// Only this machine's browser: the door's own rules of host, origin and site (runtime/door.ts) are kept here, where the
// browser's request arrives, with one address per port, and what is sent on carries no token, so it is always the person's.
import { closeSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import type { OpenRoot } from "../../core/bv/bv.ts"
import { admitted, foreign } from "../../core/runtime/door.ts"
import { FRONT_HEADER, FRONT_ROUTE, REPLACED_EXIT, frontFile, frontPort, personsHome, type Front, type Held } from "../../core/runtime/front.ts"
import { devMode } from "../../core/runtime/runtime.ts"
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
} from "../../core/runtime/service.ts"
import { PROOF_META, PROOF_PATH, saidName } from "../../core/session.ts"
import { SESSION_NAME, sessionOfName, sessions } from "../../core/state/names.ts"
import { FIRST_PORT, LAST_PORT, drawPort, keepPort, portOf } from "../../core/state/ports.ts"
import { sessionCwd } from "../../core/state/state.ts"
import { VERSION } from "../../core/update.ts"
import type { SessionRow } from "../ui/sessions.ts"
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
/** What the first answers at a port the door just bound carry: what was left at its origin while another held it goes. */
export const CLEAR = '"cache", "storage"'
const MAX_BODY_BYTES = 4 * 1024 * 1024
/** What is the front door's or the browser's own to say, never sent on to a runtime or back from one. */
const NOT_SENT = new Set([
  "host",
  "origin",
  "referer",
  "connection",
  "keep-alive",
  "content-length",
  "transfer-encoding",
  "accept-encoding",
  SERVICE_HEADER,
  ACTOR_HEADER,
  PROBE_HEADER,
  FRONT_HEADER,
])
const NOT_RETURNED = new Set(["connection", "keep-alive", "content-length", "transfer-encoding", "content-encoding", SERVICE_HEADER])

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
const registry = (id: string, env: NodeJS.ProcessEnv): OpenRoot | undefined => {
  try {
    return (JSON.parse(readFileSync(join(home(env), "sessions", id, "open.json"), "utf8")) as Record<string, OpenRoot>).baba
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

/** The home's key, made once and kept beside its front door's file, so a door that takes another's place proves the same. */
function homeKey(env: NodeJS.ProcessEnv): Buffer {
  const file = join(home(env), "front.key")

  try {
    writeFileSync(file, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
  }

  return Buffer.from(readFileSync(file, "utf8").trim(), "hex")
}

/** The key a page at `port` is given, of that port alone: a page of one port that leaks it proves nothing at another. */
export const portKey = (key: Buffer, port: number): string => createHmac("sha256", key).update(String(port)).digest("hex")
/** The proof over `nonce` with a port's key, as the page checks it. */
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
const body = (req: IncomingMessage) =>
  new Promise<Buffer>((done, fail) => {
    const chunks: Buffer[] = []
    let bytes = 0

    req.on("data", (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > MAX_BODY_BYTES) return fail(new Error("request body too large"))
      chunks.push(chunk)
    })
    req.on("end", () => done(Buffer.concat(chunks)))
    req.on("error", fail)
  })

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
  const key = homeKey(env)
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
  /**
   * The ports bound since a navigation was last answered at them. What answered there while the door did not hold them is
   * unknown, so until the first navigation every answer there carries CLEAR, and with it the origin's caches and storage go.
   */
  const fresh = new Set<number>()

  const answer = (req: IncomingMessage, res: ServerResponse) => {
    void handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) json(res, 502, { error: error instanceof Error ? error.message : String(error) })
      else if (!res.writableEnded) res.end()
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

  /** Sends the request on to the session's runtime as it came, and its answer back as it is given, a stream as a stream. */
  const send = async (endpoint: Endpoint, req: IncomingMessage, res: ServerResponse, given: Buffer | undefined): Promise<void> => {
    const headers: Record<string, string> = {}

    for (const [name, value] of Object.entries(req.headers)) if (typeof value === "string" && !NOT_SENT.has(name)) headers[name] = value

    const ended = new AbortController()
    const closed = () => {
      if (!res.writableEnded) ended.abort()
    }

    res.once("close", closed)
    try {
      const answer = await fetch(`http://127.0.0.1:${endpoint.port}${req.url ?? "/"}`, {
        method: req.method ?? "GET",
        headers,
        redirect: "manual",
        signal: ended.signal,
        ...(given && { body: new Uint8Array(given) }),
      })
      const back: Record<string, string> = {}

      answer.headers.forEach((value, name) => {
        if (!NOT_RETURNED.has(name)) back[name] = value
      })
      // A document the page loads is given its port's key, and kept out of every cache, so no later holder of the port reads it.
      const dest = req.headers["sec-fetch-dest"]

      if ((dest === "document" || dest === "iframe") && (back["content-type"] ?? "").startsWith("text/html")) {
        const local = req.socket.localPort ?? 0
        const html = (await answer.text()).replace("</head>", `<meta name="${PROOF_META}" content="${portKey(key, local)}"></head>`)

        res.writeHead(answer.status, { ...back, "cache-control": "no-store", ...FRAMED })

        return void res.end(html)
      }
      res.writeHead(answer.status, { ...back, ...FRAMED })
      if (!answer.body) return void res.end()
      res.flushHeaders()

      const reader = answer.body.getReader()

      for (;;) {
        const { done, value } = await reader.read()

        if (done) break
        res.write(Buffer.from(value))
      }
      res.end()
    } catch (error) {
      if (ended.signal.aborted) return
      throw error
    } finally {
      res.off("close", closed)
    }
  }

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

      if (up || !opens(req)) return up
      log(`${name} is woken: the person opened its address`)

      return serviceClient(root.state, id, root.entry, env, { ...(root.command && { command: root.command }), cwd: root.directory, name: "baba" }).ready()
    }
    const known = endpoints.get(id)
    const given = req.method === "GET" || req.method === "HEAD" ? undefined : await body(req)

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
        fresh.add(on)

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
    fresh.delete(on)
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
    fresh.add(on)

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
    if (fresh.has(local)) {
      res.setHeader("clear-site-data", CLEAR)
      // The first page the person loads here clears the origin; from then on what is there is the door's own.
      if (opens(req)) res.once("finish", () => res.statusCode < 300 && fresh.delete(local))
    }

    const at = routed(req.url ?? "/", own?.name)

    if (at.to === "front" && req.method === "POST" && same(req.headers[FRONT_HEADER], token)) {
      if (at.path === "/stop") {
        res.once("finish", () => void close().then(() => exit(REPLACED_EXIT)))
        log("asked to leave, for a newer front door to take its place")

        return json(res, 200, { stopped: true })
      }
      if (at.path === "/hold") {
        const name = (JSON.parse((await body(req)).toString("utf8") || "{}") as { name?: unknown }).name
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
        const nonce = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("nonce") ?? ""

        if (!/^[\w-]{16,128}$/.test(nonce)) return json(res, 400, { error: "a proof needs a nonce of 16 to 128 letters" })

        return json(res, 200, { proof: proof(portKey(key, local), nonce) })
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
  fresh.add(port)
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
