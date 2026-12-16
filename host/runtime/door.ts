// The http door of one surface. The surface's paths are the URLs; the method is the meaning; Accept says who asks.
//   GET  /p   application/json   the view at /p for the actor in the header     GET /p  text/html  the root's page
//   GET  /    text/event-stream  change { version, jobs, surface? }, call { ... }, health { text }, asleep {}; keeps runtime awake while connected
//   POST /p   { handle, args, gen? } a call; optional `gen` locks against stale state (409 + diff + fresh view), unlocked calls succeed and prepend recent person/surface diffs
//   POST /_/restart text/plain   the runtime restarts, at once or once its work ended (runtime.ts): 200 at once, 202 draining
//   POST /_/close text/plain     the runtime goes to sleep, its state kept: the agent's word `sleep`, or `close`
// Only this machine's clients: loopback host and origin, no cross-site requests. A program proves itself by the service
// token header; a browser is admitted as the person with nothing to prove. A program without the token, one that carries
// none of the headers a browser sets on every request (Origin, Sec-Fetch-Site), reaches the text door by the address alone:
// it reads and calls as an agent, keeps no cursor, and leaves the session's own agent to be told what it changed.
import { existsSync, readFileSync, statSync } from "node:fs"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { extname, join, normalize, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { BodyTooLargeError, readText } from "../../core/surface/http.ts"
import type { Answer, Running } from "../../core/surface/run.ts"
import { revealed, type Args, type Json, type View } from "../../core/surface/view.ts"
import { AGENT } from "../../core/session.ts"
import { island } from "./boot.ts"
import { generations, isShellView } from "./gen.ts"
import { ACTOR_HEADER, ADDRESS_HEADER, CALL_ID_HEADER, GEN_HEADER, GENS_HEADER, PROBE_HEADER, SERVICE_HEADER, STALE_HEADER, sameSecret, type Identity } from "./service.ts"
import { textArgs, textSession, textView } from "./text.ts"
import { signalOf, type Request, type Signal } from "./wake.ts"

/** A page served by code: the html for a path, the assets under /_/, and a close. Given the http server, for live reload. */
export type UiHosting = (
  server: Server
) => Promise<{
  page(path: string): Promise<string | undefined>
  assets(req: IncomingMessage, res: ServerResponse, next: () => void): void
  close(): Promise<void>
}>
/** A root's ui: a directory with index.html and assets served under /_/, or a hosting. */
export type Ui = string | URL | UiHosting

/** Optional bridge for process-isolated surfaces supervised by the shell runtime. */
export type DoorProxy = {
  /** Handles `/_s/<name>/*` and `/_/supervisor*` directly; returns true if the request was handled. */
  handleHttp(req: IncomingMessage, res: ServerResponse, trusted?: boolean): Promise<boolean>
  /** Ensures cached views for supervised tabs are fresh before synchronous `running.read(path)`. */
  beforeRead(path: string, root: View | undefined, actor?: string): Promise<void>
  /** Whether `path` targets an open supervised tab whose calls should be forwarded over HTTP. */
  isExternal(path: string, root: View | undefined): boolean
  /** Forwards an action call to the supervised surface process and updates cached state. */
  callExternal(path: string, handle: string, args: Args, actor: string, root: View | undefined): Promise<Answer>
  /** The page at `path` is served: the tab it shows, where it is a supervised one, is started now, while the page loads. */
  warm?(path: string, root: View | undefined): void
  /** Called after a shell-level `/` call succeeds (e.g. `open` or `close`) so surfaces start/stop lazily. */
  afterShellCall(handle: string, args: Args, afterRoot: View | undefined): Promise<void>
  /** Subscribes to live SSE events emitted by the supervisor (`supervisor`, `notice`, `gen-bump`). */
  subscribe(emit: (event: string, data: unknown) => void): () => void
  /** Returns and clears the name of the supervised surface whose sync commit just ran, for targeted SSE `change` frames. */
  consumeChangedSurface?(): string | undefined
  /** Stops all supervised child processes when the door closes. */
  close(): Promise<void>
}

export type DoorOptions = {
  command?: string
  identity: Identity
  ui: Ui
  /** Optional supervisor proxy for process-isolated surfaces. */
  proxy?: DoorProxy
  /** Each request the service token admits, as the signal it is, so the runtime knows how long to stay up for it. */
  woken?: (signal: Signal) => void
  end?: (reason: "explicit sleep" | "stale code") => void
  /** Whether the surface's code is the code on disk, before anything is answered: undefined if so, else why the runtime ends instead. */
  current?: () => Promise<string | undefined>
  /** The lines that open the agent's read of / when it opens the root: its name and version, and what stands of its code. */
  opened?: () => string[]
  /** The agent asks the runtime to restart: what to answer, and what to do once answered. */
  restart?: () => { status: number; text: string; after?: () => void }
  /** Why calls are refused now, as while the runtime drains to restart; undefined while they are taken. */
  refusing?: () => string | undefined
  /** What the page is the page of, put in its head as `<meta name="babavoss:KEY">`: root, version, session, agent. */
  about?: Record<string, string | undefined>
  /** The paths whose views the page at a path needs first, given with its html in the boot island. */
  boot?: (path: string) => string[]
}

/** How long a line about the root's own code is still given to a page that connects. */
export const NOTE_MS = 60_000

/** The hostnames a runtime answers to at its own port. */
const LOOPBACK: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"])
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
}

