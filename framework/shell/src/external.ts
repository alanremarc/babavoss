// Bridge connecting process-isolated surfaces (managed by Supervisor) into the Shell surface and HTTP door.
// Exposes lightweight proxy Surface adapters so ShellModel owns tabs, addresses, generations, activity, and `/`
// present natively, while HTTP `/_s/<name>/*`, `/_/supervisor*`, reads, and calls forward over authenticated loopback.
import type { IncomingMessage, ServerResponse } from "node:http"
import {
  createSupervisor,
  loadProject,
  revealed,
  surface,
  type Answer,
  type AnySurface,
  type Args,
  type DoorProxy,
  type ResolvedSurface,
  type SupervisorEvent,
  type View,
} from "../../core/index.ts"
import { runSurfaceChecks, type SurfaceChecks } from "./checks.ts"
import { withSettings } from "./hosting.ts"
import { addressed, whole } from "./surface.ts"

type TabRow = { at: string; n: number; surface: string }

const tabsOf = (root: View | undefined): TabRow[] => {
  if (!root || !Array.isArray(root.tabs)) return []

  return root.tabs.filter(
    (t): t is TabRow => !!t && typeof t === "object" && !Array.isArray(t) && typeof (t as { at?: unknown }).at === "string" && typeof (t as { n?: unknown }).n === "number" && typeof (t as { surface?: unknown }).surface === "string"
  )
}

const findTab = (root: View | undefined, path: string): { tab: TabRow; subPath: string } | undefined => {
  const place = addressed(path)

  if (!place) return undefined
  const tabs = tabsOf(root)
  const tab = "n" in place ? tabs.find((t) => t.n === place.n) : tabs.find((t) => t.at === `/${place.name}`)

  return tab ? { tab, subPath: place.path } : undefined
}

