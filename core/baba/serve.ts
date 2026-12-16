// Standalone baba server (`serveBaba`) for process-isolated baba packages.
// Binds `127.0.0.1:<BABAVOSS_SURFACE_PORT || 0>`, serves HTTP JSON views, action calls, SSE change/notice streams,
// health checks (`/_/health`), and optional standalone UI assets (`/_/*` + HTML). Announces readiness with one JSON
// handshake line on stdout (`{"baba":1,"token":"...","url":"...","description":"...","capabilities":[...]}`) and
// exits cleanly on `SIGTERM`, `SIGINT`, or parent-process `stdin` EOF (cross-platform macOS & Linux orphan guard).
// It runs the code it started with: once a file it loaded is no longer what was loaded, wherever the file is, its
// streams are told `code { file }`, once, and the host says so or starts again, as its mode has it (runtime.ts).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { tmpdir } from "node:os"
import { dirname, extname, join, normalize, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { island } from "../../host/runtime/boot.ts"
import { admitted, foreign } from "../../host/runtime/door.ts"
import { changedFile, loaded } from "../../host/runtime/runtime.ts"
import { ACTOR_HEADER, SERVICE_HEADER, sameSecret } from "../../host/runtime/service.ts"
import { modelPorts } from "../../host/runtime/state/state.ts"
import { buildBabaUi, MIME_TYPES } from "./bundle.ts"
import { BodyTooLargeError, readText } from "./http.ts"
import { run, type Noticed, type Ports } from "./run.ts"
import type { Baba } from "./baba.ts"
import { revealed, type Args } from "./view.ts"

export const HANDSHAKE_VERSION = 1 as const
export const HEALTH_PATH = "/_/health"
export const EVENTS_PATH = "/_/events"
/** Request header asking the baba server to return raw views with `detail()` markers intact (for shell `/` present). */
export const RAW_HEADER = "babavoss-raw"

export type BabaHandshake = {
  baba: typeof HANDSHAKE_VERSION
  token: string
  url: string
  description: string
  capabilities: string[]
}

export type ServeOptions = {
  /** Directory containing the baba's `ui/index.tsx` (optional: headless babas omit it). */
  ui?: string | URL
  /** Loopback port to bind; defaults to `BABAVOSS_SURFACE_PORT` or `0` (ephemeral). */
  port?: number
  /** Directory to persist model state; defaults to `BABAVOSS_STATE_DIR` (ephemeral in-memory when omitted). */
  stateDir?: string
  /** Handshake/auth token; defaults to `BABAVOSS_TOKEN` or a generated UUID. */
  token?: string
  /** Base path prefix when mounted behind the shell reverse proxy (e.g. `/_s/canvas`); defaults to `BABAVOSS_BASE_PATH` or `""`. */
  basePath?: string
  /** Dev mode (rebuild UI on edits); defaults to `BABAVOSS_DEV === "1"`. */
  dev?: boolean
  /** Write the 1-line JSON handshake to stdout once listening; defaults to `true`. */
  announce?: boolean
  /** Exit cleanly when `process.stdin` closes (parent supervisor died); defaults to `BABAVOSS_SUPERVISED === "1"`. */
  watchStdin?: boolean
  /** Install `SIGTERM`/`SIGINT` shutdown handlers; defaults to `true`. */
  handleSignals?: boolean
  /** Log destination (always stderr by default so stdout stays reserved for the handshake). */
  log?: (line: string) => void
}

export type ServedBaba = {
  url: string
  port: number
  token: string
  server: Server
  handshake: BabaHandshake
  close(): Promise<void>
}

const CODE_CHECK_DEV_MS = 750
const CODE_CHECK_NORMAL_MS = 2_000
const MAX_NOTICE_BUCKETS = 32
/** How long after its handshake a baba starts to build its page, so the host's first asks are answered first. */
const WARM_AFTER_MS = 250

const wants = (req: IncomingMessage, type: string) => (req.headers.accept ?? "").split(",").some((part) => part.trim().startsWith(type))

const sendJson = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  res.end(JSON.stringify(value))
}

const escapeAttr = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

const formatBuildError = (error: unknown): string => {
  if (error instanceof AggregateError) {
    const details = error.errors
      .map((entry) => {
        if (entry && typeof entry === "object") {
          const msg = "message" in entry && typeof entry.message === "string" ? entry.message : String(entry)
          const pos =
            "position" in entry && entry.position && typeof entry.position === "object" ? (entry.position as { file?: string; line?: number }) : undefined

          return pos?.file ? `${pos.file}${pos.line ? `:${pos.line}` : ""}: ${msg}` : msg
        }

        return String(entry)
      })
      .filter(Boolean)

    return details.length ? `${error.message}: ${details.join("\n")}` : error.message
  }

  return error instanceof Error ? error.message : String(error)
}