/**
 * Whether a request is this machine's browser's or program's, at `port`: its Host, and its Origin where it has one, are one
 * of `hosts` at that port. The front door passes one hostname, so a session's port has one address and one origin.
 */
export const admitted = (req: Pick<IncomingMessage, "headers">, port: number, hosts: ReadonlySet<string> = LOOPBACK): boolean => {
  const own = (url: URL) => url.protocol === "http:" && hosts.has(url.hostname) && url.port === String(port)
  const host = req.headers.host

  if (!host) return false
  try {
    if (!own(new URL(`http://${host}`))) return false
    if (req.headers.origin !== undefined && !own(new URL(req.headers.origin))) return false
  } catch {
    return false
  }

  return true
}
/**
 * Whether a program, not a browser, made the request: it carries neither Origin nor Sec-Fetch-Site, one of which every
 * browser sets on every request it makes, and which a page cannot take off. Such a caller reaches the text door by the
 * address alone.
 */
export const unbrowsed = (req: Pick<IncomingMessage, "headers">): boolean => req.headers.origin === undefined && req.headers["sec-fetch-site"] === undefined
const wants = (req: Pick<IncomingMessage, "headers">, type: string) => (req.headers.accept ?? "").split(",").some((part) => part.trim().startsWith(type))
const json = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { "content-type": "application/json" })
  res.end(JSON.stringify(value))
}
/**
 * Whether the browser says another site started the request: Sec-Fetch-Site, which a page cannot set, as `cross-site`, or
 * `same-site`, another port of this host. Only direct navigation to the page html is let in.
 */
export const foreign = (req: Pick<IncomingMessage, "method" | "headers" | "url">): boolean => {
  const site = req.headers["sec-fetch-site"]

  if (site !== "cross-site" && site !== "same-site") return false

  const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname
  const into = site === "same-site" ? ["document", "iframe"] : ["document"]
  const page =
    req.method === "GET" &&
    req.headers["sec-fetch-mode"] === "navigate" &&
    into.includes(String(req.headers["sec-fetch-dest"])) &&
    !path.startsWith("/_/") &&
    wants(req, "text/html")

  return !page
}

const tabMap = (view: Json | undefined): Map<string, string> => {
  const out = new Map<string, string>()

  if (!view || typeof view !== "object" || Array.isArray(view) || !Array.isArray((view as { tabs?: unknown }).tabs)) return out
  for (const tab of (view as { tabs: { at?: unknown }[] }).tabs) {
    if (tab && typeof tab === "object" && typeof tab.at === "string") out.set(tab.at, JSON.stringify(tab))
  }

  return out
}

const surfaceOfSlot = (view: Json | undefined, slot: string | undefined): string | undefined => {
  if (!slot || !view || typeof view !== "object" || Array.isArray(view) || !Array.isArray((view as { tabs?: unknown }).tabs)) return undefined

  const tab = (view as { tabs: { at?: unknown; surface?: unknown }[] }).tabs.find((t) => t && typeof t === "object" && t.at === slot)

  return typeof tab?.surface === "string" ? tab.surface : undefined
}

