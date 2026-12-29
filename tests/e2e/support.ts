// The bench of the end-to-end specs: the built binary on a host of its own, over its CLI, its HTTP API, and its streams

import { afterEach } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

export const REPO_ROOT = resolve(import.meta.dir, "..", "..")
export const BINARY = join(REPO_ROOT, "dist", "babavoss")
/** What `bun run build` makes of examples/. */
export const BUILT_SKILLS = join(REPO_ROOT, "dist", "skills")

/** How long anything may take. Nothing waits this long unless it is broken. */
const PATIENCE_MS = 20_000
const POLL_MS = 15

/** The limit of one spec, with room for several waits. */
export const SPEC_TIMEOUT_MS = 60_000

export interface Answer {
  readonly code: number
  readonly out: string
  readonly err: string
}

export interface RunInfo {
  readonly pid: number
  readonly port: number
  readonly token: string
  readonly version: string
}

export interface StreamEvent {
  readonly kind: string
  readonly data: string
}

/** Polls until `probe` gives something, and returns it. */
export async function until<T>(what: string, probe: () => T | Promise<T>): Promise<NonNullable<Exclude<T, false>>> {
  const deadline = Date.now() + PATIENCE_MS

  for (;;) {
    const found = await probe()

    if (found !== undefined && found !== null && found !== false) {
      return found as NonNullable<Exclude<T, false>>
    }
    if (Date.now() > deadline) {
      throw new Error(`waited ${PATIENCE_MS} ms for ${what}`)
    }
    await Bun.sleep(POLL_MS)
  }
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

/** An open event stream. */
export class EventStream {
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>
  readonly #abort: AbortController
  readonly #decoder = new TextDecoder()
  #text = ""

  constructor(response: Response, abort: AbortController) {
    if (!response.ok || !response.body) {
      throw new Error(`the stream was refused with ${response.status}`)
    }
    this.#reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
    this.#abort = abort
  }

  /** The next event, or null once the daemon ended the stream. */
  async next(): Promise<StreamEvent | null> {
    const late = setTimeout(() => this.#abort.abort(new Error("no event came")), PATIENCE_MS)

    try {
      for (;;) {
        const end = this.#text.indexOf("\n\n")

        if (end >= 0) {
          const lines = this.#text.slice(0, end).split("\n")
          const field = (name: string) => lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2)
          const kind = field("event")

          this.#text = this.#text.slice(end + 2)
          if (kind) {
            return { kind, data: field("data") ?? "" }
          }
          continue
        }
        const { done, value } = await this.#reader.read()

        if (done) {
          return null
        }
        this.#text += this.#decoder.decode(value, { stream: true })
      }
    } finally {
      clearTimeout(late)
    }
  }

  /** The first event that fits, past the ones that do not. */
  async find<T>(kind: string, fits: (data: T) => boolean = () => true): Promise<T> {
    for (;;) {
      const event = await this.next()

      if (!event) {
        throw new Error(`the stream ended before a ${kind}`)
      }
      if (event.kind === kind) {
        const data = JSON.parse(event.data) as T

        if (fits(data)) {
          return data
        }
      }
    }
  }

  close(): void {
    this.#abort.abort()
  }
}

export interface HostOptions {
  /** The dist root. A host has an empty one of its own when this is left out. */
  readonly distDir?: string
  readonly env?: Readonly<Record<string, string>>
}

/** One machine as Baba Voss sees it: a data directory, a home, and a workdir that nothing else uses. */
export class Host {
  readonly root: string
  readonly dataDir: string
  readonly workdir: string
  readonly distDir: string
  readonly env: Readonly<Record<string, string>>

  private constructor(root: string, options: HostOptions) {
    this.root = root
    this.dataDir = join(root, "data")
    this.workdir = join(root, "work")
    this.distDir = options.distDir ?? join(root, "dist")
    // Nothing of this machine's own BABAVOSS_* reaches the binary, and HOME keeps the person's skills and services out.
    this.env = {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: join(root, "home"),
      TMPDIR: root,
      BABAVOSS_DATA: this.dataDir,
      BABAVOSS_DIST: this.distDir,
      BABAVOSS_PORT: "0",
      BABAVOSS_NO_BROWSER: "1",
      ...options.env,
    }
  }

  static async make(options: HostOptions = {}): Promise<Host> {
    if (!existsSync(BINARY) || !existsSync(join(BUILT_SKILLS, "canvas", "program.js"))) {
      throw new Error("these specs run what is built: run `bun run build` first")
    }
    const host = new Host(await mkdtemp(join(tmpdir(), "babavoss-e2e-")), options)

    await Promise.all([host.workdir, host.distDir, host.env.HOME!].map((dir) => mkdir(dir, { recursive: true })))

    return host
  }

  /** Starts a command and does not wait for it. */
  start(args: readonly string[], stdin = "") {
    const child = Bun.spawn([BINARY, ...args], {
      cwd: this.workdir,
      env: { ...this.env },
      stdin: new Blob([stdin]),
      stdout: "pipe",
      stderr: "pipe",
      timeout: PATIENCE_MS,
    })
    const answer: Promise<Answer> = Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]).then(([code, out, err]) => ({ code, out, err }))

    return { answer, isRunning: () => child.exitCode === null && child.signalCode === null }
  }

  /** Runs a command to its end, whatever that is. */
  run(...args: string[]): Promise<Answer> {
    return this.start(args).answer
  }

  /** Runs a command that must succeed, and returns what it printed. */
  async ok(...args: string[]): Promise<string> {
    return this.#good(args, await this.run(...args))
  }

  async okWith(stdin: string, ...args: string[]): Promise<string> {
    return this.#good(args, await this.start(args, stdin).answer)
  }

  async json<T>(...args: string[]): Promise<T> {
    return JSON.parse(await this.ok(...args, "--json")) as T
  }

  async #good(args: readonly string[], answer: Answer): Promise<string> {
    if (answer.code !== 0) {
      throw new Error(
        `babavoss ${args.join(" ")} ended with ${answer.code}\n${answer.out}${answer.err}\n${await this.log()}`
      )
    }

    return answer.out
  }

  /** Where the daemon says it is, or null when none does. */
  async info(): Promise<RunInfo | null> {
    const raw = await readFile(join(this.dataDir, "run", "babavoss.json"), "utf8").catch(() => null)

    return raw === null ? null : (JSON.parse(raw) as RunInfo)
  }

  log(): Promise<string> {
    return readFile(join(this.dataDir, "run", "babavoss.log"), "utf8").catch(() => "")
  }

  async url(path: string): Promise<string> {
    const info = await this.info()

    if (!info) {
      throw new Error("no daemon runs")
    }

    return `http://127.0.0.1:${info.port}${path}`
  }

  /** A plain request. It carries no token, which a caller on this machine does not need. */
  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(await this.url(path), { redirect: "manual", signal: AbortSignal.timeout(PATIENCE_MS), ...init })
  }

  /** Opens an event stream. The daemon follows the session for it by the time this returns. */
  async stream(path: string, headers: Record<string, string> = {}): Promise<EventStream> {
    const abort = new AbortController()

    return new EventStream(await fetch(await this.url(path), { headers, signal: abort.signal }), abort)
  }

  /** Puts a program into the dist root in one step, as a build does. */
  async install(skill: string, program: string): Promise<void> {
    const dir = join(this.distDir, skill)
    const staged = join(this.root, `${skill}.program.js`)

    await mkdir(dir, { recursive: true })
    await writeFile(staged, program)
    await rename(staged, join(dir, "program.js"))
  }

  /** Asks the daemon to stop, and waits until its process is gone. */
  async shutdown(): Promise<void> {
    const info = await this.info()

    if (!info || !isAlive(info.pid)) {
      return
    }
    await this.fetch("/__api/shutdown", { method: "POST", headers: { Authorization: `Bearer ${info.token}` } })
    await until("the daemon to stop", () => !isAlive(info.pid))
  }

  async remove(): Promise<void> {
    try {
      await this.shutdown()
    } finally {
      await rm(this.root, { recursive: true, force: true })
    }
  }
}

/** Returns what makes a host. Each one is stopped and removed after the spec that made it. */
export function useHosts(): (options?: HostOptions) => Promise<Host> {
  const hosts: Host[] = []

  afterEach(async () => {
    await Promise.all(hosts.splice(0).map((host) => host.remove()))
  })

  return async (options) => {
    const host = await Host.make(options)
    hosts.push(host)

    return host
  }
}
