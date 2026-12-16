// Bridge connecting process-isolated babas (managed by Supervisor) into the Shell baba and HTTP door.
// Exposes lightweight proxy Baba adapters so ShellModel owns tabs, addresses, generations, and `/` present natively,
// while HTTP `/_s/<name>/*`, `/_/supervisor*`, actor-aware reads, and calls forward over authenticated loopback.
// The root skill's baba is mapped onto the root's own places (/skills, /settings) and outlives every tab's closing.
// It also watches the settings file and tells every open shell when it changes.
import type { IncomingMessage, ServerResponse } from "node:http"
import { BABA_ACTOR, revealed, baba, type Answer, type AnyBaba, type Args, type View } from "../../../core/index.ts"
import { settingsFile, watchSettings } from "../../../core/settings.ts"
import { loadProject, type ResolvedBaba } from "../../runtime/manifest.ts"
import { OWN_SKILL } from "../../runtime/places.ts"
import type { DoorProxy } from "../../runtime/door.ts"
import { createSupervisor, type Supervisor, type SupervisorEvent, type SupervisorOptions } from "../../runtime/supervisor.ts"
import { runBabaTests, type BabaReport } from "./tests.ts"
import { runHealth } from "./health.ts"
import { withSettings } from "./hosting.ts"
import { addressed, addressOf, whole } from "./shell.ts"

type TabRow = { at: string; n: number; surface: string }

const tabsOf = (root: View | undefined): TabRow[] => {
  if (!root || !Array.isArray(root.tabs)) return []

  return root.tabs.filter(
    (t): t is TabRow =>
      !!t &&
      typeof t === "object" &&
      !Array.isArray(t) &&
      typeof (t as { at?: unknown }).at === "string" &&
      typeof (t as { n?: unknown }).n === "number" &&
      typeof (t as { surface?: unknown }).surface === "string"
  )
}

/** The tab a path is in, or the root skill's baba where it is in the root's own places, and the path within it. */
const findTab = (root: View | undefined, path: string): { tab: TabRow; subPath: string } | undefined => {
  const place = addressed(path)

  if (!place) return undefined
  if (place.name === OWN_SKILL) return { tab: { at: addressOf({ surface: OWN_SKILL }), n: 0, surface: OWN_SKILL }, subPath: place.path }

  const tab = tabsOf(root).find((t) => t.at === `/${place.name}`)

  return tab ? { tab, subPath: place.path } : undefined
}

const sendJson = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  res.end(JSON.stringify(value))
}

const cacheKey = (actor: string, subPath: string) => `${actor}\0${subPath}`

const prefixNoticeAt = (babaName: string, at: string | undefined): string | undefined => {
  if (typeof at !== "string" || !at.startsWith("/")) return at
  // The root skill's baba's paths are the root's own.
  if (babaName === OWN_SKILL) return at
  if (at === `/${babaName}` || at.startsWith(`/${babaName}/`)) return at

  return `/${babaName}${at === "/" ? "" : at}`
}

export type ExternalBridgeOptions = {
  babas: ResolvedBaba[]
  stateDir: string
  projectRoot?: string
  projectStateDir?: string
  dev?: boolean
  prefsFile?: string
  log?: (line: string) => void
  /** What runs the babas' processes: the supervisor, or a spec's stand-in for one. */
  supervise?: (options: SupervisorOptions) => Supervisor
}