const parsedGen = (bodyValue: unknown, headerValue: string | string[] | undefined): number | undefined => {
  if (typeof bodyValue === "number" && Number.isInteger(bodyValue) && bodyValue >= 1) return bodyValue
  if (typeof headerValue === "string" && /^\d+$/.test(headerValue)) {
    const n = Number(headerValue)

    if (Number.isInteger(n) && n >= 1) return n
  }

  return undefined
}

const staleMessage = (slot: string, expected: number, current: number) =>
  `stale generation for ${slot} (passed ${expected}, current is ${current}): review what changed above and re-run with \`--gen ${current}\` if your call still applies`

export type Door = {
  server: Server
  close(): Promise<void>
  /** Number of currently connected browser SSE streams; keeps the runtime awake while > 0. */
  clients(): number
  /** A file the page may be made of changed: the open pages are told to load again if the page is no longer the one they hold. */
  refresh(file: string): Promise<void>
  /** A line about the root's own code, told to the open pages and said first in the agent's next answer unless `agent` is false. */
  note(line: string, agent?: boolean): void
  /** The runtime goes to sleep: the open pages are told, before their streams end. */
  asleep(): void
}

export function door<M>(running: Running<M>, options: DoorOptions): Door {
  const ui = options.ui
  const uiDir = () => (typeof ui === "function" ? undefined : typeof ui === "string" ? resolve(ui) : resolve(fileURLToPath(ui)))
  const hosting = () => (typeof ui === "function" ? ui : undefined)
  let hosted: ReturnType<UiHosting> | undefined
  let served: string | undefined
  const host = () => (hosted ??= hosting()!(server))
  const page = async (path: string): Promise<{ html: string } | { error: string }> => {
    try {
      const html = hosting()
        ? await (await host()).page(path)
        : existsSync(join(uiDir()!, "index.html"))
          ? readFileSync(join(uiDir()!, "index.html"), "utf8")
          : undefined

      if (html !== undefined) served = html

      return html === undefined ? { error: "the root's ui has no index.html" } : { html }
    } catch (error) {
      hosted = undefined

      return { error: `the root's page cannot be served: ${error instanceof Error ? error.message : String(error)}` }
    }
  }
  const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  const about = () =>
    Object.entries(options.about ?? {})
      .flatMap(([key, value]) => (value === undefined ? [] : [[key, value] as const]))
      .map(([key, value]) => `<meta name="babavoss:${escaped(key)}" content="${escaped(value)}">`)
      .join("")
  const command = options.command ?? "bv root"
  const actorText = `agent:${options.about?.session ?? "session"}`
  const text = textSession(running, options.identity.dir, actorText, command)
  const streams = new Set<ServerResponse>()
  const gens = generations(options.identity.dir)
  const prebumped = new Map<string, number>()
  const rootView = () => {
    try {
      return running.read("/", actorText)
    } catch {
      return undefined
    }
  }
  let lastTabs = tabMap(rootView())
  const factAt = (path: string): Json | undefined => {
    const parts = path.split("/").filter(Boolean)

    for (let i = parts.length - 1; i > 0; i--) {
      const above = running.read(`/${parts.slice(0, i).join("/")}`, actorText)
      let value: Json | undefined = above

      for (const part of parts.slice(i)) value = value && typeof value === "object" && !Array.isArray(value) ? value[part] : undefined
      if (above !== undefined) return value === undefined ? undefined : { [parts.at(-1)!]: value }
    }

    return undefined
  }
  let said: string | undefined
  const noted = new Set<() => void>()
  // Each open wait's own check, run where a change reaches the agent without a commit of the runtime to wake it.
  const waits = new Set<() => void>()
  /** A change on a tab's surface from outside the agent: its routes are marked dirty and any open wait wakes. */
  const markExternal = (slot: string, by: string) => {
    if (by !== actorText) text.markExternalChange(slot, by)
    for (const check of Array.from(waits)) check()
  }
  const tell = (answer: string) => {
    const line = said

    said = undefined

    return line === undefined ? answer : answer ? `${line}\n${answer}` : line
  }
  const change = (surface?: string) =>
    `event: change\ndata: ${JSON.stringify({ version: running.version(), jobs: running.jobs(), ...(surface && { surface }) })}\n\n`
  const healthEvent = (line: string) => `event: health\ndata: ${JSON.stringify({ text: line })}\n\n`
  let health: { line: string; at: number } | undefined

  let lastVersion = running.version()

  running.notices((notice) => {
    const frame = `event: notice\ndata: ${JSON.stringify(notice)}\n\n`

    for (const res of streams) res.write(frame)
  })
  const unsubProxy = options.proxy?.subscribe((event, data) => {
    if (event === "gen-bump") {
      const payload =
        typeof data === "string"
          ? { name: data, actor: "person", syncPending: false }
          : (data as { name?: unknown; actor?: unknown; syncPending?: unknown } | null)
      const surfaceName = typeof payload?.name === "string" ? payload.name : undefined

      if (!surfaceName) return

      const bumpActor = typeof payload?.actor === "string" ? payload.actor : "person"
      const syncPending = payload?.syncPending === true
      const view = rootView()

      if (view && isShellView(view) && Array.isArray(view.tabs)) {
        for (const tab of view.tabs as { at?: unknown; surface?: unknown }[]) {
          if (tab && typeof tab.at === "string" && tab.surface === surfaceName) {
            gens.bump(tab.at)
            markExternal(tab.at, bumpActor)
          }
        }
      }
      if (syncPending) prebumped.set(surfaceName, (prebumped.get(surfaceName) ?? 0) + 1)

      return
    }
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

    for (const res of streams) res.write(frame)
  })

  running.subscribe(() => {
    const version = running.version()
    let changedSurface: string | undefined

    if (version !== lastVersion) {
      lastVersion = version

      const cause = running.cause()
      const view = rootView()
      const syncedSurface = options.proxy?.consumeChangedSurface?.()

      if (syncedSurface) changedSurface = syncedSurface
      else if (cause?.call && cause.path) changedSurface = surfaceOfSlot(view, gens.slotOf(view, cause.path))

      if (isShellView(view)) {
        const nextTabs = tabMap(view)
        const pendingPrebump = syncedSurface ? (prebumped.get(syncedSurface) ?? 0) : 0

        if (syncedSurface && pendingPrebump > 0) {
          if (pendingPrebump <= 1) prebumped.delete(syncedSurface)
          else prebumped.set(syncedSurface, pendingPrebump - 1)
        } else if (!cause?.quiet) {
          const bumped = new Set<string>()

          for (const [at, serialized] of nextTabs) {
            if (!lastTabs.has(at)) gens.current(at)
            else if (lastTabs.get(at) !== serialized) {
              gens.bump(at)
              bumped.add(at)
            }
          }
          if (cause?.call && cause.path) {
            const callSlot = gens.slotOf(view, cause.path)

            if (callSlot && lastTabs.has(callSlot) && !bumped.has(callSlot)) gens.bump(callSlot)
          }
        }

        const openSlots = [...nextTabs.keys()]

        gens.prune(openSlots)
        text.pruneRoutes(openSlots)
        lastTabs = nextTabs
      } else if (!cause?.quiet) {
        gens.bump("/")
      }
    }
    for (const res of streams) res.write(change(changedSurface))
  })

  const server = createServer((req, res) => {
    void handleRequest(req, res).catch((error) => {
      if (!res.headersSent) json(res, 500, { error: error instanceof Error ? error.message : String(error) })
      else if (!res.writableEnded) res.end()
    })
  })

  const handleRequest = async (req: IncomingMessage, res: ServerResponse) => {
    const port = (server.address() as { port: number } | null)?.port ?? 0
    const program = sameSecret(req.headers[SERVICE_HEADER], options.identity.token)
    // A program that sends no token is a caller by address. One that sends a wrong token is refused: the session's own agent,
    // holding a token from before a restart, must learn it and not be answered as a stranger. The front door passes no token on.
    const addressed = !program && req.headers[SERVICE_HEADER] === undefined && unbrowsed(req)

    if (program) res.setHeader(SERVICE_HEADER, options.identity.token)
    if (!admitted(req, port)) return json(res, 403, { error: "not this machine's client" })
    if (foreign(req)) return json(res, 403, { error: "not this page's request: another site started it" })

    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const path = url.pathname
    const html = req.method === "GET" && wants(req, "text/html") && !wants(req, "application/json")
    const request: Request = {
      method: req.method ?? "GET",
      path,
      open: url.searchParams.has("open"),
      plain: wants(req, "text/plain"),
      stream: wants(req, "text/event-stream"),
      html,
      probe: req.headers[PROBE_HEADER] !== undefined,
      agent: program && req.headers[ACTOR_HEADER] === actorText,
    }
    const wake = (r: Request) => {
      if (program || addressed || !r.plain) options.woken?.(signalOf(r))
    }
    const sleep = request.plain && request.method === "POST" && path === "/_/close"

    if (!sleep) wake(request)
    if (options.proxy && (await options.proxy.handleHttp(req, res, program))) return
    if (program && request.probe && request.method === "GET" && path === "/") {
      res.writeHead(204)

      return res.end()
    }
    const why = req.headers[PROBE_HEADER] === undefined && (!path.startsWith("/_/") || path === "/_/wait") ? await options.current?.() : undefined

    if (why !== undefined) {
      res.writeHead(503, { "content-type": "text/plain", [STALE_HEADER]: "1" })
      res.once("finish", () => options.end?.("stale code"))

      return res.end(why)
    }

    // ── Text door (agent CLI) ──
    if (wants(req, "text/plain")) {
      // A caller by address is an agent and nothing more: it is told no one's changes and consumes nothing of the session's own
      // agent's, which is told of its changes as of another's. Waiting, restarting and sleeping stay the session's own agent's.
      const own = program
      const me = own ? actorText : AGENT
      const given = req.headers[ADDRESS_HEADER]
      const command = !own && typeof given === "string" && /^http:\/\/[\w.[\]:-]+$/.test(given) ? `baba ${given}` : options.command ?? "bv root"
      const told = (answer: string) => (own ? tell(answer) : answer)

      const reply = (status: number, value: string) => {
        res.writeHead(status, { "content-type": "text/plain" })
        res.end(value)
      }

      if (!own && (!addressed || path.startsWith("/_/"))) return reply(401, "service token required")
      try {
        if (sleep) {
          res.once("finish", () => options.end?.("explicit sleep"))

          return reply(200, `${options.about?.root} asleep; any call wakes it, its state kept`)
        }
        if (req.method === "POST" && path === "/_/restart") {
          const asked = options.restart?.()

          if (!asked) return reply(405, `${options.about?.root} does not restart`)
          if (asked.after) res.once("finish", asked.after)

          return reply(asked.status, asked.text)
        }
        if (req.method === "GET" && path === "/_/wait") {
          const seconds = Number(url.searchParams.get("seconds") ?? 600)

          if (!Number.isFinite(seconds) || seconds < 0) return reply(400, "seconds must be a nonnegative number")

          const due = () => text.changed().length > 0 || text.routesChanged()

          if (!due() && said === undefined)
            await new Promise<void>((done) => {
              const check = () => {
                if (due()) finish()
              }
              const finish = () => {
                clearTimeout(timer)
                unsubscribe()
                noted.delete(finish)
                waits.delete(check)
                res.off("close", finish)
                done()
              }
              const unsubscribe = running.subscribe(check)
              const timer = setTimeout(finish, seconds * 1000)

              noted.add(finish)
              waits.add(check)
              res.once("close", finish)
            })
          if (res.destroyed) return

          const snap = gens.snapshot(rootView())

          return reply(200, told([...text.aware("wait"), ...text.pull([], snap), ...text.nameRoutes()].join("\n") || (said === undefined ? "nothing changed" : "")))
        }
        if (req.method === "GET") {
          await options.proxy?.beforeRead(path, rootView(), me)
          const currentRoot = rootView()
          const shell = isShellView(currentRoot)
          const slot = gens.slotOf(currentRoot, path)
          const direct = running.read(path, me)
          const view = direct ?? factAt(path)
          const open = path === "/" && url.searchParams.has("open")
          const unchanged = own && path === "/" && !open ? text.unchangedTabs() : undefined
          const snap = shell && path === "/" ? gens.snapshot(view) : undefined
          const tabGen = slot !== undefined ? gens.current(slot) : undefined

          if (snap) res.setHeader(GENS_HEADER, JSON.stringify(snap))
          else if (tabGen !== undefined) res.setHeader(GEN_HEADER, String(tabGen))

          const lines =
            view === undefined
              ? [running.absent(path)]
              : textView(view, path, command, {
                  ...(unchanged && { unchanged }),
                  ...(snap ? { gens: snap } : tabGen !== undefined ? { gen: tabGen } : {}),
                })
          const use = path !== "/" ? [] : open ? (options.opened?.() ?? [`${options.about?.root} ${options.about?.version}`]) : (options.opened?.().slice(1) ?? [])
          const aware = own ? text.aware(path) : []
          const bodyLines =
            view === undefined || !own
              ? [...aware, ...lines]
              : path === "/"
                ? [...use, ...text.pull(lines, snap)]
                : [...aware, ...text.pullRoute(path, direct, lines)]

          return reply(view === undefined ? 404 : 200, told(bodyLines.join("\n")))
        }
        if (req.method === "POST") {
          let rawBody: string

          try {
            rawBody = await readText(req)
          } catch (error) {
            if (error instanceof BodyTooLargeError) return reply(413, error.message)
            throw error
          }

          let call: { handle?: unknown; args?: unknown; gen?: unknown }

          try {
            call = JSON.parse(rawBody) as typeof call
          } catch {
            return reply(400, "a call is JSON: { handle, args }")
          }
          if (!call || typeof call.handle !== "string") return reply(400, "a call names a handle")

          const refusing = options.refusing?.()

          if (refusing) return reply(409, told(`refused: ${refusing}`))

          const currentRoot = rootView()
          const slot = gens.slotOf(currentRoot, path)
          const expected = parsedGen(call.gen, req.headers[GEN_HEADER])

          if (slot !== undefined && expected !== undefined) {
            const current = gens.current(slot)

            if (expected !== current) {
              await options.proxy?.beforeRead(path, currentRoot, me)
              res.setHeader(GEN_HEADER, String(current))

              const direct = running.read(path, me)
              const view = direct ?? running.read(slot, me)
              const viewPath = direct !== undefined ? path : slot
              const viewLines = view === undefined ? [] : textView(view, viewPath, command, { gen: current })
              const feedback = !own ? viewLines : viewPath === "/" ? text.pull(viewLines) : text.pullRoute(viewPath, view, viewLines)

              return reply(409, told([...feedback, `refused: ${staleMessage(slot, expected, current)}`].join("\n")))
            }
          }

          await options.proxy?.beforeRead(path, rootView(), me)
          const before = running.read(path, me)
          let args: Args

          try {
            args = textArgs(before, call.handle, call.args ?? {})
          } catch (error) {
            return reply(400, `refused: ${error instanceof Error ? error.message : String(error)}`)
          }

          const pending = !own ? [] : [
            ...text.aware(path),
            ...(slot !== undefined
              ? path === "/"
                ? isShellView(currentRoot)
                  ? []
                  : text.pull([])
                : text.pullRoute(path, before, [])
              : []),
          ]

          if (path === "/" && call.handle === "show" && typeof args.at === "string") await options.proxy?.beforeRead(args.at, rootView(), me)
          const id = req.headers[CALL_ID_HEADER]
          const external = options.proxy?.isExternal(path, currentRoot) ?? false
          const answer = external
            ? await options.proxy!.callExternal(path, call.handle, args, me, currentRoot)
            : await running.call(path, call.handle, args, me, typeof id === "string" && id ? id : undefined)
          const heard = { path, handle: call.handle, args, actor: me, ...(answer.outcome === "refused" && { refused: answer.reason }) }

          for (const stream of streams) stream.write(`event: call\ndata: ${JSON.stringify(heard)}\n\n`)
          if (answer.outcome === "refused") return reply(409, told([...pending, `refused: ${answer.reason}`].join("\n")))
          if (!external && path === "/") await options.proxy?.afterShellCall(call.handle, args, rootView())
          // What the agent opened or closed itself it knows: told, so its next answer does not tell it back.
          if (own && path === "/") text.aware("/")
          if (external && !answer.quiet && slot !== undefined) {
            gens.bump(slot)
            if (!own) markExternal(slot, me)
          }
          if (own && path !== "/") text.seenRoute(path, answer.view)

          const afterRoot = rootView()
          const diffLines = text.diff(before, answer.view, path, isShellView(afterRoot) ? gens.snapshot(afterRoot) : undefined, command)
          const bodyLines = [...pending, ...(diffLines.length ? diffLines : ["nothing changed"])]

          if (slot !== undefined) {
            const nextGen = gens.current(slot)

            res.setHeader(GEN_HEADER, String(nextGen))

            return reply(200, told([...bodyLines, `gen: ${nextGen}`].join("\n")))
          }

          return reply(200, told(bodyLines.join("\n")))
        }

        return reply(405, `${req.method} is not a door`)
      } catch (error) {
        return reply(409, `refused: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    // ── JSON door (browser & programs) ──
    const actor = program && typeof req.headers[ACTOR_HEADER] === "string" ? req.headers[ACTOR_HEADER] : "person"
    const isAgent = actor === actorText
    const agentText = isAgent ? text : undefined

    if (path.startsWith("/_/")) {
      if (hosting()) return (await host()).assets(req, res, () => json(res, 404, { error: `nothing at ${path}` }))

      const dir = uiDir()
      let subPath: string

      try {
        subPath = decodeURIComponent(path.slice(3))
      } catch {
        return json(res, 400, { error: "invalid asset path" })
      }

      const file = dir && normalize(join(dir, subPath))
      let isFile = false

      if (file && file.startsWith(dir! + sep)) {
        try {
          isFile = statSync(file).isFile()
        } catch {}
      }
      if (!file || !isFile) return json(res, 404, { error: `nothing at ${path}` })
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" })

      return res.end(readFileSync(file))
    }

    if (html) {
      options.proxy?.warm?.(path, rootView())

      const served = await page(path)

      if ("error" in served) {
        console.error(served.error)
        res.writeHead(500, { "content-type": "text/plain" })

        return res.end(served.error)
      }
      const version = running.version()
      const views: Record<string, unknown> = {}

      for (const at of options.boot?.(path) ?? []) {
        try {
          const view = running.read(at, "person")

          if (view !== undefined) views[at] = revealed(view)
        } catch {}
      }

      const boot = island({ version, views })

      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" })

      return res.end(served.html.replace("</head>", () => `${boot}${about()}</head>`))
    }

    if (req.method === "GET" && wants(req, "text/event-stream")) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
      res.write(change())
      if (health && Date.now() - health.at < NOTE_MS) res.write(healthEvent(health.line))
      streams.add(res)
      req.on("close", () => {
        if (streams.delete(res)) options.woken?.("client")
      })

      return
    }
    if (req.method === "GET") {
      try {
        await options.proxy?.beforeRead(path, rootView(), actor)
        const fact = () => {
          const found = isAgent ? factAt(path) : undefined

          return found && Object.values(found)[0]
        }
        const direct = running.read(path, actor)
        const view = direct ?? fact()
        const currentRoot = rootView()

        if (view !== undefined) {
          if (isShellView(currentRoot) && path === "/") {
            res.setHeader(GENS_HEADER, JSON.stringify(gens.snapshot(view)))
          } else {
            const slot = gens.slotOf(currentRoot, path)

            if (slot !== undefined) res.setHeader(GEN_HEADER, String(gens.current(slot)))
          }
        }
        if (path === "/" && agentText && view !== undefined) agentText.seen()
        else if (path !== "/" && agentText && direct !== undefined) agentText.seenRoute(path, direct)

        return view === undefined ? json(res, 404, { error: running.absent(path) }) : json(res, 200, revealed(view))
      } catch (error) {
        return json(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    }
    if (req.method === "POST") {
      let call: { handle?: unknown; args?: unknown; gen?: unknown }

      try {
        call = JSON.parse((await readText(req)) || "{}") as typeof call
      } catch (error) {
        if (error instanceof BodyTooLargeError) return json(res, 413, { error: error.message })

        return json(res, 400, { error: "a call is JSON: { handle, args }" })
      }
      if (typeof call.handle !== "string") return json(res, 400, { error: "a call names a handle" })

      const refusing = options.refusing?.()

      if (refusing) return json(res, 409, { outcome: "refused", reason: refusing })

      const currentRoot = rootView()
      const slot = gens.slotOf(currentRoot, path)

      if (isAgent && slot !== undefined) {
        const expected = parsedGen(call.gen, req.headers[GEN_HEADER])
        const current = gens.current(slot)

        if (expected !== undefined && expected !== current) {
          await options.proxy?.beforeRead(path, currentRoot, actor)
          res.setHeader(GEN_HEADER, String(current))

          const fresh = running.read(path, actor) ?? running.read(slot, actor)

          return json(res, 409, {
            outcome: "refused",
            stale: true,
            slot,
            expected,
            gen: current,
            reason: staleMessage(slot, expected, current),
            ...(fresh !== undefined && { view: revealed(fresh) }),
          })
        }
      }

      const id = req.headers[CALL_ID_HEADER]
      const callArgs = (call.args ?? {}) as Args

      if (path === "/" && call.handle === "show" && typeof callArgs.at === "string") await options.proxy?.beforeRead(callArgs.at, currentRoot, actor)
      const external = options.proxy?.isExternal(path, currentRoot) ?? false
      const answer = external
        ? await options.proxy!.callExternal(path, call.handle, callArgs, actor, currentRoot)
        : await running.call(path, call.handle, callArgs, actor, typeof id === "string" && id ? id : undefined)
      const heard = { path, handle: call.handle, args: call.args ?? {}, actor, ...(answer.outcome === "refused" && { refused: answer.reason }) }

      for (const stream of streams) stream.write(`event: call\ndata: ${JSON.stringify(heard)}\n\n`)
      if (answer.outcome === "written" && !external && path === "/") {
        await options.proxy?.afterShellCall(call.handle, (call.args ?? {}) as Args, rootView())
      }
      if (answer.outcome === "written" && external && !answer.quiet && slot !== undefined) {
        gens.bump(slot)
        markExternal(slot, actor)
      }
      if (answer.outcome === "written" && agentText && path !== "/") agentText.seenRoute(path, answer.view)
      if (answer.outcome === "written" && slot !== undefined) {
        const nextGen = gens.current(slot)

        res.setHeader(GEN_HEADER, String(nextGen))

        return json(res, 200, { ...answer, gen: nextGen, view: revealed(answer.view) })
      }
      if (answer.outcome === "written" && isShellView(rootView())) {
        res.setHeader(GENS_HEADER, JSON.stringify(gens.snapshot(rootView())))
      }

      return json(res, answer.outcome === "written" ? 200 : 409, answer.outcome === "written" ? { ...answer, view: revealed(answer.view) } : answer)
    }

    return json(res, 405, { error: `${req.method} is not a door` })
  }

  const ended = async (held: ReturnType<UiHosting> | undefined) => {
    if (held) await Promise.race([held.then((h) => h.close()).catch(() => {}), new Promise<void>((done) => setTimeout(done, 3000).unref())])
  }

  return {
    server,
    clients: () => streams.size,
    async refresh(file) {
      if (!streams.size || served === undefined) return

      const before = served
      const dir = uiDir()
      const differs = hosting() ? !("error" in (await page("/"))) && served !== before : !!dir && file.startsWith(dir)

      if (differs) for (const res of streams) res.write("event: page\ndata: {}\n\n")
    },
    note(line, agent = true) {
      if (agent) said = line
      health = { line, at: Date.now() }
      for (const res of streams) res.write(healthEvent(line))
      for (const finish of Array.from(noted)) finish()
    },
    asleep() {
      for (const res of streams) res.write("event: asleep\ndata: {}\n\n")
    },
    async close() {
      unsubProxy?.()
      for (const res of streams) res.end()
      streams.clear()
      await options.proxy?.close()
      await ended(hosted)

      const closed = new Promise<void>((done) => server.close(() => done()))

      server.closeAllConnections()
      await closed
    },
  }
}