const here = dirname(fileURLToPath(import.meta.url))
const frameworkDirs = ["core", "ui", "host"].map((dir) => resolve(here, "../..", dir))

/**
 * On-demand + eagerly-warmed standalone UI bundler for a single baba package (`ui/index.tsx` → `dist/`).
 * Caches built bundles keyed by source stamp so re-opening an unchanged baba is instant: under the host, in the home's
 * `cache/baba-ui/<ui, base path and mode>`, which every session shares, as the shell's page is (hosting.ts); else in
 * `<stateDir>/ui-cache`.
 * The stamp is of every file of `ui/` and of the framework, and of each file the build says it was made of, wherever it
 * is: the baba's own `src/`, another package of the repository, an installed one.
 */
function createUiHost(uiDir: string, basePath: string, dev: boolean, stateDir: string | undefined, log: (line: string) => void) {
  const prebuilt = join(uiDir, "dist")
  const home = process.env.BABAVOSS_HOME
  const persistentDir = home
    ? join(home, "cache", "baba-ui", Bun.hash(`${uiDir}|${basePath}|${dev}`).toString(16))
    : stateDir
      ? join(stateDir, "ui-cache")
      : undefined
  const persistentStamp = persistentDir ? join(persistentDir, ".stamp") : undefined
  let built: { dir: string; stamp: string; inputs: string[]; persistent: boolean } | undefined
  let failed: { stamp: string; why: string } | undefined
  let pending: Promise<void> | undefined
  let closed = false

  const stampOf = (dir: string): string => {
    if (!existsSync(dir)) return ""

    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !["node_modules", ".git", "dist", ".state"].includes(entry.name))
      .map((entry) => {
        const p = join(dir, entry.name)

        return entry.isDirectory() ? stampOf(p) : `${p}:${statSync(p).mtimeMs}`
      })
      .join(";")
  }

  const timeOf = (file: string) => {
    try {
      return statSync(file).mtimeMs
    } catch {
      return ""
    }
  }
  const stampWith = (inputs: string[]) =>
    `${basePath}|${stampOf(uiDir)}|${frameworkDirs.map(stampOf).join("|")}|${inputs.map((file) => `${file}:${timeOf(file)}`).join(";")}`
  /** The build kept on disk by a process before this one, with its stamp and what it was made of. */
  const kept = (): typeof built => {
    if (!persistentDir || !persistentStamp || !existsSync(join(persistentDir, "index.html"))) return undefined
    try {
      const { stamp, inputs } = JSON.parse(readFileSync(persistentStamp, "utf8")) as { stamp: string; inputs: string[] }

      return { dir: persistentDir, stamp, inputs, persistent: true }
    } catch {
      return undefined
    }
  }

  /**
   * The directory of the page as built. `again` tries a build that failed once more: what mended it may be a file its
   * stamp does not know, as one imported for the first time.
   */
  const ensure = async (again = false): Promise<string> => {
    if (closed) throw new Error("baba UI host is closed")
    if (existsSync(join(prebuilt, "index.html"))) return prebuilt
    if (pending) await pending
    if (!dev && built) return built.dir

    // A build stands while what it was made of is as it was: this process's last build, or the one kept on disk.
    const last = built ?? kept()
    const stamp = stampWith(last?.inputs ?? [])

    if (last?.stamp === stamp) return (built = last).dir
    if (!again && failed?.stamp === stamp) throw new Error(failed.why)

    pending = (async () => {
      // Built beside the cache it is renamed to, on the same disk, as a rename across disks fails.
      let tmpOut: string

      try {
        if (!persistentDir) throw new Error("no cache")
        mkdirSync(dirname(persistentDir), { recursive: true })
        tmpOut = mkdtempSync(join(dirname(persistentDir), ".build-"))
      } catch {
        tmpOut = mkdtempSync(join(tmpdir(), "babavoss-baba-ui-"))
      }
      let inputs: string[]

      try {
        inputs = await buildBabaUi(uiDir, tmpOut, basePath, { dev })
      } catch (error) {
        rmSync(tmpOut, { recursive: true, force: true })
        failed = { stamp, why: formatBuildError(error) }
        log(`baba UI build failed: ${failed.why}`)

        return
      }

      // A file that changed while it was built leaves the stamp unlike the one taken before, and the next look builds again.
      const made = stamp === stampWith(last?.inputs ?? []) ? stampWith(inputs) : ""
      let finalDir = tmpOut
      let isPersistent = false

      if (persistentDir && persistentStamp) {
        try {
          mkdirSync(dirname(persistentDir), { recursive: true })
          rmSync(persistentDir, { recursive: true, force: true })
          renameSync(tmpOut, persistentDir)
          writeFileSync(persistentStamp, JSON.stringify({ stamp: made, inputs }))
          finalDir = persistentDir
          isPersistent = true
        } catch {
          // Cross-device rename fallback: serve from tmpOut cleanly.
        }
      }

      const prev = built

      failed = undefined
      built = { dir: finalDir, stamp: made, inputs, persistent: isPersistent }
      if (prev && !prev.persistent && prev.dir !== finalDir) rmSync(prev.dir, { recursive: true, force: true })
    })().finally(() => {
      pending = undefined
    })

    await pending
    if (failed || !built) throw new Error(failed?.why ?? "baba UI was not built")

    return built.dir
  }

  return {
    /** Starts bundling in the background right after process boot so the first HTML request hits a warm cache. */
    warm() {
      if (closed) return
      void ensure().catch(() => {})
    },
    async page(): Promise<string> {
      const dir = await ensure(true)

      return readFileSync(join(dir, "index.html"), "utf8")
    },
    async asset(subPath: string, res: ServerResponse): Promise<boolean> {
      const dir = await ensure()
      const file = normalize(join(dir, decodeURIComponent(subPath)))

      if (!file.startsWith(dir + sep) || !existsSync(file)) return false
      res.writeHead(200, {
        "content-type": MIME_TYPES[extname(file)] ?? "application/octet-stream",
        "cache-control": "public, max-age=31536000, immutable",
      })
      res.end(readFileSync(file))

      return true
    },
    close() {
      closed = true
      if (built && !built.persistent) {
        rmSync(built.dir, { recursive: true, force: true })
      }
      built = undefined
    },
  }
}

