// Process supervisor for standalone baba packages: spawns each baba lazily in its own POSIX process group
// (macOS & Linux), verifies its 1-line stdout JSON handshake and `/_/health` token (`IFF` valid), streams its SSE
// changes/notices, reverse-proxies `/_s/<name>/*` on the shell's single port, detects crashes with captured stderr,
// supports 1-click restarts, and tears down cleanly via stdin EOF + PGID SIGTERM -> grace -> SIGKILL.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { dirname, join, resolve } from "node:path"
import { spawn, type ChildProcess } from "node:child_process"
import { setTimeout as sleep } from "node:timers/promises"
import { PACKAGE_SKILL, SKILL_BABA_SUBDIR, type ResolvedBaba } from "./manifest.ts"
import { BodyTooLargeError, readBody } from "../../core/baba/http.ts"
import type { DeclaredAction } from "../../core/baba/authoring.ts"
import type { Cause, Noticed } from "../../core/baba/run.ts"
import { EVENTS_PATH, HANDSHAKE_VERSION, HEALTH_PATH, RAW_HEADER, type BabaHandshake } from "../../core/baba/serve.ts"
import type { Args, View } from "../../core/baba/view.ts"
import { ACTOR_HEADER, SERVICE_HEADER } from "./service.ts"
import { AGENT, PERSON } from "../../core/session.ts"

/** The actor as a baba is told of it: the person, or an agent, never which one. */
const told = (actor: string) => (actor === PERSON ? PERSON : AGENT)

export const HANDSHAKE_TIMEOUT_MS = 10_000
export const STOP_GRACE_MS = 1_500
const MAX_STDERR_BYTES = 8 * 1024
const SSE_MAX_RECONNECTS = 5

export type SupervisedStatus =
  | { state: "stopped" }
  | { state: "starting" }
  | {
      state: "ready"
      url: string
      token: string
      pid: number
      description: string
      capabilities: string[]
      working: boolean
      routes?: string[]
      actions?: DeclaredAction[]
    }
  | { state: "broken"; error: string; stderr: string; exitCode?: number | null }

export type SupervisorEvent =
  | { kind: "status"; name: string; status: SupervisedStatus }
  /** `first`: the frame a stream opens with, which may stand for changes no frame told while the stream was down. */
  | { kind: "change"; name: string; version: number; working: boolean; cause?: Cause; first?: true }
  | { kind: "proxied-write"; name: string; version?: number; actor: string }
  | { kind: "notice"; name: string; notice: Noticed }
  /** A file the baba's process loaded is no longer what was loaded. */
  | { kind: "code"; name: string; file: string }

export type SupervisorOptions = {
  babas: ResolvedBaba[]
  stateDir: string
  /** Working project directory passed as `BABAVOSS_PROJECT_DIR` so global skills operate on the active repo. */
  projectRoot?: string
  /** Where the project's babas keep what outlives a session; each is handed `<dir>/<name>` as `BABAVOSS_PROJECT_STATE_DIR`. */
  projectStateDir?: string
  dev?: boolean
  handshakeTimeoutMs?: number
  stopGraceMs?: number
  log?: (line: string) => void
  onEvent?: (event: SupervisorEvent) => void
}

type Managed = {
  spec: ResolvedBaba
  status: SupervisedStatus
  child?: ChildProcess
  stopping?: boolean
  starting?: Promise<SupervisedStatus>
  sseAbort?: AbortController
  stderr: string
}

const isLoopbackUrl = (raw: unknown): raw is string => {
  if (typeof raw !== "string") return false
  try {
    const parsed = new URL(raw)

    return parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") && Number(parsed.port) > 0
  } catch {
    return false
  }
}

const appendTail = (current: string, chunk: string): string => {
  const next = current + chunk

  return next.length > MAX_STDERR_BYTES ? next.slice(-MAX_STDERR_BYTES) : next
}

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** Signals the child's entire POSIX process group (`-pid`), falling back to `pid` where PGID signalling is unavailable. */
const signalGroup = (pid: number, signal: NodeJS.Signals) => {
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      try {
        process.kill(pid, signal)
      } catch {}
    }
  }
}