const sendJson = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  res.end(JSON.stringify(value))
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
} {
  const views = new Map<string, Map<string, View>>()
  const pushers = new Map<string, Set<(event: { kind: "sync"; rev: number; quiet?: true }) => void>>()
  const emitters = new Set<(event: string, data: unknown) => void>()
  const checksCache = new Map<string, SurfaceChecks>()
  let rev = 1
  let changedCode: string | undefined

  const emitAll = (event: string, data: unknown) => {
    for (const fn of emitters) fn(event, data)
  }

  const setView = (name: string, subPath: string, view: View | undefined) => {
    let byPath = views.get(name)

    if (!byPath) {
      byPath = new Map()
      views.set(name, byPath)
    }
    if (view === undefined) byPath.delete(subPath)
    else byPath.set(subPath, view)
  }

  const bumpTabs = (name: string, quiet = false) => {
    const next = rev++

    for (const send of pushers.get(name) ?? []) send({ kind: "sync", rev: next, ...(quiet && { quiet: true as const }) })
  }

  const refreshPath = async (name: string, subPath: string, actor = "person") => {
    const res = await supervisor.read(name, subPath, actor, true)

    if (res.ok) setView(name, subPath, res.view)
    else if (res.status === 404) setView(name, subPath, undefined)

    return res
  }

  const handleEvent = (event: SupervisorEvent) => {
    if (event.kind === "status") {
      emitAll("supervisor", supervisor.allStatus())
      if (event.status.state === "broken") bumpTabs(event.name, true)
    } else if (event.kind === "notice") {
      emitAll("notice", { ...event.notice, from: event.notice.from ?? event.name })
    } else if (event.kind === "code") {
      changedCode ??= event.file
    } else if (event.kind === "change") {
      const shouldBump = !event.cause?.quiet && !(event.cause?.actor === "agent" || event.cause?.actor?.startsWith("agent:"))
      const prevRoot = views.get(event.name)?.get("/")

      void refreshPath(event.name, "/", "person").then((res) => {
        const rootChanged = res.ok && JSON.stringify(prevRoot) !== JSON.stringify(res.view)

        if (shouldBump && !rootChanged) emitAll("gen-bump", event.name)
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

    return surface<{ rev: number }, { kind: "sync"; rev: number; quiet?: true }, { kind: "watch" }>({
      description: spec.description,
      ...(spec.icon && { icon: spec.icon }),
      init: () => ({ rev: 0 }),
      restore: () => ({ rev: 0 }),
      start: () => [{ kind: "watch" }],
      session: () => true,
      working: () => {
        const st = supervisor.status(name)

        return st.state === "ready" && st.working
      },
      update: (_model, msg) =>
        msg.kind === "sync"
          ? { model: { rev: msg.rev }, ...(msg.quiet && { quiet: true as const }) }
          : { refused: `calls to ${name} must go through its process` },
      view: (_model, path) => {
        const st = supervisor.status(name)

        if (st.state === "broken") return { title: name, broken: st.error }

        const cached = views.get(name)?.get(path)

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
      failed: () => ({ kind: "sync", rev: rev++ }),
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
    emitAll("supervisor", supervisor.allStatus())
  }

  const proxy: DoorProxy = {
    async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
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

        if (next.state === "ready") await refreshPath(name, "/")
        bumpTabs(name, true)
        emitAll("supervisor", supervisor.allStatus())
        sendJson(res, 200, next)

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
        await supervisor.proxy(name, req, res, (html) => withSettings(html, undefined, options.prefsFile))

        return true
      }

      return false
    },

    async beforeRead(path: string, root: View | undefined): Promise<void> {
      if (path === "/") {
        const openSurfaces = new Set(tabsOf(root).map((t) => t.surface).filter((name) => supervisor.has(name)))

        await Promise.all([...openSurfaces].map((name) => refreshPath(name, "/")))

        return
      }

      const target = findTab(root, path)

      if (!target || !supervisor.has(target.tab.surface)) return
      await refreshPath(target.tab.surface, "/")
      if (target.subPath !== "/") await refreshPath(target.tab.surface, target.subPath)
    },

    isExternal(path: string, root: View | undefined): boolean {
      const target = findTab(root, path)

      return Boolean(target && supervisor.has(target.tab.surface))
    },

    async callExternal(path: string, handle: string, args: Args, actor: string, root: View | undefined): Promise<Answer> {
      const target = findTab(root, path)

      if (!target || !supervisor.has(target.tab.surface)) return { outcome: "refused", reason: `nothing at ${path}` }

      const { tab, subPath } = target
      const result = await supervisor.call(tab.surface, subPath, handle, args, actor)

      if (result.outcome === "refused") return result
      await refreshPath(tab.surface, "/")
      if (subPath !== "/") await refreshPath(tab.surface, subPath)
      bumpTabs(tab.surface, true)

      return { outcome: "written", view: revealed(whole(result.view, tab.at)) }
    },

    async afterShellCall(handle: string, args: Args, afterRoot: View | undefined): Promise<void> {
      if (handle === "open" && typeof args.surface === "string" && supervisor.has(args.surface)) {
        const st = await supervisor.ensure(args.surface)

        if (st.state === "ready") await refreshPath(args.surface, "/")
        bumpTabs(args.surface, true)
      } else if (handle === "open_path") {
        const openSurfaces = [...new Set(tabsOf(afterRoot).map((t) => t.surface).filter((name) => supervisor.has(name)))]

        await Promise.all(
          openSurfaces.map(async (name) => {
            if (supervisor.status(name).state === "stopped") {
              const st = await supervisor.ensure(name)

              if (st.state === "ready") await refreshPath(name, "/")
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
            .map((name) => supervisor.stop(name))
        )
      }
    },

    subscribe(emit: (event: string, data: unknown) => void): () => void {
      emitters.add(emit)

      return () => {
        emitters.delete(emit)
      }
    },

    async close(): Promise<void> {
      await supervisor.stopAll()
    },
  }

  return { surfaces: adapted, proxy, registerSurface, unregisterSurface, changedCode: () => changedCode }
}
