// Bridge connecting process-isolated surfaces (managed by Supervisor) into the Shell surface and HTTP door.
// Exposes lightweight proxy Surface adapters so ShellModel owns tabs, addresses, generations, and `/` present natively,
// while HTTP `/_s/<name>/*`, `/_/supervisor*`, actor-aware reads, and calls forward over authenticated loopback.
import type { IncomingMessage, ServerResponse } from "node:http"
import { revealed, surface, type Answer, type AnySurface, type Args, type View } from "../../core/index.ts"
import { loadProject, type ResolvedSurface } from "../../core/manifest.ts"
import type { DoorProxy } from "../../core/runtime/door.ts"
import { createSupervisor, type SupervisorEvent } from "../../core/runtime/supervisor.ts"
import { runSurfaceChecks, type SurfaceChecks } from "./checks.ts"
import { promptware } from "./promptware.ts"
import { withSettings } from "./hosting.ts"
import { addressed, whole } from "./surface.ts"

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

const findTab = (root: View | undefined, path: string): { tab: TabRow; subPath: string } | undefined => {
  const place = addressed(path)

  if (!place) return undefined
  const tabs = tabsOf(root)
  const tab = tabs.find((t) => t.at === `/${place.name}`)

  return tab ? { tab, subPath: place.path } : undefined
}

const sendJson = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  res.end(JSON.stringify(value))
}

const cacheKey = (actor: string, subPath: string) => `${actor}\0${subPath}`

const prefixNoticeAt = (surfaceName: string, at: string | undefined): string | undefined => {
  if (typeof at !== "string" || !at.startsWith("/")) return at
  if (at === `/${surfaceName}` || at.startsWith(`/${surfaceName}/`)) return at

  return `/${surfaceName}${at === "/" ? "" : at}`
}

export type ExternalBridgeOptions = {
  surfaces: ResolvedSurface[]
  stateDir: string
  projectRoot?: string
  dev?: boolean
  prefsFile?: string
  log?: (line: string) => void
}