/** Parses a verified handshake line; returns either the valid handshake or an explanation of why it failed. */
export function verifyHandshake(line: string, expectedToken: string): { ok: BabaHandshake } | { error: string } {
  let parsed: unknown

  try {
    parsed = JSON.parse(line)
  } catch {
    return { error: `invalid handshake JSON: ${line.slice(0, 160)}` }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: "handshake must be a JSON object" }

  const obj = parsed as Record<string, unknown>

  if (obj.baba !== HANDSHAKE_VERSION) return { error: `unsupported handshake version: ${String(obj.baba)}` }
  if (obj.token !== expectedToken) return { error: "handshake token mismatch" }
  if (!isLoopbackUrl(obj.url)) return { error: `handshake url must be loopback http://127.0.0.1:<port>, got ${String(obj.url)}` }

  const description = typeof obj.description === "string" ? obj.description : ""
  const capabilities = Array.isArray(obj.capabilities) ? obj.capabilities.filter((x): x is string => typeof x === "string") : []

  return {
    ok: {
      baba: HANDSHAKE_VERSION,
      token: expectedToken,
      url: obj.url.replace(/\/$/, ""),
      description,
      capabilities,
    },
  }
}

const isWorkspaceRoot = (dir: string): boolean => {
  const pkgFile = join(dir, "package.json")

  if (!existsSync(pkgFile)) return false
  try {
    const parsed = JSON.parse(readFileSync(pkgFile, "utf8")) as { workspaces?: unknown; devDependencies?: Record<string, unknown> }

    return Boolean(parsed.workspaces) || parsed.devDependencies?.babavoss === "link:."
  } catch {
    return false
  }
}

/** A package's own path, past any link to it: a skill linked into a project resolves from where its files are. */
const realOf = (dir: string): string => {
  try {
    return realpathSync(dir)
  } catch {
    return resolve(dir)
  }
}

const hasInstalledPackage = (fromDir: string, pkgName: string): boolean => {
  const resolved = realOf(fromDir)

  if (existsSync(join(resolved, "node_modules", pkgName))) return true
  for (let cursor = dirname(resolved); ; cursor = dirname(cursor)) {
    if (isWorkspaceRoot(cursor) && existsSync(join(cursor, "node_modules", pkgName))) return true
    if (cursor === dirname(cursor)) return false
  }
}

/** This package, whose SDK its own bundled baba, the root skill's, runs on. */
const PACKAGE_ROOT = join(import.meta.dir, "../..")
const OWN_BABA = join(PACKAGE_SKILL, SKILL_BABA_SUBDIR)

/**
 * Links this package's SDK and its runtime peers into its own bundled baba's `node_modules`, so it runs at once, offline.
 * An installed package has no node_modules/babavoss of its own to resolve its SDK from; a checkout links itself there.
 */
const linkSdk = (babaDir: string) => {
  if (realOf(babaDir) !== realOf(OWN_BABA) || [babaDir, PACKAGE_ROOT].some((dir) => existsSync(join(dir, "node_modules", "babavoss")))) return

  const nodeModules = join(babaDir, "node_modules")

  try {
    mkdirSync(nodeModules, { recursive: true })
    rmSync(join(nodeModules, "babavoss"), { recursive: true, force: true })
    symlinkSync(PACKAGE_ROOT, join(nodeModules, "babavoss"))
  } catch {}
  for (const pkg of ["lucide-react", "react", "react-dom"]) {
    const target = [join(PACKAGE_ROOT, "node_modules", pkg), join(PACKAGE_ROOT, "..", pkg)].find((p) => existsSync(p))

    if (!target) continue
    try {
      rmSync(join(nodeModules, pkg), { recursive: true, force: true })
      symlinkSync(target, join(nodeModules, pkg))
    } catch {}
  }
}

/**
 * Lazily installs dependencies declared in a baba package's `package.json` when any dependency cannot yet be
 * resolved from `dir` or its ancestors (e.g. a freshly cloned skill under `~/.agents/skills/<name>/baba`).
 */
