// Run a surface: one model, one queue. The loop: a message at a time, `update`, the model saved, the subscribers told,
// the notices heard, the commands started; a command's events join the same queue with the actor whose message started it. A surface that
// cannot keep memory and disk in agreement fails once: it stops, refuses calls with the error and ignores events.
// A session's surface runs here inside its runtime; a spec or a tool runs one in its own process the same way, a door never.
import { admit, type Args, type View } from "./view.ts"
import { pastStore, type PastSummary } from "./past.ts"
import type { Call, Notice, Surface } from "./surface.ts"

export type Answer = { outcome: "written"; view: View } | { outcome: "refused"; reason: string }
export type Saved = { model: unknown }
/**
 * A commit's cause: an actor's call, at its path, or an event reported by a command, which carries the actor that started
 * it. A commit and the notices it gave share one cause. `quiet` where the update said the commit is bookkeeping.
 */
export type Cause = { actor: string; call: boolean; path?: string; quiet?: true }
/** A notice as heard: its text, the path it is about and who says it where given, whether it is a highlight, and the cause of the commit that gave it. */
export type Noticed = { text: string; at?: string; from?: string; highlight?: true; cause: Cause }
export type Ports<M> = {
  /** What was kept, or undefined the first time. */
  load(): Saved | undefined
  /** Keeps the model whole or not at all; throws when it cannot. */
  save(saved: { model: M }): void
  /** Optional persistence for turn-level version history (`versions.json`). */
  past?: { load(): unknown; save(data: unknown): void }
  log?: (line: string) => void
}

export interface Running<M> {
  model(): M
  /** How many commits so far; a change stream carries it. */
  version(): number
  /** Who made the last commit: the actor of a call, or of the command whose event it was; undefined before any. */
  cause(): Cause | undefined
  /** The view at `path` as an actor sees it; the person by default. */
  read(path: string, actor?: string): View | undefined
  /** What a read or a call of a path with nothing at it is answered with: the surface's word for it, else that nothing is there. */
  absent(path: string): string
  /**
   * An actor's call: refused unless the view at `path` offers the handle with these fixed args and the open args fit. `id`
   * is the caller's own name for it, which the call carries.
   */
  call(path: string, name: string, args: Args, actor: string, id?: string): Promise<Answer>
  /** Turn-level version history for `part` (default `"default"` for single-part surfaces). */
  past(part?: string): PastSummary
  /** Resolves `path` to its part key, or `"default"` on a single-part surface (`undefined` for root-level shell paths). */
  partOf(path: string): string | undefined
  /** Seals any open turn stretch on `part` (or every part when omitted) into a committed version. */
  seal(part?: string): Promise<void>
  /** Undoes the open turn stretch or steps back one version on `part`; returns why it could not, else undefined. */
  undo(part?: string, actor?: string): Promise<string | undefined>
  /** Re-applies the last undone stretch or steps forward one version on `part`; returns why it could not, else undefined. */
  redo(part?: string, actor?: string): Promise<string | undefined>
  /** Reverts uncommitted person edits on `part` back to the turn baseline; returns why it could not, else undefined. */
  reset(part?: string, actor?: string): Promise<string | undefined>
  /** Jumps to committed version `n` on `part`, sealing any open stretch first; returns why it could not, else undefined. */
  goto(n: number, part?: string, actor?: string): Promise<string | undefined>
  /** Told after every change of the model, every command started or ended, and once on failure. */
  subscribe(fn: () => void): () => void
  /** Told of each notice a commit gives, before its subscribers are told of the commit; nothing keeps them. */
  notices(fn: (notice: Noticed) => void): () => void
  /** Running commands. */
  busy(): number
  /** The actor of each item of finite work: a running command that is not a session command, or a queued event of one. */
  jobs(): string[]
  /** Each running command that is not a session command, by its kind where it has one: what a cut would stop. */
  commands(): string[]
  /** Queued messages and work. */
  active(): number
  /** Resolves once every message queued so far has been taken: a point after which the views show them. */
  settled(): Promise<void>
  /** Why the surface failed, once it has. */
  failure(): string | undefined
  /** Aborts every running command and waits for them at most STOP_MS; late events are dropped. The model stays. */
  stop(): Promise<void>
}