/**
 * Serves a baba in its own loopback HTTP + SSE process (`src/serve.ts` entry for `baba/package.json` `"baba".serve`).
 * Binds `127.0.0.1:<BABAVOSS_SURFACE_PORT || 0>`, announces readiness with one JSON handshake line echoing `BABAVOSS_TOKEN`
 * on stdout + `/_/health`, builds/serves `options.ui` (`ui/index.tsx` + optional `ui/styles.css`), and exits cleanly if `stdin` closes.
 * For repo-backed babas, read the active workspace root from `process.env.BABAVOSS_PROJECT_DIR ?? process.cwd()`.
 * What must outlive the session is the baba's own to write, as files under `process.env.BABAVOSS_PROJECT_STATE_DIR`
 * (`~/.baba/projects/<hash>/babas/<name>/`, shared by the project's worktrees; unset outside a session).
 */
export async function serveBaba<M, E extends { kind: string }, C>(
  baba: Baba<M, E, C>,
  options: ServeOptions = {}
): Promise<ServedBaba> {
  const log = options.log ?? ((line: string) => console.error(line))
  const envPort = process.env.BABAVOSS_SURFACE_PORT ? Number(process.env.BABAVOSS_SURFACE_PORT) : undefined
  const port = options.port ?? (envPort !== undefined && Number.isInteger(envPort) && envPort >= 0 ? envPort : 0)
  const envToken = process.env.BABAVOSS_TOKEN
  const token = options.token ?? (envToken && envToken.length > 0 ? envToken : crypto.randomUUID())
  const enforceToken = Boolean(options.token || envToken)
  const stateDir = options.stateDir ?? process.env.BABAVOSS_STATE_DIR
  const basePath = (options.basePath ?? process.env.BABAVOSS_BASE_PATH ?? "").replace(/\/$/, "")
  const dev = options.dev ?? process.env.BABAVOSS_DEV === "1"
  const announce = options.announce ?? true
  const watchStdin = options.watchStdin ?? process.env.BABAVOSS_SUPERVISED === "1"
  const handleSignals = options.handleSignals ?? true
  const uiDir = options.ui ? (typeof options.ui === "string" ? resolve(options.ui) : fileURLToPath(options.ui)) : undefined
  const uiHost = uiDir ? createUiHost(uiDir, basePath, dev, stateDir, log) : undefined

  const ports: Ports<M> = stateDir ? { ...modelPorts(stateDir), log } : { load: () => undefined, save: () => {}, log }
  const running = run(baba, ports)
  const streams = new Set<ServerResponse>()
  const noticesByVersion = new Map<number, Noticed[]>()

  const isWorking = (): boolean => {
    try {
      return running.active() > 0 || (baba.working?.(running.model()) ?? false)
    } catch {
      return false
    }
  }

  const changeFrame = () =>
    `event: change\ndata: ${JSON.stringify({
      version: running.version(),
      jobs: running.jobs(),
      working: isWorking(),
      ...(running.cause() && { cause: running.cause() }),
    })}\n\n`

  running.notices((notice) => {
    const version = running.version()
    const bucket = noticesByVersion.get(version)

    if (bucket) bucket.push(notice)
    else noticesByVersion.set(version, [notice])
    if (noticesByVersion.size > MAX_NOTICE_BUCKETS) {
      const oldest = noticesByVersion.keys().next().value

      if (oldest !== undefined) noticesByVersion.delete(oldest)
    }

    const frame = `event: notice\ndata: ${JSON.stringify(notice)}\n\n`

    for (const stream of streams) stream.write(frame)
  })

  running.subscribe(() => {
    const frame = changeFrame()

    for (const stream of streams) stream.write(frame)
  })

  // Its code is what it loaded, and what it loads later: a stream that opens once a file of it changed is told as it opens.
  const code = loaded(Bun.main)
  const codeFrame = (file: string) => `event: code\ndata: ${JSON.stringify({ file })}\n\n`
  let stale: string | undefined
  const checkCode = () => {
    if (stale) return
    stale = changedFile(loaded(Bun.main, code))
    if (!stale) return
    clearInterval(looking)
    for (const stream of streams) stream.write(codeFrame(stale))
  }
  const looking = setInterval(() => {
    if (streams.size === 0) return
    checkCode()
  }, dev ? CODE_CHECK_DEV_MS : CODE_CHECK_NORMAL_MS)

  looking.unref()

  const server = createServer(async (req, res) => {
    const serverPort = (server.address() as { port: number } | null)?.port ?? 0

    if (!admitted(req, serverPort)) return sendJson(res, 403, { error: "loopback only" })

    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const path = url.pathname
    const authed = sameSecret(req.headers[SERVICE_HEADER], token)

    if (authed) res.setHeader(SERVICE_HEADER, token)
    if (enforceToken && !authed) return sendJson(res, 401, { error: "service token required" })
    if (!authed && foreign(req)) return sendJson(res, 403, { error: "cross-site request rejected" })

    if (req.method === "GET" && path === HEALTH_PATH) {
      checkCode()

      const rawRoutes = "routes" in baba.view ? (baba.view as unknown as { routes?: unknown }).routes : undefined
      const declaredRoutes = Array.isArray(rawRoutes) ? rawRoutes.filter((r): r is string => typeof r === "string") : undefined
      const declaredActions = "actions" in baba.view ? (baba.view as unknown as { actions?: unknown }).actions : undefined

      return sendJson(res, 200, {
        ok: true,
        baba: HANDSHAKE_VERSION,
        token,
        description: baba.description,
        version: running.version(),
        working: isWorking(),
        ...(declaredRoutes && { routes: declaredRoutes }),
        ...(Array.isArray(declaredActions) && { actions: declaredActions }),
      })
    }

    if (req.method === "GET" && (path === EVENTS_PATH || wants(req, "text/event-stream"))) {
      checkCode()
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
      res.write(changeFrame())
      if (stale) res.write(codeFrame(stale))
      streams.add(res)
      req.on("close", () => streams.delete(res))

      return
    }

    if (req.method === "GET" && path.startsWith("/_/")) {
      if (!uiHost) return sendJson(res, 404, { error: `nothing at ${path}` })
      try {
        const served = await uiHost.asset(path.slice(3), res)

        if (!served) return sendJson(res, 404, { error: `nothing at ${path}` })

        return
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    }

    const html = req.method === "GET" && wants(req, "text/html") && !wants(req, "application/json")

    if (html) {
      if (!uiHost) {
        res.writeHead(404, { "content-type": "text/plain" })

        return res.end("this baba has no UI")
      }
      try {
        const rawHtml = await uiHost.page()
        const views: Record<string, unknown> = {}

        for (const at of path === "/" ? ["/"] : ["/", path]) {
          try {
            const v = running.read(at, "person")

            if (v !== undefined) views[at] = revealed(v)
          } catch {}
        }

        const boot = island({ version: running.version(), views })
        const meta = `<meta name="babavoss:base" content="${escapeAttr(basePath)}">`

        res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" })

        return res.end(rawHtml.replace("</head>", () => `${boot}${meta}</head>`))
      } catch (error) {
        res.writeHead(500, { "content-type": "text/plain" })

        return res.end(error instanceof Error ? error.message : String(error))
      }
    }

    const actor = typeof req.headers[ACTOR_HEADER] === "string" && req.headers[ACTOR_HEADER] ? req.headers[ACTOR_HEADER] : "person"

    if (req.method === "GET") {
      try {
        const view = running.read(path, actor)

        if (view === undefined) return sendJson(res, 404, { error: running.absent(path) })

        const raw = req.headers[RAW_HEADER] === "1"

        return sendJson(res, 200, raw ? view : revealed(view))
      } catch (error) {
        return sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    }

    if (req.method === "POST") {
      let body: { handle?: unknown; args?: unknown }

      try {
        body = JSON.parse((await readText(req)) || "{}") as typeof body
      } catch (error) {
        if (error instanceof BodyTooLargeError) return sendJson(res, 413, { error: error.message })

        return sendJson(res, 400, { error: "a call is JSON: { handle, args }" })
      }
      if (typeof body.handle !== "string") return sendJson(res, 400, { error: "a call names a handle" })

      const answer = await running.call(path, body.handle, (body.args ?? {}) as Args, actor)
      const version = running.version()
      const quiet = answer.outcome === "written" && Boolean(running.cause()?.quiet)
      const notices = answer.outcome === "written" ? (noticesByVersion.get(version) ?? []) : []

      if (answer.outcome === "written") noticesByVersion.delete(version)

      const callEvent = {
        path,
        handle: body.handle,
        args: body.args ?? {},
        actor,
        ...(answer.outcome === "refused" && { refused: answer.reason }),
      }

      for (const stream of streams) stream.write(`event: call\ndata: ${JSON.stringify(callEvent)}\n\n`)
      if (answer.outcome === "refused") return sendJson(res, 409, answer)

      const raw = req.headers[RAW_HEADER] === "1"

      return sendJson(res, 200, {
        outcome: "written",
        version,
        view: raw ? answer.view : revealed(answer.view),
        ...(quiet && { quiet: true }),
        ...(notices.length && { notices }),
      })
    }

    return sendJson(res, 405, { error: `${req.method} is not allowed` })
  })

  await new Promise<void>((done, fail) => {
    server.once("error", fail)
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", fail)
      done()
    })
  })

  const boundPort = (server.address() as { port: number }).port
  const url = `http://127.0.0.1:${boundPort}`
  const handshake: BabaHandshake = {
    baba: HANDSHAKE_VERSION,
    token,
    url,
    description: baba.description,
    capabilities: ["http", "sse", ...(uiDir ? ["ui"] : [])],
  }

  let warmTimer: ReturnType<typeof setTimeout> | undefined
  let closing: Promise<void> | undefined
  const close = () =>
    (closing ??= (async () => {
      clearInterval(looking)
      if (warmTimer) clearTimeout(warmTimer)
      for (const stream of streams) stream.end()
      streams.clear()
      uiHost?.close()

      const serverClosed = new Promise<void>((done) => server.close(() => done()))

      server.closeAllConnections()
      await Promise.all([serverClosed, running.stop()])
    })())

  const shutdown = async () => {
    const hard = setTimeout(() => process.exit(0), 2_000)

    hard.unref()
    await close().catch(() => {})
    clearTimeout(hard)
    process.exit(0)
  }

  if (watchStdin) {
    process.stdin.resume()
    const onParentGone = () => void shutdown()

    process.stdin.once("end", onParentGone)
    process.stdin.once("close", onParentGone)
  }
  if (handleSignals) {
    process.once("SIGTERM", () => void shutdown())
    process.once("SIGINT", () => void shutdown())
  }
  if (announce) process.stdout.write(`${JSON.stringify(handshake)}\n`)
  // The UI bundle is warmed once the host has had its first answers: a build holds this process's loop while it compiles,
  // and the host asks for its health and its views at once. A page asked for before then is built as it is asked.
  if (uiHost) {
    warmTimer = setTimeout(() => uiHost.warm(), WARM_AFTER_MS)
    warmTimer.unref()
  }

  return { url, port: boundPort, token, server, handshake, close }
}
