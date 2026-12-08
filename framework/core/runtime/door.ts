// The http door of one surface. The surface's paths are the URLs; the method is the meaning; Accept says who asks.
//   GET  /p   application/json   the view at /p for the actor in the header     GET /p  text/html  the root's page
//   GET  /    text/event-stream  change { version, jobs }, owner { ... }, call { ... }, health { text }, asleep {}
//   POST /p   { handle, args }   a call; browser calls while agent owns a tab return 409 { owner: "agent", slot } unless
//                                TAKE_HEADER is set, which reclaims ownership and executes the call atomically
//   GET  /_/owners               current per-tab single-owner floor state
//   POST /_/owner                { do: done | resume | take, path? }
//   GET  /_/past?part=P|path=P   turn-level version history and undo/redo steps for a part
//   POST /_/past                 { do: undo | redo | reset | goto, part?, path?, n? }
//   POST /_/visible              a visible page with an open stream renews its short keep-awake lease
//   POST /_/restart text/plain   the runtime restarts, at once or once its work ended (runtime.ts): 200 at once, 202 draining
//   POST /_/close text/plain     the runtime goes to sleep, its state kept: the agent's word `sleep`, or `close`
// Only this machine's clients: loopback host and origin, no cross-site requests. A program proves itself by the service
// token header; a browser is admitted as the person with nothing to prove.
import { existsSync, readFileSync } from "node:fs"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { timingSafeEqual } from "node:crypto"
import { extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import { tabsIn } from "../present/present.ts"
import type { PastSummary } from "../surface/past.ts"
import type { Running } from "../surface/run.ts"
import { revealed, type Args, type Json } from "../surface/view.ts"
import { island } from "./boot.ts"
import { ownership, type OwnerSnapshot } from "./owner.ts"
import { ACTOR_HEADER, CALL_ID_HEADER, PROBE_HEADER, SERVICE_HEADER, STALE_HEADER, TAKE_HEADER, type Identity } from "./service.ts"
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

export type DoorOptions = {
  command?: string
  identity: Identity
  ui: Ui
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
  /** What the page is the page of, put in its head as `<meta name="babavoss:KEY">`: root, version, session, update. */
  about?: Record<string, string | undefined>
  /** The paths whose views the page at a path needs first, given with its html in the boot island. */
  boot?: (path: string) => string[]
  /** Clock override for deterministic ownership lease tests. */
  now?: () => number
  /** Ownership idle lease duration override for specs. */
  leaseMs?: number
}

/** How long a line about the root's own code is still given to a page that connects. */
export const NOTE_MS = 60_000

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"])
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

export const admitted = (req: IncomingMessage, port: number): boolean => {
  const own = (url: URL) => url.protocol === "http:" && LOOPBACK.has(url.hostname) && url.port === String(port)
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
const wants = (req: IncomingMessage, type: string) => (req.headers.accept ?? "").split(",").some((part) => part.trim().startsWith(type))
const json = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { "content-type": "application/json" })
  res.end(JSON.stringify(value))
}
const body = (req: IncomingMessage) =>
  new Promise<string>((done, fail) => {
    let text = ""

    req.setEncoding("utf8")
    req.on("data", (chunk: string) => (text += chunk))
    req.on("end", () => done(text))
    req.on("error", fail)
  })
/** Whether `given` is `secret`, in a time that does not tell how much of it was right. */
const same = (given: unknown, secret: string) => {
  if (typeof given !== "string") return false

  const a = Buffer.from(given)
  const b = Buffer.from(secret)

  return a.length === b.length && timingSafeEqual(a, b)
}
/**
 * Whether the browser says another site started the request: Sec-Fetch-Site, which a page cannot set, as `cross-site`, or
 * `same-site`, another port of this host. Only direct navigation to the page html is let in.
 */