export const STOP_MS = 5_000
/** The actor of commands a surface starts on its own, and of their events. */
export const SURFACE_ACTOR = "surface"

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const refused = (reason: string): Answer => ({ outcome: "refused", reason })

export function run<M, E extends { kind: string }, C>(surface: Surface<M, E, C>, ports: Ports<M>): Running<M> {
  const log = ports.log ?? (() => {})
  let model = undefined as M
  let queue: Promise<unknown> = Promise.resolve()
  let runs = 0
  let queued = 0
  let version = 0
  let cause: Cause | undefined
  let stopped = false
  let failure: string | undefined
  const running = new Map<number, { ctrl: AbortController; session: boolean; actor: string; name: string; done: Promise<void> }>()
  const pending = new Map<string, number>()
  const count = (actor: string, by: number) => {
    const n = (pending.get(actor) ?? 0) + by

    if (n) pending.set(actor, n)
    else pending.delete(actor)
  }
  const listeners = new Set<() => void>()
  const hearers = new Set<(notice: Noticed) => void>()
  const history = pastStore(ports.past?.load())
  const savePast = () => {
    try {
      ports.past?.save(history.export())
    } catch (e) {
      log(`past save failed: ${message(e)}`)
    }
  }
  const partOf = (path: string, m: M = model): string | undefined => (surface.parts ? surface.parts.of(m, path) : "default")
  const readPart = (m: M, part: string): unknown => (surface.parts ? surface.parts.read(m, part) : m)
  const writePart = (m: M, part: string, state: unknown): M => (surface.parts ? surface.parts.write(m, part, state) : (state as M))
  const defaultPart = (part?: string) => part ?? "default"

  const tell = () => {
    for (const fn of Array.from(listeners))
      try {
        fn()
      } catch (e) {
        log(`subscriber failed: ${message(e)}`)
      }
  }
  const halt = () => {
    stopped = true
    for (const r of running.values()) r.ctrl.abort()
  }
  const fail = (e: unknown) => {
    if (failure !== undefined) return
    failure = message(e)
    halt()
    log(`surface failed: ${failure}`)
    tell()
  }
  const enqueue = <T>(fn: () => T): Promise<T> => {
    queued++

    const p = queue.then(() => {
      queued--

      return fn()
    })

    queue = p.catch(() => {})

    return p
  }
  const read = (path: string, actor = "person") => surface.view(model, path, actor)
  const absent = (path: string) => {
    try {
      return surface.absent?.(model, path) ?? `nothing at ${path}`
    } catch {
      return `nothing at ${path}`
    }
  }
  const commit = (next: M, by: Cause) => {
    ports.save({ model: next })
    model = next
    version++
    cause = by
  }
  /** The notices of a commit, to those who hear them; one that is not a notice is logged and dropped. */
  const notify = (notices: Notice[] | undefined, by: Cause) => {
    for (const n of notices ?? []) {
      const said = typeof n === "string" ? { text: n } : n

      if (!said || typeof said.text !== "string" || !said.text.trim()) {
        log(`a notice is a line of text: ${JSON.stringify(n)}`)
        continue
      }

      const notice: Noticed = {
        text: said.text.trim(),
        ...(typeof said.at === "string" && { at: said.at }),
        ...(typeof said.from === "string" && { from: said.from }),
        ...(said.highlight === true && { highlight: true as const }),
        cause: by,
      }

      for (const fn of Array.from(hearers))
        try {
          fn(notice)
        } catch (e) {
          log(`notice hearer failed: ${message(e)}`)
        }
    }
  }

  const event = (e: E, actor: string) => {
    if (stopped) return

    let by: Cause = { actor, call: false }
    let r: ReturnType<typeof surface.update>

    try {
      r = surface.update(model, e)
      if ("refused" in r) {
        log(`event ${e.kind} refused: ${r.refused}`)
        tell()

        return
      }
      if (r.quiet) by = { ...by, quiet: true }
      commit(r.model, by)
    } catch (error) {
      fail(error)

      return
    }
    notify(r.notices, by)
    for (const c of r.commands ?? []) start(c, actor)
    tell()
  }

  const start = (command: C, actor: string) => {
    if (stopped) return

    const id = runs++
    const ctrl = new AbortController()
    let session = false

    try {
      session = surface.session?.(command) ?? false
    } catch (e) {
      log(`session check failed: ${message(e)}`)
    }

    const owner = session ? SURFACE_ACTOR : actor
    const kind = (command as { kind?: unknown } | undefined)?.kind
    const entry = { ctrl, session, actor: owner, name: typeof kind === "string" ? kind : "command", done: Promise.resolve() }
    const send = (e: E) => {
      if (stopped) return
      count(owner, 1)
      void enqueue(() => {
        count(owner, -1)
        event(e, owner)
      })
    }

    let ran: Promise<void>

    running.set(id, entry)
    try {
      ran = surface.run(command, send, ctrl.signal)
    } catch (e) {
      ran = Promise.reject(e)
    }
    entry.done = ran
      .catch((e: unknown) => {
        try {
          send(surface.failed(command, message(e)))
        } catch (error) {
          log(`failed event could not be made: ${message(error)}`)
        }
      })
      .finally(() => {
        running.delete(id)
        tell()
      })
  }

  try {
    const saved = ports.load()

    model = saved ? (surface.restore ? surface.restore(saved.model) : (saved.model as M)) : surface.init()
    if (!saved) ports.save({ model })
  } catch (e) {
    fail(e)
  }
  if (!stopped) {
    try {
      for (const c of surface.start?.(model) ?? []) start(c, SURFACE_ACTOR)
    } catch (e) {
      log(`start commands failed: ${message(e)}`)
    }
  }

  return {
    model: () => model,
    version: () => version,
    cause: () => cause,
    failure: () => failure,
    read,
    absent,
    call: (path, name, args, actor, id) =>
      enqueue((): Answer => {
        if (stopped) return refused(failure ?? "surface stopped")

        const t = Date.now()
        // A refusal the surface keeps is committed as bookkeeping: a surface that fails to keep it fails as on any commit.
        const refuse = (reason: string): Answer => {
          if (surface.refused && !stopped) {
            try {
              const kept = surface.refused(model, { kind: "call", path, handle: name, args, actor, t, ...(id && { id }) }, reason)

              if (kept !== undefined) {
                commit(kept, { actor, call: true, path, quiet: true })
                tell()
              }
            } catch (e) {
              fail(e)
            }
          }

          return { outcome: "refused", reason }
        }

        let view: View | undefined

        try {
          view = read(path, actor)
        } catch (e) {
          fail(e)

          return refuse(failure!)
        }
        if (!view) return refuse(absent(path))

        const admitted = admit(view, path, name, args)

        if (typeof admitted === "string") return refuse(admitted)

        const call: Call = { kind: "call", path, handle: name, args, actor, t, ...(id && { id }) }
        let r: ReturnType<typeof surface.update>

        try {
          r = surface.update(model, call)
        } catch (e) {
          return refuse(message(e))
        }
        if ("refused" in r) return refuse(r.refused)

        const by: Cause = { actor, call: true, path, ...(r.quiet && { quiet: true as const }) }
        const prevModel = model
        const part = !r.quiet ? partOf(path, prevModel) ?? partOf(path, r.model) : undefined
        const beforePart = part !== undefined ? readPart(prevModel, part) : undefined

        let answer: View

        try {
          answer = surface.view(r.model, path, actor) ?? view
          commit(r.model, by)
        } catch (e) {
          fail(e)

          return refuse(failure!)
        }
        if (part !== undefined && beforePart !== undefined) {
          history.record(part, actor, beforePart, readPart(r.model, part), t)
          if (surface.parts) history.keep(surface.parts.list(r.model))
          savePast()
        } else if (surface.parts) {
          history.keep(surface.parts.list(r.model))
          savePast()
        }
        notify(r.notices, by)
        for (const c of r.commands ?? []) start(c, actor)
        tell()

        return { outcome: "written", view: answer }
      }),
    past: (part) => history.summary(defaultPart(part)),
    partOf: (path) => partOf(path),
    seal: (part) =>
      enqueue(() => {
        if (stopped) return
        const targets = part !== undefined ? [part] : surface.parts ? surface.parts.list(model) : ["default"]
        const t = Date.now()
        let changed = false

        for (const key of targets) {
          const current = readPart(model, key)

          if (current !== undefined && history.seal(key, current, t)) changed = true
        }
        if (changed) {
          savePast()
          tell()
        }
      }),
    undo: (part, actor = "person") =>
      enqueue(() => {
        if (stopped) return failure ?? "surface stopped"
        const key = defaultPart(part)
        const current = readPart(model, key)

        if (current === undefined) return `unknown part ${key}`
        const res = history.undo(key, current)

        if ("cannot" in res) return res.cannot
        try {
          commit(writePart(model, key, res.state), { actor, call: true })
          savePast()
          tell()
        } catch (e) {
          fail(e)

          return failure!
        }

        return undefined
      }),
    redo: (part, actor = "person") =>
      enqueue(() => {
        if (stopped) return failure ?? "surface stopped"
        const key = defaultPart(part)
        const res = history.redo(key)

        if ("cannot" in res) return res.cannot
        try {
          commit(writePart(model, key, res.state), { actor, call: true })
          savePast()
          tell()
        } catch (e) {
          fail(e)

          return failure!
        }

        return undefined
      }),
    reset: (part, actor = "person") =>
      enqueue(() => {
        if (stopped) return failure ?? "surface stopped"
        const key = defaultPart(part)
        const res = history.reset(key)

        if ("cannot" in res) return res.cannot
        try {
          commit(writePart(model, key, res.state), { actor, call: true })
          savePast()
          tell()
        } catch (e) {
          fail(e)

          return failure!
        }

        return undefined
      }),
    goto: (n, part, actor = "person") =>
      enqueue(() => {
        if (stopped) return failure ?? "surface stopped"
        const key = defaultPart(part)
        const current = readPart(model, key)

        if (current === undefined) return `unknown part ${key}`
        const res = history.goto(key, n, current, Date.now())

        if ("cannot" in res) return res.cannot
        try {
          commit(writePart(model, key, res.state), { actor, call: true })
          savePast()
          tell()
        } catch (e) {
          fail(e)

          return failure!
        }

        return undefined
      }),
    subscribe: (fn) => {
      listeners.add(fn)

      return () => {
        listeners.delete(fn)
      }
    },
    notices: (fn) => {
      hearers.add(fn)

      return () => {
        hearers.delete(fn)
      }
    },
    busy: () => running.size,
    jobs: () => [...[...running.values()].filter((r) => !r.session).map((r) => r.actor), ...[...pending].flatMap(([actor, n]) => Array<string>(n).fill(actor))],
    commands: () => [...running.values()].filter((r) => !r.session).map((r) => `${r.name} by ${r.actor}`),
    settled: () => enqueue(() => {}),
    active: () => {
      let working = false

      try {
        working = !stopped && (surface.working?.(model) ?? false)
      } catch (e) {
        log(`working check failed: ${message(e)}`)
      }

      return queued + [...running.values()].filter((r) => !r.session).length + Number(working)
    },
    stop: async () => {
      halt()

      let timer: ReturnType<typeof setTimeout> | undefined

      await Promise.race([
        Promise.all([...running.values()].map((r) => r.done)).then(() => queue),
        new Promise<void>((done) => {
          timer = setTimeout(done, STOP_MS)
        }),
      ])
      clearTimeout(timer)
    },
  }
}