export function createExternalBridge(options: ExternalBridgeOptions): {
  babas: Record<string, AnyBaba>
  proxy: DoorProxy
  registerBaba: (spec: ResolvedBaba) => AnyBaba
  unregisterBaba: (name: string) => Promise<void>
  /** The first file a baba's process said it loaded and is no longer what was loaded, or undefined. */
  changedCode: () => string | undefined
  /** The directory of the skill a registered baba belongs to, or undefined. */
  skillDir: (name: string) => string | undefined
  /** A value that changes whenever a supervised baba's kept views, or its state, may read otherwise; undefined for any other. */
  stamp: (name: string) => number | undefined
} {
  const views = new Map<string, Map<string, View>>()
  // The refresh a told change started, which a read waits for before it takes what is kept.
  const refreshing = new Map<string, Promise<void>>()
  // A call under way on a baba: the changes its stream tells meanwhile wait, and those the call's own refresh covers are dropped.
  const calling = new Map<string, number>()
  const held = new Map<string, SupervisorEvent[]>()
  // The latest version of a baba the bridge has refreshed after a call of its own: a later frame telling it again is no news.
  const handled = new Map<string, number>()
  const knownActors = new Set<string>(["person"])
  const lastBumpedVersion = new Map<string, number>()
  const pushers = new Map<string, Set<(event: { kind: "sync"; quiet?: true }) => void>>()
  const emitters = new Set<(event: string, data: unknown) => void>()
  const reports = new Map<string, BabaReport>()
  let lastSyncedBaba: string | undefined
  let changedCode: string | undefined

  const emitAll = (event: string, data: unknown) => {
    for (const fn of emitters) fn(event, data)
  }
  // The person's settings file is the one signal of a settings change: each shell is told, and reads it again.
  const unwatchSettings = watchSettings(settingsFile(), () => emitAll("settings", {}))

  // Each change to what a baba's views read from, counted: what its tab says at / is made again once this moves.
  const touched = new Map<string, number>()
  const touch = (name: string) => touched.set(name, (touched.get(name) ?? 0) + 1)

  const setView = (name: string, actor: string, subPath: string, view: View | undefined) => {
    let byKey = views.get(name)

    if (!byKey) {
      byKey = new Map()
      views.set(name, byKey)
    }

    const key = cacheKey(actor, subPath)
    const was = byKey.get(key)

    // Only a view that reads otherwise is a change: one asked again and the same leaves what is made of it at / standing.
    if (view === undefined ? was !== undefined : was === undefined || JSON.stringify(was) !== JSON.stringify(view)) touch(name)
    if (view === undefined) byKey.delete(key)
    else byKey.set(key, view)
  }

  const evictSubPaths = (name: string) => {
    const byKey = views.get(name)

    if (!byKey) return
    for (const key of [...byKey.keys()]) {
      if (!key.endsWith("\0/")) {
        touch(name)
        byKey.delete(key)
      }
    }
  }

  const bumpTabs = (name: string, quiet = false) => {
    for (const send of pushers.get(name) ?? []) send({ kind: "sync", ...(quiet && { quiet: true as const }) })
  }

  const refreshPath = async (name: string, subPath: string, actor = "person") => {
    knownActors.add(actor)

    const res = await supervisor.read(name, subPath, actor, true)

    if (res.ok) setView(name, actor, subPath, res.view)
    else if (res.status === 404) setView(name, actor, subPath, undefined)

    return res
  }

  const refreshRootAllActors = async (name: string, except?: string) => {
    const actors = [...knownActors].filter((actor) => actor !== except)

    await Promise.all(actors.map((actor) => refreshPath(name, "/", actor)))
  }

  /**
   * The view at `subPath` for `actor` as the baba answers now, after any refresh under way. Always asked for: a baba's
   * view may read what no change of its tells, as files reads the disk, so a kept one is never taken as standing.
   */
  const fresh = async (name: string, subPath: string, actor: string) => {
    knownActors.add(actor)
    await refreshing.get(name)
    await refreshPath(name, subPath, actor)
  }

  const handleEvent = (event: SupervisorEvent) => {
    if (event.kind === "status") {
      touch(event.name)
      // A process that stops or starts again counts its versions afresh.
      if (event.status.state !== "ready") handled.delete(event.name)
      emitAll("supervisor", supervisor.allStatus())
      if (event.status.state === "broken") bumpTabs(event.name, true)
    } else if (event.kind === "notice") {
      const at = prefixNoticeAt(event.name, event.notice.at)

      emitAll("notice", { ...event.notice, ...(at !== undefined && { at }), from: event.notice.from ?? event.name })
    } else if (event.kind === "code") {
      changedCode ??= event.file
    } else if (event.kind === "proxied-write") {
      if (typeof event.version === "number") {
        lastBumpedVersion.set(event.name, Math.max(lastBumpedVersion.get(event.name) ?? 0, event.version))
      }
      evictSubPaths(event.name)
      emitAll("gen-bump", { name: event.name, actor: event.actor, syncPending: true })
    } else if (event.kind === "change") {
      // While a call of the bridge's own runs on the baba, what its stream tells waits for the call's answer (see callExternal).
      if (calling.has(event.name)) {
        held.set(event.name, [...(held.get(event.name) ?? []), event])

        return
      }
      // A frame of a version the bridge refreshed after its own call tells nothing new: the call's answer did, once.
      if (!event.first && event.version > 0 && event.version <= (handled.get(event.name) ?? 0)) return
      changed(event)
    }
  }

  /** A change the baba's stream told: every actor's view of it fetched again, and the shell's tabs told once that is done. */
  const changed = (event: Extract<SupervisorEvent, { kind: "change" }>) => {
    const alreadyBumped = event.version > 0 && event.version <= (lastBumpedVersion.get(event.name) ?? 0)
    // The supervisor tells a baba of any agent as `agent`, so that is all a baba's cause can name.
    const isAgentActor = event.cause?.actor === "agent"
    const shouldBump = !event.cause?.quiet && !isAgentActor
    const prevRoot = views.get(event.name)?.get(cacheKey("person", "/"))
    // A refresh that fails is let go all the same: a read waits for it, and must not fail with it ever after.
    const done = refreshRootAllActors(event.name)
      .then(() => {
        const nextRoot = views.get(event.name)?.get(cacheKey("person", "/"))
        const rootChanged = nextRoot !== undefined && JSON.stringify(prevRoot) !== JSON.stringify(nextRoot)

        if (shouldBump && !alreadyBumped && !rootChanged) {
          // A change no call made is the baba's own, whoever started the command that made it.
          emitAll("gen-bump", { name: event.name, actor: event.cause?.call ? event.cause.actor : BABA_ACTOR, syncPending: false })
        }
        bumpTabs(event.name, !shouldBump)
      })
      .catch(() => {})
      .finally(() => {
        if (refreshing.get(event.name) === done) refreshing.delete(event.name)
      })

    evictSubPaths(event.name)
    refreshing.set(event.name, done)
  }

  const supervisor = (options.supervise ?? createSupervisor)({
    babas: options.babas,
    stateDir: options.stateDir,
    ...(options.projectRoot && { projectRoot: options.projectRoot }),
    ...(options.projectStateDir && { projectStateDir: options.projectStateDir }),
    ...(options.dev !== undefined && { dev: options.dev }),
    ...(options.log && { log: options.log }),
    onEvent: handleEvent,
  })

  const adapted: Record<string, AnyBaba> = {}

  const makeAdapter = (spec: ResolvedBaba): AnyBaba => {
    const name = spec.name

    return baba<null, { kind: "sync"; quiet?: true }, { kind: "watch" }>({
      description: spec.description,
      ...(spec.icon && { icon: spec.icon }),
      init: () => null,
      restore: () => null,
      start: () => [{ kind: "watch" }],
      session: () => true,
      working: () => {
        const st = supervisor.status(name)

        return st.state === "ready" && st.working
      },
      update: (_model, msg) => {
        if (msg.kind !== "sync") return { refused: `calls to ${name} must go through its process` }
        lastSyncedBaba = name

        return { model: null, ...(msg.quiet && { quiet: true as const }) }
      },
      view: (_model, path, actor = "person") => {
        const st = supervisor.status(name)

        if (st.state === "broken") return { title: name, broken: st.error }

        const byKey = views.get(name)
        const cached = byKey?.get(cacheKey(actor, path)) ?? byKey?.get(cacheKey("person", path))

        if (cached) return cached
        if (path === "/") return { title: name }

        return undefined
      },
      run: async (_cmd, send, signal) => {
        let set = pushers.get(name)

        if (!set) {
          set = new Set()
          pushers.set(name, set)
        }
        set.add(send)
        await new Promise<void>((done) => {
          if (signal.aborted) return done()
          signal.addEventListener("abort", () => done(), { once: true })
        })
        set.delete(send)
      },
      failed: () => ({ kind: "sync" }),
    }) as AnyBaba
  }

  for (const spec of options.babas) {
    if (!spec.serve?.length || spec.broken) continue
    adapted[spec.name] = makeAdapter(spec)
  }

  const registerBaba = (spec: ResolvedBaba): AnyBaba => {
    supervisor.register(spec)

    const adapter = makeAdapter(spec)

    adapted[spec.name] = adapter
    emitAll("supervisor", supervisor.allStatus())

    return adapter
  }

  const unregisterBaba = async (name: string): Promise<void> => {
    await supervisor.unregister(name)
    delete adapted[name]
    views.delete(name)
    touch(name)
    handled.delete(name)
    lastBumpedVersion.delete(name)
    emitAll("supervisor", supervisor.allStatus())
  }

  const proxy: DoorProxy = {
    async handleHttp(req: IncomingMessage, res: ServerResponse, trusted = false): Promise<boolean> {
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      const path = url.pathname

      if (path === "/_/supervisor" && req.method === "GET") {
        sendJson(res, 200, supervisor.allStatus())

        return true
      }

      const restartMatch = /^\/_\/supervisor\/([a-z][a-z0-9-]*)\/restart$/.exec(path)

      if (restartMatch && req.method === "POST") {
        const name = restartMatch[1]!

        if (!supervisor.has(name)) {
          sendJson(res, 404, { error: `unknown supervised baba ${name}` })

          return true
        }
        const next = await supervisor.restart(name)

        lastBumpedVersion.delete(name)
        evictSubPaths(name)
        if (next.state === "ready") await refreshRootAllActors(name)
        bumpTabs(name, true)
        emitAll("supervisor", supervisor.allStatus())
        sendJson(res, 200, next)

        return true
      }

      const reportAt = /^\/_\/checks\/([a-z][a-z0-9-]*)$/.exec(path)

      if (reportAt && (req.method === "GET" || req.method === "POST")) {
        const name = reportAt[1]!
        let dir = supervisor.spec(name)?.dir

        if (!dir && options.projectRoot) {
          const fresh = await loadProject(options.projectRoot).catch(() => undefined)
          const spec = fresh?.babas.find((s) => s.name === name && !s.broken)

          dir = spec?.dir
        }
        if (!dir) {
          sendJson(res, 404, { error: `unknown baba ${name}` })

          return true
        }
        if (req.method === "GET" && reports.has(name)) {
          sendJson(res, 200, reports.get(name))

          return true
        }

        const readSkill = async () => {
          if (!supervisor.has(OWN_SKILL)) return undefined

          const at = await supervisor.read(OWN_SKILL, `/skills/${name}`, "person", true)

          return at.ok ? at.view : undefined
        }
        const [tests, health] = await Promise.all([runBabaTests(dir, name), runHealth(dir, readSkill)])
        const result = { tests, health }

        reports.set(name, result)
        sendJson(res, 200, result)

        return true
      }

      const proxyMatch = /^\/_s\/([a-z][a-z0-9-]*)(\/.*)?$/.exec(path)

      if (proxyMatch) {
        const name = proxyMatch[1]!

        if (!supervisor.has(name) && options.projectRoot) {
          const fresh = await loadProject(options.projectRoot).catch(() => undefined)
          const spec = fresh?.babas.find((s) => s.name === name && !s.broken && s.serve?.length)

          if (spec) supervisor.register(spec)
        }
        if (!supervisor.has(name)) {
          sendJson(res, 404, { error: `unknown supervised baba ${name}` })

          return true
        }
        await supervisor.proxy(name, req, res, (html) => withSettings(html, undefined, options.prefsFile), { trusted })

        return true
      }

      return false
    },

    async beforeRead(path: string, root: View | undefined, actor = "person"): Promise<void> {
      knownActors.add(actor)
      if (path === "/") {
        const openBabas = new Set(tabsOf(root).map((t) => t.surface).filter((name) => supervisor.has(name)))

        await Promise.all([...openBabas].map((name) => fresh(name, "/", actor)))

        return
      }

      const target = findTab(root, path)

      if (!target || !supervisor.has(target.tab.surface)) return
      await Promise.all([fresh(target.tab.surface, "/", actor), ...(target.subPath !== "/" ? [fresh(target.tab.surface, target.subPath, actor)] : [])])
    },

    warm(path: string, root: View | undefined): void {
      const target = findTab(root, path)

      if (target && supervisor.has(target.tab.surface)) void supervisor.ensure(target.tab.surface)
    },

    isExternal(path: string, root: View | undefined): boolean {
      const target = findTab(root, path)

      return Boolean(target && supervisor.has(target.tab.surface))
    },

    async callExternal(path: string, handle: string, args: Args, actor: string, root: View | undefined): Promise<Answer> {
      const target = findTab(root, path)

      if (!target || !supervisor.has(target.tab.surface)) return { outcome: "refused", reason: `nothing at ${path}` }

      knownActors.add(actor)

      const { tab, subPath } = target
      const name = tab.surface

      calling.set(name, (calling.get(name) ?? 0) + 1)

      // Once the call and what follows it are done: what the stream told meanwhile is taken, but the frames the call's refresh covers.
      const settle = () => {
        const left = (calling.get(name) ?? 1) - 1

        if (left > 0) return void calling.set(name, left)
        calling.delete(name)

        const waiting = held.get(name) ?? []

        held.delete(name)
        for (const event of waiting) if (event.kind === "change") handleEvent(event)
      }
      let result: Awaited<ReturnType<typeof supervisor.call>>

      try {
        result = await supervisor.call(name, subPath, handle, args, actor, true)
      } catch (error) {
        settle()
        throw error
      }
      if (result.outcome === "refused") {
        settle()

        return result
      }
      if (!result.quiet && typeof result.version === "number") {
        lastBumpedVersion.set(name, Math.max(lastBumpedVersion.get(name) ?? 0, result.version))
      }

      const { version, view } = result

      // The caller's view at the path it called is the answer's. Every other view of the baba is fetched again after the
      // answer, and the shell's tabs told once that is done: a read meanwhile waits for it.
      evictSubPaths(name)
      setView(name, actor, subPath, view)

      const done: Promise<void> = refreshRootAllActors(name, subPath === "/" ? actor : undefined)
        .then(() => {
          if (typeof version === "number") handled.set(name, Math.max(handled.get(name) ?? 0, version))
          bumpTabs(name, true)
        })
        .catch(() => {})
        .finally(() => {
          if (refreshing.get(name) === done) refreshing.delete(name)
          settle()
        })

      refreshing.set(name, done)

      return { outcome: "written", view: revealed(whole(view, tab.at)), ...(result.quiet && { quiet: true as const }) }
    },

    async afterShellCall(handle: string, args: Args, afterRoot: View | undefined): Promise<void> {
      if (handle === "open" && typeof args.name === "string" && supervisor.has(args.name)) {
        const st = await supervisor.ensure(args.name)

        if (st.state === "ready") await refreshRootAllActors(args.name)
        bumpTabs(args.name, true)
      } else if (handle === "open_path") {
        const openBabas = [...new Set(tabsOf(afterRoot).map((t) => t.surface).filter((name) => supervisor.has(name)))]

        await Promise.all(
          openBabas.map(async (name) => {
            if (supervisor.status(name).state === "stopped") {
              const st = await supervisor.ensure(name)

              if (st.state === "ready") await refreshRootAllActors(name)
              bumpTabs(name, true)
            }
          })
        )
      } else if (handle === "close") {
        // The root skill's baba stands in no tab, and stays up whatever closes.
        const stillOpen = new Set([OWN_SKILL, ...tabsOf(afterRoot).map((t) => t.surface)])

        await Promise.all(
          supervisor
            .names()
            .filter((name) => !stillOpen.has(name) && supervisor.status(name).state !== "stopped")
            .map(async (name) => {
              lastBumpedVersion.delete(name)
              await supervisor.stop(name)
            })
        )
      }
    },

    subscribe(emit: (event: string, data: unknown) => void): () => void {
      emitters.add(emit)

      return () => {
        emitters.delete(emit)
      }
    },

    consumeChangedBaba(): string | undefined {
      const babaName = lastSyncedBaba

      lastSyncedBaba = undefined

      return babaName
    },

    async close(): Promise<void> {
      unwatchSettings()
      await supervisor.stopAll()
    },
  }

  return {
    babas: adapted,
    proxy,
    registerBaba,
    unregisterBaba,
    changedCode: () => changedCode,
    skillDir: (name) => supervisor.spec(name)?.skillDir,
    stamp: (name) => (supervisor.has(name) ? (touched.get(name) ?? 0) : undefined),
  }
}