const ensureDependencies = async (dir: string, log: (line: string) => void): Promise<{ ok: true } | { ok: false; error: string; stderr: string }> => {
  const pkgFile = join(dir, "package.json")

  if (!existsSync(pkgFile)) return { ok: true }

  let deps: string[] = []

  try {
    const parsed = JSON.parse(readFileSync(pkgFile, "utf8")) as { dependencies?: unknown }

    if (parsed.dependencies && typeof parsed.dependencies === "object" && !Array.isArray(parsed.dependencies)) {
      deps = Object.keys(parsed.dependencies as Record<string, unknown>)
    }
  } catch {
    return { ok: true }
  }

  const missing = deps.filter((dep) => !hasInstalledPackage(dir, dep))

  if (!missing.length) return { ok: true }

  log(`installing dependencies for baba at ${dir} (${missing.join(", ")})`)
  try {
    const proc = Bun.spawn([process.execPath, "install"], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    })
    const timer = setTimeout(() => {
      try {
        proc.kill()
      } catch {}
    }, 60_000)
    const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])

    clearTimeout(timer)
    if (code !== 0) {
      return {
        ok: false,
        error: `bun install failed in ${dir} (exit ${code})`,
        stderr: [stdout, stderr].join("\n").trim().slice(-MAX_STDERR_BYTES),
      }
    }

    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      error: `failed to run bun install in ${dir}: ${error instanceof Error ? error.message : String(error)}`,
      stderr: "",
    }
  }
}