export const foreign = (req: IncomingMessage): boolean => {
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

const formatPast = (past: PastSummary): string => {
  const lines: string[] = []

  if (past.open) lines.push(`open: ${past.open.by} (${past.open.ops} ${past.open.ops === 1 ? "edit" : "edits"})`)
  for (const v of past.list) {
    lines.push(`v${v.n}${past.head === v.n ? " *" : ""} ${v.by} (${v.ops} ${v.ops === 1 ? "edit" : "edits"})`)
  }
  if (!lines.length) lines.push("no versions yet")

  return lines.join("\n")
}

const floorLines = (snap: OwnerSnapshot, command: string): string[] =>
  Object.entries(snap).map(([slot, entry]) =>
    entry.owner === "agent"
      ? `floor: ${slot} held by you (${entry.edits} ${entry.edits === 1 ? "edit" : "edits"}) — run \`${command} ${slot === "/" ? "done" : `done ${slot}`}\` when finished`
      : `floor: ${slot} reclaimed by person — ask before running \`${command} ${slot === "/" ? "resume" : `resume ${slot}`}\``
  )

export type Door = {
  server: Server
  close(): Promise<void>
  /** A file the page may be made of changed: the open pages are told to load again if the page is no longer the one they hold. */
  refresh(file: string): Promise<void>
  /** A line about the root's own code, told to the open pages and said first in the agent's next answer unless `agent` is false. */
  note(line: string, agent?: boolean): void
  /** The runtime goes to sleep: the open pages are told, before their streams end. */
  asleep(): void
}

export function door<M>(running: Running<M>, options: DoorOptions): Door {
  const ui = options.ui
  const uiDir = () => (typeof ui === "function" ? undefined : typeof ui === "string" ? ui : fileURLToPath(ui))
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
  const pushOwners = (snap: OwnerSnapshot) => {
    const event = `event: owner\ndata: ${JSON.stringify(snap)}\n\n`

    for (const res of streams) res.write(event)
  }
  const floor = ownership({
    command,
    ...(options.leaseMs !== undefined && { leaseMs: options.leaseMs }),
    ...(options.now && { now: options.now }),
    onChange: pushOwners,
  })
  const rootView = () => {
    try {
      return running.read("/", actorText)
    } catch {
      return undefined
    }
  }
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
  const told = (answer: string) => {
    const line = said

    said = undefined

    return line === undefined ? answer : answer ? `${line}\n${answer}` : line
  }
  const change = () => `event: change\ndata: ${JSON.stringify({ version: running.version(), jobs: running.jobs() })}\n\n`
  const ownerEvent = () => `event: owner\ndata: ${JSON.stringify(floor.snapshot())}\n\n`
  const healthEvent = (line: string) => `event: health\ndata: ${JSON.stringify({ text: line })}\n\n`
  let health: { line: string; at: number } | undefined

  running.subscribe(() => {
    const view = rootView()
    const tabs = tabsIn(view)

    if (tabs.length || (view && typeof view === "object" && !Array.isArray(view) && Array.isArray((view as { tabs?: unknown }).tabs))) {
      floor.prune(tabs.map((t) => t.at))
    }
    for (const res of streams) res.write(change())
  })

  const resolvePart = (partParam?: string | null, pathParam?: string | null): string | undefined => {
    if (partParam) return partParam
    if (pathParam) return running.partOf(pathParam)

    return running.partOf("/")
  }

  const server = createServer(async (req, res) => {
    const port = (server.address() as { port: number } | null)?.port ?? 0
    const program = same(req.headers[SERVICE_HEADER], options.identity.token)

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
      if (program || !r.plain) options.woken?.(signalOf(r))
    }

    if (path === "/_/visible" && request.method === "POST" && !request.plain && !request.probe) {
      if (streams.size) options.woken?.("visible")
      res.writeHead(204)

      return res.end()
    }
    const sleep = request.plain && request.method === "POST" && path === "/_/close"

    if (!sleep) wake(request)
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
      const reply = (status: number, value: string) => {
        res.writeHead(status, { "content-type": "text/plain" })
        res.end(value)
      }

      if (!program) return reply(401, "service token required")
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
        if (req.method === "POST" && path === "/_/owner") {
          const parsed = JSON.parse((await body(req)) || "{}") as { do?: unknown; path?: unknown }
          const targetPath = typeof parsed.path === "string" ? parsed.path : "/"
          const slot = floor.slotOf(rootView(), targetPath)

          if (parsed.do === "done") {
            const released = floor.agentDone(slot)

            for (const s of released) await running.seal(running.partOf(s))
            if (!released.length) await running.seal(running.partOf(targetPath))

            return reply(200, told(released.length ? `done: released ${released.join(", ")}` : "done"))
          }
          if (parsed.do === "resume") {
            const resumed = floor.agentResume(slot)
            const diffLines = slot && slot !== "/" ? text.pullTab(slot, []) : text.pull()
            const lead = resumed.length ? [`resumed ${resumed.join(", ")}`] : ["ready"]

            return reply(200, told([...lead, ...diffLines].join("\n")))
          }

          return reply(400, "owner action must be done or resume")
        }
        if (req.method === "GET" && path === "/_/past") {
          const target = resolvePart(url.searchParams.get("part"), url.searchParams.get("path"))

          if (target === undefined) return reply(400, "name a tab path for past, e.g. past /notes")

          return reply(200, told(formatPast(running.past(target))))
        }
        if (req.method === "POST" && path === "/_/past") {
          const parsed = JSON.parse((await body(req)) || "{}") as { do?: unknown; part?: unknown; path?: unknown; n?: unknown }
          const targetPath = typeof parsed.path === "string" ? parsed.path : "/"
          const slot = floor.slotOf(rootView(), targetPath)
          const blocked = floor.agentCanWrite(slot)

          if (blocked) return reply(409, told(`refused: ${blocked.refused}`))
          const target = resolvePart(typeof parsed.part === "string" ? parsed.part : null, targetPath)

          if (target === undefined) return reply(400, "name a tab path, e.g. undo /notes")

          const cannot =
            parsed.do === "undo"
              ? await running.undo(target, actorText)
              : parsed.do === "redo"
                ? await running.redo(target, actorText)
                : parsed.do === "reset"
                  ? await running.reset(target, actorText)
                  : parsed.do === "goto" && typeof parsed.n === "number"
                    ? await running.goto(parsed.n, target, actorText)
                    : "past action must be undo, redo, reset, or goto"

          if (cannot) return reply(409, told(`refused: ${cannot}`))

          return reply(200, told(formatPast(running.past(target))))
        }
        if (req.method === "GET" && path === "/_/wait") {
          const seconds = Number(url.searchParams.get("seconds") ?? 600)

          if (!Number.isFinite(seconds) || seconds < 0) return reply(400, "seconds must be a nonnegative number")

          const due = () => text.changed().length > 0

          if (!due() && said === undefined)
            await new Promise<void>((done) => {
              const finish = () => {
                clearTimeout(timer)
                unsubscribe()
                noted.delete(finish)
                res.off("close", finish)
                done()
              }
              const unsubscribe = running.subscribe(() => {
                if (due()) finish()
              })
              const timer = setTimeout(finish, seconds * 1000)

              noted.add(finish)
              res.once("close", finish)
            })
          if (res.destroyed) return

          return reply(200, told(text.pull().join("\n") || (said === undefined ? "nothing changed" : "")))
        }
        if (req.method === "GET") {
          const currentRoot = rootView()
          const slot = floor.slotOf(currentRoot, path)
          const check = floor.agentRead(slot, actorText)

          if ("refused" in check) return reply(409, told(`refused: ${check.refused}`))

          const view = running.read(path, actorText) ?? factAt(path)
          const open = path === "/" && url.searchParams.has("open")
          const lines = view === undefined ? [running.absent(path)] : textView(view, path, command)
          const use = path !== "/" ? [] : open ? (options.opened?.() ?? [`${options.about?.root} ${options.about?.version}`]) : (options.opened?.().slice(1) ?? [])
          const bodyLines =
            view === undefined
              ? lines
              : path === "/"
                ? [...use, ...text.pull(lines), ...floorLines(floor.snapshot(), command)]
                : text.pullTab(path, lines)
          const out = [...bodyLines, ...(check.steer ? [check.steer] : [])].join("\n")

          return reply(view === undefined ? 404 : 200, told(out))
        }
        if (req.method === "POST") {
          const call = JSON.parse(await body(req))

          if (!call || typeof call.handle !== "string") return reply(400, "a call names a handle")

          const refusing = options.refusing?.()

          if (refusing) return reply(409, told(`refused: ${refusing}`))

          const currentRoot = rootView()
          const slot = floor.slotOf(currentRoot, path)
          const blocked = floor.agentCanWrite(slot)

          if (blocked) return reply(409, told(`refused: ${blocked.refused}`))

          const before = running.read(path, actorText)
          const args = textArgs(before, call.handle, call.args ?? {})
          const id = req.headers[CALL_ID_HEADER]
          const answer = await running.call(path, call.handle, args, actorText, typeof id === "string" && id ? id : undefined)
          const heard = { path, handle: call.handle, args, actor: actorText, ...(answer.outcome === "refused" && { refused: answer.reason }) }

          for (const stream of streams) stream.write(`event: call\ndata: ${JSON.stringify(heard)}\n\n`)
          if (answer.outcome === "refused") return reply(409, told(`refused: ${answer.reason}`))

          const acquired = floor.agentWrite(slot, actorText)
          const steer = "steer" in acquired && acquired.steer ? [acquired.steer] : []
          const diffLines = text.diff(before, answer.view, path)
          const result = [...(diffLines.length ? diffLines : ["nothing changed"]), ...steer].join("\n")

          return reply(200, told(result))
        }

        return reply(405, `${req.method} is not a door`)
      } catch (error) {
        return reply(409, `refused: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    // ── JSON control endpoints (browser & programs) ──
    const actor = program && typeof req.headers[ACTOR_HEADER] === "string" ? req.headers[ACTOR_HEADER] : "person"
    const isAgent = actor === actorText

    if (req.method === "GET" && path === "/_/owners") return json(res, 200, floor.snapshot())
    if (req.method === "POST" && path === "/_/owner") {
      let parsed: { do?: unknown; path?: unknown } = {}

      try {
        parsed = JSON.parse((await body(req)) || "{}") as typeof parsed
      } catch {
        return json(res, 400, { error: "body must be JSON" })
      }
      const targetPath = typeof parsed.path === "string" ? parsed.path : "/"
      const slot = floor.slotOf(rootView(), targetPath)

      if (parsed.do === "take" && !isAgent) {
        if (!slot) return json(res, 400, { error: "name a tab path to take control of" })
        const took = floor.personTake(slot)

        if (took) await running.seal(running.partOf(targetPath))

        return json(res, 200, { took, owners: floor.snapshot() })
      }
      if (parsed.do === "done" && isAgent) {
        const released = floor.agentDone(slot)

        for (const s of released) await running.seal(running.partOf(s))

        return json(res, 200, { released, owners: floor.snapshot() })
      }
      if (parsed.do === "resume" && isAgent) {
        const resumed = floor.agentResume(slot)

        return json(res, 200, { resumed, owners: floor.snapshot() })
      }

      return json(res, 400, { error: "invalid owner action" })
    }
    if (req.method === "GET" && path === "/_/past") {
      const target = resolvePart(url.searchParams.get("part"), url.searchParams.get("path"))

      return json(res, 200, target !== undefined ? running.past(target) : { list: [] })
    }
    if (req.method === "POST" && path === "/_/past") {
      let parsed: { do?: unknown; part?: unknown; path?: unknown; n?: unknown } = {}

      try {
        parsed = JSON.parse((await body(req)) || "{}") as typeof parsed
      } catch {
        return json(res, 400, { error: "body must be JSON" })
      }
      const targetPath = typeof parsed.path === "string" ? parsed.path : "/"
      const slot = floor.slotOf(rootView(), targetPath)

      if (!isAgent) {
        const take = req.headers[TAKE_HEADER] !== undefined
        const check = floor.personWrite(slot, take)

        if (check.blocked) return json(res, 409, { outcome: "refused", reason: `agent is editing ${check.slot}`, owner: "agent", slot: check.slot, edits: check.edits, since: check.since })
        if (check.took) await running.seal(running.partOf(targetPath))
      } else {
        const blocked = floor.agentCanWrite(slot)

        if (blocked) return json(res, 409, { outcome: "refused", reason: blocked.refused })
      }

      const target = resolvePart(typeof parsed.part === "string" ? parsed.part : null, targetPath)

      if (target === undefined) return json(res, 400, { error: "unknown part" })
      const cannot =
        parsed.do === "undo"
          ? await running.undo(target, actor)
          : parsed.do === "redo"
            ? await running.redo(target, actor)
            : parsed.do === "reset"
              ? await running.reset(target, actor)
              : parsed.do === "goto" && typeof parsed.n === "number"
                ? await running.goto(parsed.n, target, actor)
                : "past action must be undo, redo, reset, or goto"

      if (cannot) return json(res, 409, { cannot })

      return json(res, 200, running.past(target))
    }

    if (path.startsWith("/_/")) {
      if (hosting()) return (await host()).assets(req, res, () => json(res, 404, { error: `nothing at ${path}` }))

      const dir = uiDir()
      const file = dir && normalize(join(dir, path.slice(3)))

      if (!file || !file.startsWith(dir!) || !existsSync(file)) return json(res, 404, { error: `nothing at ${path}` })
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" })

      return res.end(readFileSync(file))
    }

    if (html) {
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

      const boot = island({ version, owners: floor.snapshot(), views })

      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" })

      return res.end(served.html.replace("</head>", () => `${boot}${about()}</head>`))
    }

    if (req.method === "GET" && wants(req, "text/event-stream")) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
      res.write(change())
      res.write(ownerEvent())
      if (health && Date.now() - health.at < NOTE_MS) res.write(healthEvent(health.line))
      streams.add(res)
      req.on("close", () => streams.delete(res))

      return
    }
    if (req.method === "GET") {
      try {
        if (isAgent) {
          const slot = floor.slotOf(rootView(), path)
          const check = floor.agentRead(slot, actorText)

          if ("refused" in check) return json(res, 409, { outcome: "refused", reason: check.refused })
        }

        const fact = () => {
          const found = isAgent ? factAt(path) : undefined

          return found && Object.values(found)[0]
        }
        const view = running.read(path, actor) ?? fact()

        if (path === "/" && isAgent && view !== undefined) text.seen()

        return view === undefined ? json(res, 404, { error: running.absent(path) }) : json(res, 200, revealed(view))
      } catch (error) {
        return json(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    }
    if (req.method === "POST") {
      let call: { handle?: unknown; args?: unknown }

      try {
        call = JSON.parse((await body(req)) || "{}") as typeof call
      } catch {
        return json(res, 400, { error: "a call is JSON: { handle, args }" })
      }
      if (typeof call.handle !== "string") return json(res, 400, { error: "a call names a handle" })

      const refusing = options.refusing?.()

      if (refusing) return json(res, 409, { outcome: "refused", reason: refusing })

      const slot = floor.slotOf(rootView(), path)

      if (isAgent) {
        const blocked = floor.agentCanWrite(slot)

        if (blocked) return json(res, 409, { outcome: "refused", reason: blocked.refused })
      } else {
        const take = req.headers[TAKE_HEADER] !== undefined
        const check = floor.personWrite(slot, take)

        if (check.blocked) {
          return json(res, 409, {
            outcome: "refused",
            reason: `agent is editing ${check.slot}`,
            owner: "agent",
            slot: check.slot,
            edits: check.edits,
            since: check.since,
          })
        }
        if (check.took) await running.seal(running.partOf(path))
      }

      const id = req.headers[CALL_ID_HEADER]
      const answer = await running.call(path, call.handle, (call.args ?? {}) as Args, actor, typeof id === "string" && id ? id : undefined)
      const heard = { path, handle: call.handle, args: call.args ?? {}, actor, ...(answer.outcome === "refused" && { refused: answer.reason }) }

      if (isAgent && answer.outcome === "written") floor.agentWrite(slot, actorText)
      for (const stream of streams) stream.write(`event: call\ndata: ${JSON.stringify(heard)}\n\n`)

      return json(res, answer.outcome === "written" ? 200 : 409, answer.outcome === "written" ? { ...answer, view: revealed(answer.view) } : answer)
    }

    return json(res, 405, { error: `${req.method} is not a door` })
  })

  const ended = async (held: ReturnType<UiHosting> | undefined) => {
    if (held) await Promise.race([held.then((h) => h.close()).catch(() => {}), new Promise<void>((done) => setTimeout(done, 3000).unref())])
  }

  return {
    server,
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
      floor.close()
      for (const res of streams) res.end()
      streams.clear()
      await ended(hosted)

      const closed = new Promise<void>((done) => server.close(() => done()))

      server.closeAllConnections()
      await closed
    },
  }
}
