// The resident process's identity, lock, discovery, and wake client. The lock says who owns the state directory; the
// endpoint file is discovery, never a lock. A client finds a live service or wakes one, and treats a lost write
// response as an uncertain outcome. A service whose process lives on with nothing listening at its port, longer than
// one takes to close, is deaf: its client ends that process, once and only where it is this session's runtime, and
// wakes a fresh one, which takes the state.
import { appendFileSync, closeSync, existsSync, fstatSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { ChildProcess } from "node:child_process"
import { setTimeout as sleep } from "node:timers/promises"
import { ownState, sessionCwd } from "./state/state.ts"

/**
 * node:child_process, loaded where a process is started: a command that only reads and calls a running session starts none,
 * and the module costs every command that imports it milliseconds to load.
 */
export const processes = (): typeof import("node:child_process") => import.meta.require("node:child_process")

let scoped: boolean | undefined

/**
 * The command that wakes a runtime apart from its waker: as given, or, where the person's systemd manager runs the waker,
 * through `systemd-run --user --scope`, a scope of its own. A detached process leaves its waker's session and process group
 * but not its cgroup, and a harness that runs its agent in a scope stops the whole scope as the agent's process ends, the
 * runtime with it. systemd-run execs the command in the scope, so the child's pid is the runtime's.
 */
export function apart(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): [string, string[]] {
  const scope = ["--user", "--scope", "--collect", "--quiet", "--"]

  if (scoped === undefined) {
    scoped = false
    try {
      scoped =
        process.platform === "linux" &&
        readFileSync("/proc/self/cgroup", "utf8").includes("/user@") &&
        processes().spawnSync("systemd-run", [...scope, "true"], { env, stdio: "ignore", timeout: 2000 }).status === 0
    } catch {}
  }

  return scoped ? ["systemd-run", [...scope, command, ...args]] : [command, args]
}

/** `instance` names this runtime's process to the agent, as the token, a secret, cannot: a restart is followed by it. */
export type Identity = { dir: string; token: string; pid: number; instance: string }
/** `closing`: since when the service has been closing its door, as it does before it lets go of the session. */
export type Endpoint = Identity & { port: number; closing?: number }
/** The response header every answer of a service carries: its token. */
export const SERVICE_HEADER = "babavoss-service"
/** The request header naming the actor; the person when absent. */
export const ACTOR_HEADER = "babavoss-actor"
/** The request header of a client's probe for whether the service is up: answered at once, as the code stands. */
export const PROBE_HEADER = "babavoss-probe"
/** The response header of a service that restarts for changed code without doing what it was asked: ask again, of the one in its place. */
export const STALE_HEADER = "babavoss-stale"
/** The request header a client names a call it makes by, which the call carries: a program acting as the person finds its own by it. */
export const CALL_ID_HEADER = "babavoss-call-id"
/** The request/response header carrying a tab's optimistic-concurrency generation. */
export const GEN_HEADER = "babavoss-gen"
/** The response header carrying every open tab's generation map on a shell `/` read. */
export const GENS_HEADER = "babavoss-gens"
/** The request header of a caller that reaches a session by its address alone: the address's origin, which its answer's commands then name. */
export const ADDRESS_HEADER = "babavoss-address"
export const ENDPOINT_FILE = "service.json"
export const STARTUP_MS = 10_000
/** How long a woken runtime is looked for every few milliseconds, before every fifty. */
export const SOON_MS = 1_000
export const REQUEST_MS = 30_000
/**
 * How long a live service may refuse connections before its client takes it for deaf: longer than a runtime takes to close
 * its door and let go of the session, CLOSE_MS, counted from when it said it was closing, or else from the first refusal seen.
 */
export const DEAF_MS = 10_000

export const endpointFile = (dir: string) => join(dir, ENDPOINT_FILE)
export const logFile = (dir: string) => join(dir, "service.log")
/** Where the session's runtime last listened: kept when it ends, so the next instance asks for the same address. */
export const portFile = (dir: string) => join(dir, "port")
export const lastPort = (dir: string): number | undefined => {
  try {
    const port = Number(readFileSync(portFile(dir), "utf8"))

    return Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined
  } catch {
    return undefined
  }
}

/**
 * The environment refuses what a runtime requires: a resident process, a file lock, loopback. Not a fault to retry: the
 * root does not run here, and the message says why, for an agent to read.
 */
export class Denied extends Error {}
/** How a runtime the environment refuses ends, so the process that woke it can say why. */
export const DENIED_EXIT = 78

const LOOPBACK_REFUSED = "the sandbox refuses loopback connections, and the root is reached through its runtime over loopback"

/** A file system error that says not allowed rather than broken, as a sandbox around the state directory says it; else the error. */
export const deniedState = (error: unknown, dir: string): unknown =>
  ["EPERM", "EACCES", "EROFS"].includes((error as { code?: string } | undefined)?.code ?? "")
    ? new Denied(`the sandbox refuses writing its state in ${dir}`)
    : error

const failedWith = (error: unknown, code: string) =>
  [error, (error as { cause?: unknown } | undefined)?.cause].some((e) => (e as { code?: string } | undefined)?.code === code)

/**
 * Takes the lock of `file`, made where it is not, without waiting: the open descriptor it returns holds it until closed, or
 * until the process dies. Undefined where another holds it. BSD flock locks follow the open descriptor across the
 * short-lived locking utility and release on process death.
 */
export function holdLock(file: string): number | undefined {
  const fd = openSync(file, "a+", 0o600)
  const actual = fstatSync(fd)
  const expected = statSync(file)

  if (actual.dev !== expected.dev || actual.ino !== expected.ino) {
    closeSync(fd)
    throw new Error("The service lock changed under us")
  }

  const bsd = ["darwin", "freebsd", "openbsd"].includes(process.platform)
  const result = processes().spawnSync(bsd ? "/usr/bin/lockf" : "flock", bsd ? ["-s", "-t", "0", "3"] : ["-n", "3"], {
    stdio: ["ignore", "pipe", "pipe", fd],
    encoding: "utf8",
    timeout: 1000,
  })

  if (result.error || result.status !== 0) {
    closeSync(fd)
    if (!result.error && result.status === (bsd ? 75 : 1)) return undefined
    throw new Denied(
      `its runtime needs a file lock and ${bsd ? "/usr/bin/lockf" : "flock"} cannot take one: ${(result.error?.message ?? result.stderr).trim()}`
    )
  }

  return fd
}

/** Owns the session's state directory: its lock, held while this process lives; undefined where another process holds it. */
export function ownService(dir: string) {
  ownState(dir, true)

  const fd = holdLock(join(dir, "service.lock"))

  if (fd === undefined) return undefined

  const identity: Identity = { dir, token: crypto.randomUUID(), pid: process.pid, instance: crypto.randomUUID().slice(0, 8) }
  let released = false

  return {
    identity,
    publish(port: number, closing?: number) {
      const temporary = `${endpointFile(dir)}.${identity.token}.tmp`

      try {
        writeFileSync(temporary, JSON.stringify({ ...identity, port, ...(closing && { closing }) }), { mode: 0o600 })
        renameSync(temporary, endpointFile(dir))
        writeFileSync(portFile(dir), String(port), { mode: 0o600 })
      } finally {
        rmSync(temporary, { force: true })
      }
    },
    /** Its door is closing from now: said in the endpoint file it published, if it is still this one's. */
    closing() {
      try {
        const endpoint = JSON.parse(readFileSync(endpointFile(dir), "utf8")) as Endpoint

        if (endpoint.token === identity.token && !released) this.publish(endpoint.port, Date.now())
      } catch {}
    },
    release() {
      if (released) return
      released = true
      try {
        const endpoint = JSON.parse(readFileSync(endpointFile(dir), "utf8")) as Endpoint

        if (endpoint.token === identity.token) rmSync(endpointFile(dir), { force: true })
      } catch {
        // A failed start may never have published an endpoint.
      } finally {
        closeSync(fd)
      }
    },
  }
}

/**
 * Whether `given` is `secret`, in a time that does not tell how much of it was right; done here rather than by node:crypto,
 * which costs every process that loads it milliseconds to start.
 */
export const sameSecret = (given: unknown, secret: string): boolean => {
  if (typeof given !== "string") return false

  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  let differs = a.length ^ b.length

  for (let i = 0; i < b.length; i++) differs |= (a[i % (a.length || 1)] ?? 0) ^ b[i]!

  return differs === 0
}

/** Whether `pid` currently exists. */
export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** The live service of this directory, or undefined. A health check is a GET that answers with the endpoint's token. */
export async function findService(dir: string, signal?: AbortSignal): Promise<Endpoint | undefined> {
  const found = await probeService(dir, signal)

  return found?.up ? found.endpoint : undefined
}

/**
 * The service the endpoint file names, and whether it is up; `refused` where its process is alive and nothing listens at
 * its port, as when it closes, or when its door is gone. A probe is answered at once, even while requests are held.
 */
export async function probeService(dir: string, signal?: AbortSignal): Promise<{ endpoint: Endpoint; up?: true; refused?: true } | undefined> {
  let endpoint: Endpoint

  try {
    endpoint = JSON.parse(readFileSync(endpointFile(dir), "utf8")) as Endpoint
  } catch {
    return
  }
  if (endpoint.dir !== dir || typeof endpoint.token !== "string" || !Number.isInteger(endpoint.port) || endpoint.port < 1) return
  try {
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/`, {
      headers: { accept: "application/json", [SERVICE_HEADER]: endpoint.token, [PROBE_HEADER]: "1" },
      signal: AbortSignal.any([AbortSignal.timeout(300), ...(signal ? [signal] : [])]),
    })

    await response.body?.cancel()
    if (response.headers.get(SERVICE_HEADER) === endpoint.token && !response.headers.has(STALE_HEADER)) return { endpoint, up: true }
  } catch (error) {
    if (failedWith(error, "EPERM")) throw new Denied(LOOPBACK_REFUSED)
    if (failedWith(error, "ECONNREFUSED") && alive(endpoint.pid)) return { endpoint, refused: true }
  }

  return { endpoint }
}

/** Whether a process is this session's runtime of this entry, by its command line: it was woken as `ENTRY --serve SESSION`. */
export const isRuntime = (pid: number, entry: string, session: string): boolean => {
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) return false

  const listed = processes().spawnSync("ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: 1000 })
  const paths = new Set([entry])

  try {
    paths.add(realpathSync(entry))
  } catch {}

  return listed.status === 0 && [...paths].some((path) => listed.stdout.includes(`${path} --serve ${session}`))
}

/**
 * Ends a deaf runtime: only the process the endpoint names, only where it is this session's runtime of this entry, SIGTERM
 * and then SIGKILL. Answers whether it is gone, so its lock is free for a fresh one.
 */
export async function endDeaf(endpoint: Endpoint, entry: string, session: string): Promise<boolean> {
  const gone = async (ms: number) => {
    for (const until = Date.now() + ms; Date.now() < until; await sleep(50)) if (!alive(endpoint.pid)) return true

    return !alive(endpoint.pid)
  }

  if (!isRuntime(endpoint.pid, entry, session)) return false
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    try {
      process.kill(endpoint.pid, signal)
    } catch {}
    if (await gone(2000)) return true
  }

  return false
}

/** Since when a refusing service has refused: since it said it was closing, or since `seen`, the first refusal its client saw. */
const deafSince = (endpoint: Endpoint, seen: number) => (typeof endpoint.closing === "number" ? Math.min(endpoint.closing, seen) : seen)

export type WakeOptions = {
  command?: string
  cwd?: string
}

/**
 * Starts the root's runtime entry for a session, detached, logging to the session's state directory; it owns that directory
 * from then on. It runs in the directory the session runs in, as recorded, whoever wakes it and from wherever; before any
 * record, or when the recorded one is gone, in the waker's.
 */
export function wakeService(
  dir: string,
  entry: string | URL,
  session: string,
  env: NodeJS.ProcessEnv = process.env,
  options: WakeOptions = {}
): ChildProcess {
  ownState(dir)

  const log = openSync(logFile(dir), "a", 0o600)
  const recorded = sessionCwd(dir)
  const entryPath = typeof entry === "string" ? entry : Bun.fileURLToPath(entry)
  const serveArgs = [entryPath, "--serve", session, ...(options.command ? [options.command] : [])]
  const cwd = options.cwd && existsSync(options.cwd) ? options.cwd : recorded && existsSync(recorded) ? recorded : process.cwd()

  try {
    // Never under bun's hot reload: the runtime takes changed code by starting again, as its mode says (runtime.ts).
    const child = processes().spawn(...apart(process.execPath, serveArgs, env), {
      detached: true,
      stdio: ["ignore", "ignore", log],
      env,
      cwd,
    })

    child.on("error", (error) => appendFileSync(logFile(dir), `${error.message}\n`))
    child.unref()

    return child
  } finally {
    closeSync(log)
  }
}

/** A request of the service; `id` names a call, as CALL_ID_HEADER carries it. */
export type Request = { method?: string; actor?: string; id?: string; body?: string; accept?: string; signal?: AbortSignal }

export type ServiceClientOptions = WakeOptions & {
  name?: string
  onReplaced?: () => void
}

export const logSize = (dir: string) => {
  try {
    return statSync(logFile(dir)).size
  } catch {
    return 0
  }
}

/** What a runtime that did not start logged after `offset`, as bun says why code does not load: the file and the error, its last lines. */
const saidSince = (dir: string, offset: number): string => {
  try {
    return readFileSync(logFile(dir)).subarray(offset).toString("utf8").trim().split("\n").slice(-20).join("\n")
  } catch {
    return ""
  }
}

const unreachableError = (dir: string) =>
  new Error(
    `cannot listen on or reach this machine’s runtime; allow resident processes and loopback listening and connections (under a sandbox, in the harness settings); see ${logFile(dir)}`
  )

/** A client of a session's service: finds it or wakes it with `entry`, then requests. */
export function serviceClient(
  dir: string,
  session: string,
  entry: string | URL,
  env?: NodeJS.ProcessEnv,
  options: ServiceClientOptions = {}
) {
  const path = typeof entry === "string" ? entry : Bun.fileURLToPath(entry)
  const label = options.name ? `${options.name}'s` : "the"
  // A deaf runtime is ended once by this client; a second one that is deaf too is not for it to fix.
  let replaced = false
  let told = false
  let lastEndpoint: Endpoint | undefined
  // Whether lastEndpoint answered as itself: one taken from the endpoint file alone is asked, and proves itself by its answer.
  let proved = false

  const ready = async (signal?: AbortSignal): Promise<Endpoint> => {
    const existing = await probeService(dir, signal)

    if (existing?.up) {
      lastEndpoint = existing.endpoint
      proved = true

      return existing.endpoint
    }

    let until = Date.now() + STARTUP_MS
    let child: ChildProcess | undefined
    let woken = 0
    let logged = 0
    let refusing: { endpoint: Endpoint; seen: number } | undefined = existing?.refused
      ? { endpoint: existing.endpoint, seen: Date.now() }
      : undefined
    let failed: Error | undefined

    const launch = () => {
      logged = logSize(dir)
      const spawned = wakeService(dir, entry, session, env, options)

      spawned.on("error", (error) => {
        failed = error
      })
      woken = Date.now()

      return spawned
    }

    if (!refusing) child = launch()

    try {
      // Looked at often while a runtime is due, which is up in some tens of milliseconds, and less often after: a look is a
      // file read, and a probe only where the file names one.
      for (const since = Date.now(); !signal?.aborted && Date.now() < until && !failed; ) {
        await sleep(Date.now() - since < SOON_MS ? 5 : 50, undefined, signal ? { signal } : undefined)

        const found = await probeService(dir, signal)

        if (found?.up) {
          lastEndpoint = found.endpoint
          proved = true
          if (replaced && !told) {
            told = true
            options.onReplaced?.()
          }

          return found.endpoint
        }
        // Alive with nothing at its port: it closes, which ends within CLOSE_MS, or its door is gone, which never ends.
        if (found?.refused) {
          const { endpoint } = found
          const seen = refusing?.endpoint.token === endpoint.token ? refusing.seen : Date.now()

          refusing = { endpoint, seen }
          const since = deafSince(endpoint, seen)

          if (Date.now() - since < DEAF_MS) {
            until = Math.max(until, since + DEAF_MS + 1000)
            continue
          }
          if (replaced || !(await endDeaf(endpoint, path, session))) throw unreachableError(dir)
          replaced = true
          refusing = undefined
          appendFileSync(logFile(dir), `${new Date().toISOString()} its runtime, process ${endpoint.pid}, had stopped answering and was ended; a fresh one takes the state\n`)
          child = launch()
          until = Date.now() + STARTUP_MS
          continue
        }
        refusing = undefined
        if (!child) {
          child = launch()
          continue
        }
        if (child.exitCode === null && child.signalCode === null) continue
        // Ended without serving. With 0, the runtime before it was still letting go of the session; with anything else it failed.
        if (child.exitCode !== 0) {
          const said = saidSince(dir, logged)

          if (child.exitCode !== DENIED_EXIT && said) throw new Error(`${label} runtime did not start; it said:\n${said}`)
          throw unreachableError(dir)
        }
        if (Date.now() - woken >= 250) child = launch()
      }
      throw unreachableError(dir)
    } catch (error) {
      const refused = deniedState(error, dir)

      if (refused instanceof Denied) throw refused
      throw error
    }
  }

  /**
   * The service its endpoint file names, where its process lives and its door is not closing, taken without asking it: the
   * first request goes to it, and an answer that does not carry its token sends the client to `ready` instead.
   */
  const known = (): Endpoint | undefined => {
    if (lastEndpoint) return lastEndpoint
    try {
      const endpoint = JSON.parse(readFileSync(endpointFile(dir), "utf8")) as Endpoint

      if (endpoint.dir !== dir || typeof endpoint.token !== "string" || !Number.isInteger(endpoint.port) || endpoint.port < 1) return undefined
      if (endpoint.closing || !alive(endpoint.pid)) return undefined
      lastEndpoint = endpoint
      proved = false

      return endpoint
    } catch {
      return undefined
    }
  }

  return {
    ready,
    known,
    endpoint: () => lastEndpoint,
    async request(url: string, init: Request = {}): Promise<Response> {
      const method = init.method ?? "GET"
      const until = Date.now() + REQUEST_MS

      for (;;) {
        const endpoint = lastEndpoint ?? (await ready(init.signal))
        // An endpoint taken from its file alone is probed as before, beside a read and ahead of a call: a runtime that is
        // stopped or not this session's is left for `ready` within the probe's 300 ms, and a call's body goes only to one
        // that answered as itself.
        const lost = new AbortController()
        let answered = false
        const asked = !proved ? probeService(dir, init.signal).then((found) => found?.up === true && found.endpoint.token === endpoint.token) : undefined
        const signal = init.signal ? AbortSignal.any([init.signal, lost.signal]) : lost.signal
        let response: Response

        if (asked && method !== "GET" && !(await asked)) {
          lastEndpoint = undefined
          await ready(init.signal)
          continue
        }
        // Once the answer is in, a late probe cuts nothing: the token on the answer proves it or sends the client to `ready`.
        if (asked && method === "GET") void asked.then((up) => up || answered || lost.abort(), () => answered || lost.abort())
        try {
          response = await fetch(`http://127.0.0.1:${endpoint.port}${url}`, {
            method,
            ...(init.body !== undefined && { body: init.body }),
            signal,
            headers: {
              accept: init.accept ?? "application/json",
              "content-type": "application/json",
              [SERVICE_HEADER]: endpoint.token,
              ...(init.actor && { [ACTOR_HEADER]: init.actor }),
              ...(init.id && method === "POST" && { [CALL_ID_HEADER]: init.id }),
            },
          })
          answered = true
        } catch (error) {
          if (failedWith(error, "EPERM")) throw new Denied(LOOPBACK_REFUSED)
          // The probe beside it found no runtime answering as itself: a read can always be asked again, of the one `ready` finds.
          if (lost.signal.aborted && !init.signal?.aborted) {
            lastEndpoint = undefined
            await ready(init.signal)
            continue
          }
          // A refused connection carried nothing: the service is between an old port closing and a new one listening.
          // A GET can always be retried; a cut-off POST may have been done.
          if (method !== "GET" && !failedWith(error, "ECONNREFUSED")) {
            throw new Error(
              `the call's outcome is unknown: its runtime ended before answering; read before retrying (${error instanceof Error ? error.message : String(error)})`
            )
          }
          if (Date.now() >= until || init.signal?.aborted) throw error
          lastEndpoint = undefined
          await ready(init.signal)
          continue
        }
        // An endpoint the file named and that answers without its token is not this session's runtime, which did nothing.
        if (!proved && response.headers.get(SERVICE_HEADER) !== endpoint.token) {
          await response.body?.cancel()
          lastEndpoint = undefined
          await ready(init.signal)
          continue
        }
        proved = true
        if (!response.headers.has(STALE_HEADER) || Date.now() >= until) return response
        // It gave way to a new one, having done nothing: asked again, of that one.
        await response.body?.cancel()
        await sleep(50)
        lastEndpoint = undefined
        await ready(init.signal)
      }
    },
  }
}
export type ServiceClient = ReturnType<typeof serviceClient>