/** Creates a supervisor managing all process-isolated babas for a shell session. */
export function createSupervisor(options: SupervisorOptions) {
  const timeoutMs = options.handshakeTimeoutMs ?? HANDSHAKE_TIMEOUT_MS
  const graceMs = options.stopGraceMs ?? STOP_GRACE_MS
  const log = options.log ?? (() => {})
  const managed = new Map<string, Managed>()

  for (const spec of options.babas) {
    if (spec.serve?.length) {
      managed.set(spec.name, {
        spec,
        status: spec.broken ? { state: "broken", error: spec.broken, stderr: "" } : { state: "stopped" },
        stderr: "",
      })
    }
  }

  const emit = (event: SupervisorEvent) => {
    try {
      options.onEvent?.(event)
    } catch (error) {
      log(`supervisor event listener failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const setStatus = (entry: Managed, next: SupervisedStatus) => {
    entry.status = next
    emit({ kind: "status", name: entry.spec.name, status: next })
  }

  const killChild = async (child: ChildProcess | undefined) => {
    if (!child) return
    try {
      child.stdin?.end()
    } catch {}

    const pid = child.pid

    if (!pid || child.exitCode !== null || child.signalCode !== null) return
    signalGroup(pid, "SIGTERM")

    const exited = new Promise<void>((done) => {
      if (child.exitCode !== null || child.signalCode !== null) return done()
      child.once("exit", () => done())
    })

    await Promise.race([exited, sleep(graceMs)])
    if (child.exitCode === null && child.signalCode === null && isAlive(pid)) {
      signalGroup(pid, "SIGKILL")
      await Promise.race([exited, sleep(500)])
    }
  }

  /** Subscribes to the child's SSE event stream with bounded reconnect/backoff if the stream drops while alive. */
  const followEvents = (entry: Managed, url: string, token: string) => {
    entry.sseAbort?.abort()

    const ctrl = new AbortController()

    entry.sseAbort = ctrl
    void (async () => {
      let attempt = 0

      while (!ctrl.signal.aborted && !entry.stopping) {
        try {
          const res = await fetch(`${url}${EVENTS_PATH}`, {
            headers: { accept: "text/event-stream", [SERVICE_HEADER]: token },
            signal: ctrl.signal,
          })

          if (!res.ok || !res.body) break

          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ""
          let first = true

          while (!ctrl.signal.aborted) {
            const { done, value } = await reader.read()

            if (done) break
            attempt = 0
            buffer += decoder.decode(value, { stream: true })

            let idx: number

            while ((idx = buffer.indexOf("\n\n")) !== -1) {
              const frame = buffer.slice(0, idx)

              buffer = buffer.slice(idx + 2)
              let eventName = "message"
              const dataLines: string[] = []

              for (const line of frame.split("\n")) {
                if (line.startsWith("event:")) eventName = line.slice(6).trim()
                else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim())
              }
              if (!dataLines.length) continue
              try {
                const payload = JSON.parse(dataLines.join("\n")) as Record<string, unknown>

                if (eventName === "change") {
                  const working = Boolean(payload.working)

                  if (entry.status.state === "ready" && entry.status.working !== working) {
                    setStatus(entry, { ...entry.status, working })
                  }
                  emit({
                    kind: "change",
                    name: entry.spec.name,
                    version: typeof payload.version === "number" ? payload.version : 0,
                    working,
                    ...(payload.cause && typeof payload.cause === "object" ? { cause: payload.cause as Cause } : {}),
                    ...(first && { first: true as const }),
                  })
                  // Open from its first frame on, which the bridge takes as news of whatever it missed.
                  first = false
                } else if (eventName === "notice") {
                  emit({ kind: "notice", name: entry.spec.name, notice: payload as Noticed })
                } else if (eventName === "code" && typeof payload.file === "string") {
                  emit({ kind: "code", name: entry.spec.name, file: payload.file })
                }
              } catch {}
            }
          }
        } catch {
          // Stream error or abort; reconnect below if child is still alive.
        }

        const pid = entry.child?.pid

        if (ctrl.signal.aborted || entry.stopping || entry.status.state !== "ready" || !pid || !isAlive(pid)) break
        if (attempt >= SSE_MAX_RECONNECTS) break
        const delayMs = 100 * 2 ** attempt

        attempt += 1
        try {
          await sleep(delayMs, undefined, { signal: ctrl.signal })
        } catch {
          break
        }
      }
    })()
  }

  const startManaged = async (entry: Managed): Promise<SupervisedStatus> => {
    const cmd = entry.spec.serve

    if (!cmd?.length) {
      const broken: SupervisedStatus = { state: "broken", error: `baba ${entry.spec.name} has no serve command`, stderr: "" }

      setStatus(entry, broken)

      return broken
    }

    const token = crypto.randomUUID()
    const babaState = join(options.stateDir, "surfaces", entry.spec.name)

    mkdirSync(babaState, { recursive: true, mode: 0o700 })
    try {
      chmodSync(babaState, 0o700)
    } catch {}
    entry.stderr = ""
    entry.stopping = false
    setStatus(entry, { state: "starting" })
    linkSdk(entry.spec.dir)

    const installed = await ensureDependencies(entry.spec.dir, log)

    if (!installed.ok) {
      const broken: SupervisedStatus = { state: "broken", error: installed.error, stderr: installed.stderr }

      setStatus(entry, broken)

      return broken
    }

    let child: ChildProcess

    try {
      child = spawn(cmd[0]!, cmd.slice(1), {
        cwd: entry.spec.dir,
        detached: true,
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          ...process.env,
          BABAVOSS_SURFACE_PORT: "0",
          BABAVOSS_STATE_DIR: babaState,
          BABAVOSS_TOKEN: token,
          BABAVOSS_SUPERVISED: "1",
          BABAVOSS_BASE_PATH: `/_s/${entry.spec.name}`,
          BABAVOSS_DEV: options.dev ? "1" : "0",
          ...(options.projectRoot && { BABAVOSS_PROJECT_DIR: options.projectRoot }),
          ...(options.projectStateDir && { BABAVOSS_PROJECT_STATE_DIR: join(options.projectStateDir, entry.spec.name) }),
        },
      })
    } catch (error) {
      const broken: SupervisedStatus = {
        state: "broken",
        error: `failed to spawn ${entry.spec.name}: ${error instanceof Error ? error.message : String(error)}`,
        stderr: "",
      }

      setStatus(entry, broken)

      return broken
    }

    entry.child = child
    child.unref()
    child.stderr?.setEncoding("utf8")
    child.stderr?.on("data", (chunk: string) => {
      entry.stderr = appendTail(entry.stderr, chunk)
    })

    // Wait for first newline-terminated handshake JSON line on stdout.
    const lineResult = await new Promise<{ line: string } | { error: string }>((done) => {
      let settled = false
      let buf = ""
      const finish = (value: { line: string } | { error: string }) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        child.stdout?.off("data", onData)
        child.off("exit", onExit)
        child.off("error", onError)
        done(value)
      }
      const onData = (chunk: string) => {
        buf += chunk
        const nl = buf.indexOf("\n")

        if (nl !== -1) finish({ line: buf.slice(0, nl).trim() })
      }
      const onExit = (code: number | null, sig: NodeJS.Signals | null) =>
        finish({ error: `baba process exited before handshake (code ${code ?? "null"}${sig ? `, signal ${sig}` : ""})` })
      const onError = (err: Error) => finish({ error: `baba process error: ${err.message}` })
      const timer = setTimeout(() => finish({ error: `handshake timed out after ${timeoutMs}ms` }), timeoutMs)

      timer.unref()
      child.stdout?.setEncoding("utf8")
      child.stdout?.on("data", onData)
      child.once("exit", onExit)
      child.once("error", onError)
    })

    const failHandshake = async (error: string): Promise<SupervisedStatus> => {
      entry.stopping = true
      await killChild(child)
      if (entry.child === child) entry.child = undefined
      const broken: SupervisedStatus = { state: "broken", error, stderr: entry.stderr.trim(), exitCode: child.exitCode }

      setStatus(entry, broken)

      return broken
    }

    if ("error" in lineResult) return failHandshake(lineResult.error)

    const verified = verifyHandshake(lineResult.line, token)

    if ("error" in verified) return failHandshake(verified.error)

    const { ok: handshake } = verified

    // Verify /_/health over loopback with matching token (IFF contract).
    try {
      const health = await fetch(`${handshake.url}${HEALTH_PATH}`, {
        headers: { accept: "application/json", [SERVICE_HEADER]: token },
        signal: AbortSignal.timeout(Math.min(timeoutMs, 3_000)),
      })

      if (!health.ok) return failHandshake(`health check returned HTTP ${health.status}`)

      const body = (await health.json()) as { ok?: unknown; baba?: unknown; token?: unknown; working?: unknown; routes?: unknown; actions?: unknown }

      if (body.ok !== true || body.baba !== HANDSHAKE_VERSION || body.token !== token) {
        return failHandshake("health check payload failed handshake verification")
      }

      const routes = Array.isArray(body.routes) ? body.routes.filter((x): x is string => typeof x === "string") : undefined
      const actions = Array.isArray(body.actions)
        ? body.actions.filter((x): x is DeclaredAction => !!x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string")
        : undefined
      const ready: SupervisedStatus = {
        state: "ready",
        url: handshake.url,
        token,
        pid: child.pid ?? 0,
        description: handshake.description || entry.spec.description,
        capabilities: handshake.capabilities,
        working: Boolean(body.working),
        ...(routes && { routes }),
        ...(actions && { actions }),
      }

      setStatus(entry, ready)
      followEvents(entry, handshake.url, token)

      child.once("exit", (code, sig) => {
        if (entry.child === child) entry.child = undefined
        entry.sseAbort?.abort()
        if (entry.stopping) return
        const reason = `baba "${entry.spec.name}" exited unexpectedly (code ${code ?? "null"}${sig ? `, signal ${sig}` : ""})`

        log(`${reason}${entry.stderr.trim() ? `\n${entry.stderr.trim()}` : ""}`)
        setStatus(entry, { state: "broken", error: reason, stderr: entry.stderr.trim(), exitCode: code })
      })

      return ready
    } catch (error) {
      return failHandshake(`health check failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const ensure = async (name: string): Promise<SupervisedStatus> => {
    const entry = managed.get(name)

    if (!entry) return { state: "broken", error: `unknown supervised baba: ${name}`, stderr: "" }
    if (entry.status.state === "ready") return entry.status
    if (entry.starting) return entry.starting

    entry.starting = startManaged(entry).finally(() => {
      entry.starting = undefined
    })

    return entry.starting
  }

  const stop = async (name: string): Promise<void> => {
    const entry = managed.get(name)

    if (!entry) return
    entry.stopping = true
    entry.sseAbort?.abort()
    entry.sseAbort = undefined
    const child = entry.child

    entry.child = undefined
    await killChild(child)
    setStatus(entry, { state: "stopped" })
  }

  const restart = async (name: string): Promise<SupervisedStatus> => {
    await stop(name)

    return ensure(name)
  }

  const stopAll = async (): Promise<void> => {
    await Promise.all([...managed.keys()].map((name) => stop(name)))
  }

  const read = async (
    name: string,
    path: string,
    actor = "person",
    raw = false
  ): Promise<{ ok: true; view: View } | { ok: false; status: number; error: string }> => {
    const st = await ensure(name)

    if (st.state !== "ready") {
      return { ok: false, status: 503, error: st.state === "broken" ? st.error : `baba ${name} is not ready` }
    }
    try {
      const target = `${st.url}${path.startsWith("/") ? path : `/${path}`}`
      const res = await fetch(target, {
        headers: {
          accept: "application/json",
          [SERVICE_HEADER]: st.token,
          [ACTOR_HEADER]: told(actor),
          ...(raw && { [RAW_HEADER]: "1" }),
        },
        signal: AbortSignal.timeout(15_000),
      })
      const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>

      if (!res.ok) return { ok: false, status: res.status, error: typeof payload.error === "string" ? payload.error : `HTTP ${res.status}` }

      return { ok: true, view: payload as View }
    } catch (error) {
      return { ok: false, status: 502, error: error instanceof Error ? error.message : String(error) }
    }
  }

  const call = async (
    name: string,
    path: string,
    handle: string,
    args: Args,
    actor = "person",
    raw = false
  ): Promise<{ outcome: "written"; view: View; version?: number; quiet?: true; notices?: Noticed[] } | { outcome: "refused"; reason: string }> => {
    const st = await ensure(name)

    if (st.state !== "ready") {
      return { outcome: "refused", reason: st.state === "broken" ? st.error : `baba ${name} is not ready` }
    }
    try {
      const target = `${st.url}${path.startsWith("/") ? path : `/${path}`}`
      const res = await fetch(target, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          [SERVICE_HEADER]: st.token,
          [ACTOR_HEADER]: told(actor),
          ...(raw && { [RAW_HEADER]: "1" }),
        },
        body: JSON.stringify({ handle, args }),
        signal: AbortSignal.timeout(30_000),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        outcome?: string
        version?: number
        view?: View
        quiet?: boolean
        notices?: Noticed[]
        reason?: string
        error?: string
      }

      if (payload.outcome === "written" && payload.view) {
        return {
          outcome: "written",
          view: payload.view,
          ...(typeof payload.version === "number" && { version: payload.version }),
          ...(payload.quiet === true && { quiet: true as const }),
          ...(payload.notices && { notices: payload.notices }),
        }
      }

      return { outcome: "refused", reason: payload.reason ?? payload.error ?? `HTTP ${res.status}` }
    } catch (error) {
      return { outcome: "refused", reason: error instanceof Error ? error.message : String(error) }
    }
  }

  /** Reverse-proxies a request under `/_s/<name>/*` to the child baba's loopback port, streaming SSE and transforming HTML. */
  const proxy = async (
    name: string,
    req: IncomingMessage,
    res: ServerResponse,
    transformHtml?: (html: string) => string,
    proxyOptions?: { trusted?: boolean }
  ): Promise<void> => {
    const st = await ensure(name)

    if (st.state !== "ready") {
      res.writeHead(503, { "content-type": "application/json", "cache-control": "no-store" })
      res.end(JSON.stringify({ error: st.state === "broken" ? st.error : `baba ${name} is starting`, stderr: st.state === "broken" ? st.stderr : "" }))

      return
    }

    const prefix = `/_s/${name}`
    const rawUrl = req.url ?? "/"
    const stripped = rawUrl.startsWith(prefix) ? rawUrl.slice(prefix.length) || "/" : rawUrl
    const subPath = stripped.startsWith("/") ? stripped : `/${stripped}`
    const target = `${st.url}${subPath}`
    const actor = proxyOptions?.trusted && typeof req.headers[ACTOR_HEADER] === "string" && req.headers[ACTOR_HEADER] ? req.headers[ACTOR_HEADER] : "person"
    const headers: Record<string, string> = {
      [SERVICE_HEADER]: st.token,
      [ACTOR_HEADER]: told(actor),
    }

    if (typeof req.headers.accept === "string") headers.accept = req.headers.accept
    if (typeof req.headers["content-type"] === "string") headers["content-type"] = req.headers["content-type"]

    const ctrl = new AbortController()
    const onClose = () => {
      if (!res.writableEnded) ctrl.abort()
    }

    res.once("close", onClose)
    try {
      const hasBody = req.method !== "GET" && req.method !== "HEAD"
      const bodyBuf = hasBody ? await readBody(req) : undefined
      const upstream = await fetch(target, {
        method: req.method ?? "GET",
        headers,
        ...(bodyBuf && { body: new Uint8Array(bodyBuf) }),
        signal: ctrl.signal,
      })
      const contentType = upstream.headers.get("content-type") ?? "application/octet-stream"
      const cacheControl = upstream.headers.get("cache-control")

      if (contentType.startsWith("text/event-stream") && upstream.body) {
        res.writeHead(upstream.status, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        })
        res.flushHeaders()

        const reader = upstream.body.getReader()

        while (!ctrl.signal.aborted) {
          const { done, value } = await reader.read()

          if (done) break
          res.write(Buffer.from(value))
        }
        res.end()

        return
      }

      if (contentType.startsWith("text/html") && transformHtml) {
        const html = transformHtml(await upstream.text())

        res.writeHead(upstream.status, {
          "content-type": "text/html",
          "cache-control": cacheControl ?? "no-store",
        })
        res.end(html)

        return
      }

      const buf = Buffer.from(await upstream.arrayBuffer())

      // Notify the host synchronously BEFORE returning 200 on non-quiet proxied POST writes so `--gen` advances immediately.
      if (req.method === "POST" && upstream.status === 200 && contentType.startsWith("application/json")) {
        try {
          const parsed = JSON.parse(buf.toString("utf8")) as { outcome?: unknown; quiet?: unknown; version?: unknown }

          if (parsed.outcome === "written" && parsed.quiet !== true) {
            emit({
              kind: "proxied-write",
              name,
              ...(typeof parsed.version === "number" && { version: parsed.version }),
              actor,
            })
          }
        } catch {}
      }

      res.writeHead(upstream.status, {
        "content-type": contentType,
        ...(cacheControl && { "cache-control": cacheControl }),
      })
      res.end(buf)
    } catch (error) {
      if (!res.headersSent) {
        const status = error instanceof BodyTooLargeError ? 413 : 502

        res.writeHead(status, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      } else {
        res.end()
      }
    } finally {
      res.off("close", onClose)
    }
  }

  const register = (spec: ResolvedBaba) => {
    if (!spec.serve?.length) return
    if (managed.has(spec.name)) {
      const existing = managed.get(spec.name)!

      if (existing.spec.dir !== spec.dir) {
        existing.stopping = true
        existing.sseAbort?.abort()
        existing.sseAbort = undefined
        const oldChild = existing.child

        existing.child = undefined
        existing.spec = spec
        existing.stderr = ""
        setStatus(existing, spec.broken ? { state: "broken", error: spec.broken, stderr: "" } : { state: "stopped" })
        void killChild(oldChild)
      } else {
        existing.spec = spec
      }

      return
    }
    const status: SupervisedStatus = spec.broken ? { state: "broken", error: spec.broken, stderr: "" } : { state: "stopped" }

    managed.set(spec.name, { spec, status, stderr: "" })
    emit({ kind: "status", name: spec.name, status })
  }

  const unregister = async (name: string): Promise<void> => {
    if (!managed.has(name)) return
    await stop(name)
    managed.delete(name)
  }

  return {
    names: () => [...managed.keys()],
    has: (name: string) => managed.has(name),
    spec: (name: string) => managed.get(name)?.spec,
    status: (name: string): SupervisedStatus => managed.get(name)?.status ?? { state: "stopped" },
    allStatus: (): Record<string, SupervisedStatus> => Object.fromEntries([...managed.entries()].map(([name, entry]) => [name, entry.status])),
    register,
    unregister,
    ensure,
    stop,
    restart,
    stopAll,
    read,
    call,
    proxy,
  }
}

export type Supervisor = ReturnType<typeof createSupervisor>