export function createExternalBridge(options: ExternalBridgeOptions): {
  surfaces: Record<string, AnySurface>
  proxy: DoorProxy
  registerSurface: (spec: ResolvedSurface) => AnySurface
  unregisterSurface: (name: string) => Promise<void>
  /** The first file a surface's process said it loaded and is no longer what was loaded, or undefined. */
  changedCode: () => string | undefined
  /** The directory of the skill a registered surface belongs to, or undefined. */
  skillDir: (name: string) => string | undefined
} {
  const views = new Map<string, Map<string, View>>()
  const knownActors = new Set<string>(["person"])
  const lastBumpedVersion = new Map<string, number>()
  const pushers = new Map<string, Set<(event: { kind: "sync"; quiet?: true }) => void>>()
  const emitters = new Set<(event: string, data: unknown) => void>()
  const checksCache = new Map<string, SurfaceChecks>()
  let lastSyncedSurface: string | undefined
  let changedCode: string | undefined

  const emitAll = (event: string, data: unknown) => {
    for (const fn of emitters) fn(event, data)
  }

  const setView = (name: string, actor: string, subPath: string, view: View | undefined) => {
    let byKey = views.get(name)

    if (!byKey) {
      byKey = new Map()
      views.set(name, byKey)
    }

    const key = cacheKey(actor, subPath)

    if (view === undefined) byKey.delete(key)
    else byKey.set(key, view)
  }

  const evictSubPaths = (name: string) => {
    const byKey = views.get(name)

    if (!byKey) return
    for (const key of [...byKey.keys()]) {
      if (!key.endsWith("\0/")) byKey.delete(key)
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

  const refreshRootAllActors = async (name: string) => {
    const actors = [...knownActors]

    await Promise.all(actors.map((actor) => refreshPath(name, "/", actor)))
  }

  const handleEvent = (event: SupervisorEvent) => {
    if (event.kind === "status") {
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
      const alreadyBumped = event.version > 0 && event.version <= (lastBumpedVersion.get(event.name) ?? 0)
      const isAgentActor = event.cause?.actor === "agent" || Boolean(event.cause?.actor?.startsWith("agent:") || event.cause?.actor?.startsWith("member:"))
      const shouldBump = !event.cause?.quiet && !isAgentActor
      const prevRoot = views.get(event.name)?.get(cacheKey("person", "/"))

      evictSubPaths(event.name)
      void refreshRootAllActors(event.name).then(() => {
        const nextRoot = views.get(event.name)?.get(cacheKey("person", "/"))
        const rootChanged = nextRoot !== undefined && JSON.stringify(prevRoot) !== JSON.stringify(nextRoot)

        if (shouldBump && !alreadyBumped && !rootChanged) {
          emitAll("gen-bump", { name: event.name, actor: event.cause?.actor ?? "surface", syncPending: false })
        }
        bumpTabs(event.name, !shouldBump)
      })
    }
  }

  const supervisor = createSupervisor({
    surfaces: options.surfaces,
    stateDir: options.stateDir,
    ...(options.projectRoot && { projectRoot: options.projectRoot }),
    ...(options.dev !== undefined && { dev: options.dev }),
    ...(options.log && { log: options.log }),
    onEvent: handleEvent,
  })

  const adapted: Record<string, AnySurface> = {}

  const makeAdapter = (spec: ResolvedSurface): AnySurface => {
    const name = spec.name

    return surface<null, { kind: "sync"; quiet?: true }, { kind: "watch" }>({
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
        lastSyncedSurface = name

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
    }) as AnySurface
  }

  for (const spec of options.surfaces) {
    if (!spec.serve?.length || spec.broken) continue
    adapted[spec.name] = makeAdapter(spec)
  }

  const registerSurface = (spec: ResolvedSurface): AnySurface => {
    supervisor.register(spec)

    const adapter = makeAdapter(spec)

    adapted[spec.name] = adapter
    emitAll("supervisor", supervisor.allStatus())

    return adapter
  }

  const unregisterSurface = async (name: string): Promise<void> => {
    await supervisor.unregister(name)
    delete adapted[name]
    views.delete(name)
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
          sendJson(res, 404, { error: `unknown supervised surface ${name}` })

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

      const promptMatch = /^\/_\/skill\/([a-z][a-z0-9-]*)$/.exec(path)

      if (promptMatch && req.method === "GET") {
        const name = promptMatch[1]!
        let skillDir = supervisor.spec(name)?.skillDir

        if (!skillDir && options.projectRoot) {
          const fresh = await loadProject(options.projectRoot).catch(() => undefined)

          skillDir = fresh?.surfaces.find((s) => s.name === name)?.skillDir
        }
        sendJson(res, skillDir ? 200 : 404, skillDir ? { files: promptware(skillDir) } : { error: `no skill holds the ${name} surface` })

        return true
      }

      const checksMatch = /^\/_\/checks\/([a-z][a-z0-9-]*)$/.exec(path)

      if (checksMatch && (req.method === "GET" || req.method === "POST")) {
        const name = checksMatch[1]!
        let dir = supervisor.spec(name)?.dir

        if (!dir && options.projectRoot) {
          const fresh = await loadProject(options.projectRoot).catch(() => undefined)
          const spec = fresh?.surfaces.find((s) => s.name === name && !s.broken)

          dir = spec?.dir
        }
        if (!dir) {
          sendJson(res, 404, { error: `unknown surface ${name}` })

          return true
        }
        if (req.method === "GET" && checksCache.has(name)) {
          sendJson(res, 200, checksCache.get(name))

          return true
        }

        const result = await runSurfaceChecks(dir, name)

        checksCache.set(name, result)
        sendJson(res, 200, result)

        return true
      }

      const proxyMatch = /^\/_s\/([a-z][a-z0-9-]*)(\/.*)?$/.exec(path)

      if (proxyMatch) {
        const name = proxyMatch[1]!

        if (!supervisor.has(name) && options.projectRoot) {
          const fresh = await loadProject(options.projectRoot).catch(() => undefined)
          const spec = fresh?.surfaces.find((s) => s.name === name && !s.broken && s.serve?.length)

          if (spec) supervisor.register(spec)
        }
        if (!supervisor.has(name)) {
          sendJson(res, 404, { error: `unknown supervised surface ${name}` })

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
        const openSurfaces = new Set(tabsOf(root).map((t) => t.surface).filter((name) => supervisor.has(name)))

        await Promise.all([...openSurfaces].map((name) => refreshPath(name, "/", actor)))

        return
      }

      const target = findTab(root, path)

      if (!target || !supervisor.has(target.tab.surface)) return
      await refreshPath(target.tab.surface, "/", actor)
      if (target.subPath !== "/") await refreshPath(target.tab.surface, target.subPath, actor)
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
      const result = await supervisor.call(tab.surface, subPath, handle, args, actor)

      if (result.outcome === "refused") return result
      if (!result.quiet && typeof result.version === "number") {
        lastBumpedVersion.set(tab.surface, Math.max(lastBumpedVersion.get(tab.surface) ?? 0, result.version))
      }
      evictSubPaths(tab.surface)
      await refreshRootAllActors(tab.surface)
      if (subPath !== "/") await refreshPath(tab.surface, subPath, actor)
      bumpTabs(tab.surface, true)

      return { outcome: "written", view: revealed(whole(result.view, tab.at)), ...(result.quiet && { quiet: true as const }) }
    },

    async afterShellCall(handle: string, args: Args, afterRoot: View | undefined): Promise<void> {
      if (handle === "open" && typeof args.surface === "string" && supervisor.has(args.surface)) {
        const st = await supervisor.ensure(args.surface)

        if (st.state === "ready") await refreshRootAllActors(args.surface)
        bumpTabs(args.surface, true)
      } else if (handle === "open_path") {
        const openSurfaces = [...new Set(tabsOf(afterRoot).map((t) => t.surface).filter((name) => supervisor.has(name)))]

        await Promise.all(
          openSurfaces.map(async (name) => {
            if (supervisor.status(name).state === "stopped") {
              const st = await supervisor.ensure(name)

              if (st.state === "ready") await refreshRootAllActors(name)
              bumpTabs(name, true)
            }
          })
        )
      } else if (handle === "close") {
        const stillOpen = new Set(tabsOf(afterRoot).map((t) => t.surface))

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

    consumeChangedSurface(): string | undefined {
      const surfaceName = lastSyncedSurface

      lastSyncedSurface = undefined

      return surfaceName
    },

    async close(): Promise<void> {
      await supervisor.stopAll()
    },
  }

  return { surfaces: adapted, proxy, registerSurface, unregisterSurface, changedCode: () => changedCode, skillDir: (name) => supervisor.spec(name)?.skillDir }
}
