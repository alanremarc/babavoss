// The front door: the one resident process a machine through which the person reaches every session, on one fixed
// loopback port. It lists the sessions at `/`, sends `/NAME/…` to the runtime of the session of that name, and wakes that
// runtime when the person opens its address; it holds no surface state, and the agent never goes through it.
//   GET  /                    text/html         the sessions, as a page
//   GET  /_front/sessions     application/json  the sessions: name, project, awake, last active
//   POST /_front/stop         with its token: it ends, for a newer one to take its place
//   *    /NAME/…                                the session's runtime, the path as it is: the runtime answers below /NAME
//   *    /_/… and /_s/…                         a page of a surface built with an older SDK asks at the root: its session
//                                               is the one its Referer names
// Only this machine's browser: the door's own rules of host, origin and site (runtime/door.ts) are kept here, where the
// browser's request arrives, and what is sent on carries no token, so it is always the person's.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { randomUUID, timingSafeEqual } from "node:crypto"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import type { OpenRoot } from "../../core/bv/bv.ts"
import { admitted, foreign } from "../../core/runtime/door.ts"
import { FRONT_HEADER, FRONT_ROUTE, REPLACED_EXIT, frontFile, frontPort, type Front } from "../../core/runtime/front.ts"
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
import { saidName } from "../../core/session.ts"
import { SESSION_NAME, sessionOfName, sessions } from "../../core/state/names.ts"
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
}

export const LOOK_MS = 3000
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

/** Where a request is for: the front door's own page or paths, a session by its name, or a path at the root that names none. */
export type Routed = { to: "index" } | { to: "front"; path: string } | { to: "session"; name: string } | { to: "stray"; path: string } | { to: "nothing" }

export function routed(url: string): Routed {
  const path = new URL(url, "http://127.0.0.1").pathname

  if (path === "/") return { to: "index" }
  if (path === FRONT_ROUTE || path.startsWith(`${FRONT_ROUTE}/`)) return { to: "front", path: path.slice(FRONT_ROUTE.length) || "/" }
  if (path.startsWith("/_/") || path.startsWith("/_s/")) return { to: "stray", path }

  const name = path.split("/")[1]!

  return SESSION_NAME.test(name) ? { to: "session", name } : { to: "nothing" }
}

/** The session a stray request belongs to: the one its Referer's address is under. */
export const referred = (referer: string | undefined): string | undefined => {
  try {
    const at = referer ? routed(new URL(referer).pathname) : undefined

    return at?.to === "session" ? at.name : undefined
  } catch {
    return undefined
  }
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

    return [{ name, said: saidName(name), ...(directory && { project: basename(directory), directory }), awake, active: Math.round(active) }]
  })
}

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
  const endpoints = new Map<string, Endpoint>()
  let port = 0

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) json(res, 502, { error: error instanceof Error ? error.message : String(error) })
      else if (!res.writableEnded) res.end()
    })
  })
  const ui = shellUi(new URL("../ui/", import.meta.url), { follow: devMode(undefined, env), mount: FRONT_ROUTE })
  let hosted: ReturnType<typeof ui> | undefined
  const host = () => (hosted ??= ui(server))

  const said = (res: ServerResponse, status: number, title: string, line: string) => {
    const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

    res.writeHead(status, { "content-type": "text/html", "cache-control": "no-store" })
    res.end(
      `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>${escaped(title)}</title>` +
        `<body style="font:15px/1.5 system-ui;max-width:36rem;margin:18vh auto;padding:0 1.5rem"><h1 style="font-size:1.1rem">${escaped(title)}</h1>` +
        `<p>${escaped(line)}</p><p><a href="/">All sessions</a></p>`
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
      res.writeHead(answer.status, back)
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

  /** The request, sent to the session of `name`: its runtime where it is up, woken where the person opens its address. */
  const session = async (name: string, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const id = sessionOfName(name, env)
    const root = id ? registry(id, env) : undefined

    if (!id || !root) {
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

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const at = routed(req.url ?? "/")

    if (at.to === "front" && at.path === "/stop" && req.method === "POST" && same(req.headers[FRONT_HEADER], token)) {
      res.once("finish", () => void close().then(() => exit(REPLACED_EXIT)))
      log("asked to leave, for a newer front door to take its place")

      return json(res, 200, { stopped: true })
    }
    if (!admitted(req, port)) return json(res, 403, { error: "not this machine's client" })
    // Whether another site started it is told by the path below the session's name, as its runtime would tell it.
    const below = at.to === "session" ? (req.url ?? "/").slice(at.name.length + 1) || "/" : (req.url ?? "/")

    if (foreign({ method: req.method, headers: req.headers, url: below })) return json(res, 403, { error: "not this page's request: another site started it" })
    if (at.to === "session") return session(at.name, req, res)
    if (at.to === "stray") {
      const name = referred(req.headers.referer)

      return name ? session(name, req, res) : json(res, 404, { error: `nothing at ${at.path}: a session's paths are below its name` })
    }
    if (at.to === "index") {
      if (!wantsHtml(req)) return json(res, 200, { sessions: listed(env) })

      const html = await (await host()).page("/")

      if (html === undefined) return said(res, 500, "Baba Voss", "The page of the sessions could not be built.")
      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" })

      const metas = `<meta name="babavoss:front" content="${VERSION}"><meta name="babavoss:mount" content="${FRONT_ROUTE}">`

      return void res.end(html.replace("</head>", `${metas}</head>`))
    }
    if (at.to === "front") {
      if (at.path === "/sessions" && req.method === "GET") return json(res, 200, { sessions: listed(env) })
      if (at.path === "/health" && req.method === "GET") return json(res, 200, { version: VERSION })
      if (at.path.startsWith("/_/")) {
        req.url = at.path

        return (await host()).assets(req, res, () => json(res, 404, { error: `nothing at ${at.path}` }))
      }
    }

    return wantsHtml(req) ? said(res, 404, "Nothing here", "A session's page is at its name.") : json(res, 404, { error: "nothing here" })
  }

  const listen = (on: number) =>
    new Promise<NodeJS.ErrnoException | undefined>((done) => {
      server.once("error", done)
      server.listen(on, "127.0.0.1", () => {
        server.removeAllListeners("error")
        done(undefined)
      })
    })
  const taken = await listen(asked)
  const failed = taken && asked !== 0 ? await listen(0) : taken

  if (failed) {
    log(`the front door has no port to listen on: ${failed.message}`)

    return undefined
  }
  port = (server.address() as { port: number }).port
  if (taken) log(`port ${asked} is taken (${taken.code ?? taken.message}); the front door answers at ${port} instead`)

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

      const closed = new Promise<void>((done) => server.close(() => done()))

      server.closeAllConnections()
      await closed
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
