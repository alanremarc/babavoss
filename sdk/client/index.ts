// Optional browser helper for skills: connects a page to its baba, with no dependencies

import { ERROR_CODES } from "../contracts/index.ts"
import type {
  ActResult,
  BlueprintState,
  CapabilityName,
  ConfigLayer,
  ExecParams,
  ExecResult,
  FsReadParams,
  FsReadResult,
  FsWatchEvent,
  FsWatchParams,
  FsWriteParams,
  FsWriteResult,
  HostCapabilityClient,
  LayeredSkillSettingsSnapshot,
  NetParams,
  NetResult,
  RpcDaemonToClient,
  SkillSettingsBridge,
  SkillSettingsValues,
  HostErrorShape,
  BabaBootstrapEnv,
  BabaProgram,
  BabaView,
} from "../contracts/index.ts"

export type LeaseRole = "leader" | "follower"

export interface ViewPushEvent {
  readonly gen: number
  readonly view: BabaView
}

export interface RoleChangeEvent {
  readonly role: LeaseRole
  readonly gen: number
}

export interface PersonActResponse {
  readonly gen: number
  readonly result: ActResult
  readonly view?: BabaView
}

export interface PersonViewResponse {
  readonly gen: number
  readonly view: BabaView
}

export interface BabaBridge {
  readonly role: LeaseRole
  readonly gen: number
  readonly host: HostCapabilityClient
  view(route?: string): Promise<PersonViewResponse>
  act(action: string, payload?: unknown, route?: string): Promise<PersonActResponse>
  subscribe(listener: (event: ViewPushEvent) => void): () => void
  onRoleChange(listener: (event: RoleChangeEvent) => void): () => void
  stealLease(): void
  close?(): void
}

interface InjectedBridge {
  readonly role: LeaseRole
  readonly gen: number
  view(route?: string): Promise<PersonViewResponse>
  act(action: string, payload?: unknown, route?: string): Promise<PersonActResponse>
  subscribe(listener: (event: ViewPushEvent) => void): () => void
  onRoleChange(listener: (event: RoleChangeEvent) => void): () => void
  stealLease(): void
}

interface BabaGlobalScope extends BabaBootstrapEnv {
  __babaBridge?: InjectedBridge
}

function getScope(): BabaGlobalScope {
  return (typeof window !== "undefined" ? window : globalThis) as unknown as BabaGlobalScope
}

export function isHeadless(): boolean {
  return Boolean(getScope().__BABA_HEADLESS)
}

export function getBabaId(): string | undefined {
  return getScope().__BABA_ID
}

export function getBabaView(): "ui" | "settings" {
  return getScope().__BABA_VIEW === "settings" ? "settings" : "ui"
}

export function connectSkillSettings(): SkillSettingsBridge {
  const scope = getScope()

  if (scope.__babaSkillSettings) {
    return scope.__babaSkillSettings
  }

  let fallbackSnap: LayeredSkillSettingsSnapshot | null = scope.__BABA_SKILL_SETTINGS ?? null
  const listeners = new Set<(snap: LayeredSkillSettingsSnapshot) => void>()

  return {
    getSnapshot: () => fallbackSnap,
    subscribe: (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    refresh: async () => {
      if (fallbackSnap) {
        return fallbackSnap
      }
      fallbackSnap = {
        skill: scope.__BABA_SKILL ?? "",
        effective: {},
        origins: {},
        layers: { user: {} },
        files: { user: "" },
      }

      return fallbackSnap
    },
    patch: async (layer: ConfigLayer, values: SkillSettingsValues) => {
      const prev: LayeredSkillSettingsSnapshot = fallbackSnap ?? {
        skill: scope.__BABA_SKILL ?? "",
        effective: {},
        origins: {},
        layers: { user: {} },
        files: { user: "" },
      }
      const nextLayer = { ...(prev.layers[layer] ?? {}), ...values }
      const cleanedLayer: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(nextLayer)) {
        if (v !== null && v !== undefined) {
          cleanedLayer[k] = v
        }
      }
      const layers = {
        user: layer === "user" ? cleanedLayer : { ...prev.layers.user },
        ...(layer === "home" ? { home: cleanedLayer } : prev.layers.home ? { home: { ...prev.layers.home } } : {}),
        ...(layer === "local" ? { local: cleanedLayer } : prev.layers.local ? { local: { ...prev.layers.local } } : {}),
      }
      const effective: Record<string, unknown> = {}
      const origins: Record<string, "default" | ConfigLayer> = {}
      for (const [k, v] of Object.entries(layers.user)) {
        effective[k] = v
        origins[k] = "user"
      }
      for (const [k, v] of Object.entries(layers.home ?? {})) {
        effective[k] = v
        origins[k] = "home"
      }
      for (const [k, v] of Object.entries(layers.local ?? {})) {
        effective[k] = v
        origins[k] = "local"
      }
      fallbackSnap = { ...prev, effective, origins, layers }
      for (const fn of listeners) {
        fn(fallbackSnap)
      }

      return fallbackSnap
    },
    reset: async (layer: ConfigLayer, keys?: readonly string[]) => {
      const prev: LayeredSkillSettingsSnapshot = fallbackSnap ?? {
        skill: scope.__BABA_SKILL ?? "",
        effective: {},
        origins: {},
        layers: { user: {} },
        files: { user: "" },
      }
      const curLayer: Record<string, unknown> = { ...(prev.layers[layer] ?? {}) }
      if (!keys || keys.length === 0) {
        for (const k of Object.keys(curLayer)) {
          delete curLayer[k]
        }
      } else {
        for (const k of keys) {
          delete curLayer[k]
        }
      }
      const layers = {
        user: layer === "user" ? curLayer : { ...prev.layers.user },
        ...(layer === "home" ? { home: curLayer } : prev.layers.home ? { home: { ...prev.layers.home } } : {}),
        ...(layer === "local" ? { local: curLayer } : prev.layers.local ? { local: { ...prev.layers.local } } : {}),
      }
      const effective: Record<string, unknown> = {}
      const origins: Record<string, "default" | ConfigLayer> = {}
      for (const [k, v] of Object.entries(layers.user)) {
        effective[k] = v
        origins[k] = "user"
      }
      for (const [k, v] of Object.entries(layers.home ?? {})) {
        effective[k] = v
        origins[k] = "home"
      }
      for (const [k, v] of Object.entries(layers.local ?? {})) {
        effective[k] = v
        origins[k] = "local"
      }
      fallbackSnap = { ...prev, effective, origins, layers }
      for (const fn of listeners) {
        fn(fallbackSnap)
      }

      return fallbackSnap
    },
  }
}

export function registerBaba<T extends BabaProgram>(program: T): T {
  const scope = getScope()
  scope.__baba = program

  return program
}

export function getHost(): HostCapabilityClient {
  const host = getScope().__babaHost

  if (!host) {
    throw new Error("window.__babaHost is not there: this code does not run in a baba")
  }

  return host
}

export async function mountWhenInteractive(loader: () => void | Promise<void>): Promise<boolean> {
  if (isHeadless()) {
    return false
  }
  await loader()

  return true
}

function makeHostError(shape: HostErrorShape | undefined): Error & { shape: HostErrorShape } {
  const resolved: HostErrorShape = shape ?? {
    code: ERROR_CODES.E_INTERNAL,
    message: "host capability call failed",
  }
  const err = new Error(resolved.message) as Error & { shape: HostErrorShape }
  err.shape = resolved

  return err
}

export interface ConnectBabaOptions {
  readonly url?: string
  readonly role?: "browser" | "headless"
  readonly steal?: boolean
  readonly program?: BabaProgram
}

export function connectBaba(options: ConnectBabaOptions = {}): BabaBridge {
  const scope = getScope()

  if (options.program) {
    registerBaba(options.program)
  }

  if (!options.url && scope.__babaBridge && scope.__babaHost) {
    const injected = scope.__babaBridge
    const host = scope.__babaHost

    return {
      get role(): LeaseRole {
        return injected.role
      },
      get gen(): number {
        return injected.gen
      },
      host,
      view: (route = "/") => injected.view(route),
      act: (action, payload, route = "/") => injected.act(action, payload, route),
      subscribe: (listener) => injected.subscribe(listener),
      onRoleChange: (listener) => injected.onRoleChange(listener),
      stealLease: () => injected.stealLease(),
    }
  }

  const rpcUrl = options.url ?? scope.__BABA_RPC_URL

  if (!rpcUrl) {
    throw new Error("No RPC URL was given and window.__BABA_RPC_URL is unset")
  }

  const ws = new WebSocket(rpcUrl)
  let seq = 0
  let role: LeaseRole = "follower"
  let currentGen = 0
  let readySent = false

  let resolveOpen = () => {}
  const openPromise = new Promise<void>((resolve) => {
    resolveOpen = resolve
  })

  const pendingSyscalls = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  const pendingPerson = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  const watchHandlers = new Map<string, (ev: FsWatchEvent) => void>()
  const viewListeners = new Set<(event: ViewPushEvent) => void>()
  const roleListeners = new Set<(event: RoleChangeEvent) => void>()

  function nextId(prefix: string): string {
    seq += 1

    return `${prefix}-${seq}`
  }

  function send(msg: unknown): void {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(msg))
    }
  }

  function emitRole(nextRole: LeaseRole, gen: number): void {
    role = nextRole
    currentGen = gen
    for (const listener of roleListeners) {
      listener({ role, gen: currentGen })
    }
  }

  function emitView(gen: number, view: BabaView): void {
    currentGen = gen
    for (const listener of viewListeners) {
      listener({ gen, view })
    }
  }

  async function callSyscall<T>(method: CapabilityName, params: unknown): Promise<T> {
    await openPromise

    return new Promise<T>((resolve, reject) => {
      const id = nextId("sys")
      pendingSyscalls.set(id, { resolve: (v) => resolve(v as T), reject })
      send({ type: "syscall", id, method, params })
    })
  }

  const host: HostCapabilityClient = {
    fs: {
      read: (params: FsReadParams) => callSyscall<FsReadResult>("host.fs.read", params),
      write: (params: FsWriteParams) => callSyscall<FsWriteResult>("host.fs.write", params),
      watch: async (params: FsWatchParams, onEvent?: (event: FsWatchEvent) => void) => {
        const res = await callSyscall<{ watchId: string }>("host.fs.watch", params)

        if (onEvent) {
          watchHandlers.set(res.watchId, onEvent)
        }

        return {
          watchId: res.watchId,
          close: async () => {
            watchHandlers.delete(res.watchId)
          },
        }
      },
    },
    exec: (params: ExecParams) => callSyscall<ExecResult>("host.exec", params),
    net: (params: NetParams) => callSyscall<NetResult>("host.net", params),
    blueprint: {
      read: <T>() => callSyscall<BlueprintState<T>>("host.blueprint.read", {}),
      write: ({ state, version }) => callSyscall<{ version: string }>("host.blueprint.write", { state, version }),
      watch: async (onChange) => {
        const { watchId } = await callSyscall<{ watchId: string }>("host.blueprint.watch", {})
        watchHandlers.set(watchId, (event) => onChange({ version: event.version ?? "" }))

        return {
          close: async () => {
            watchHandlers.delete(watchId)
          },
        }
      },
    },
  }

  scope.__babaHost = host

  function maybeReady(): void {
    if (readySent || ws.readyState !== 1) {
      return
    }
    if (options.program ?? scope.__baba) {
      readySent = true
      send({ type: "ready" })
    }
  }

  ws.addEventListener("open", () => {
    const clientRole = options.role ?? (isHeadless() ? "headless" : "browser")
    send({ type: "hello", role: clientRole, ...(options.steal ? { steal: true } : {}) })
    resolveOpen()
    maybeReady()
  })

  ws.addEventListener("message", async (ev) => {
    let msg: RpcDaemonToClient

    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data)) as RpcDaemonToClient
    } catch {
      return
    }

    if (msg.type === "lease_assigned") {
      emitRole(msg.role, msg.gen)
      const program = options.program ?? scope.__baba

      if (msg.role === "leader" && program) {
        if (msg.hasSnapshot) {
          await program.load(msg.snapshot)
        }
        maybeReady()
      }

      return
    }

    if (msg.type === "reload") {
      if (typeof location !== "undefined" && typeof location.reload === "function") {
        location.reload()
      }

      return
    }

    if (msg.type === "lease_demoted") {
      emitRole("follower", currentGen)

      return
    }

    if (msg.type === "lease_promoted") {
      emitRole("leader", msg.gen)
      const program = options.program ?? scope.__baba

      if (program && msg.hasSnapshot) {
        await program.load(msg.snapshot)
      }

      return
    }

    if (msg.type === "syscall_result") {
      const pending = pendingSyscalls.get(msg.id)

      if (!pending) {
        return
      }
      pendingSyscalls.delete(msg.id)
      if (msg.ok) {
        pending.resolve(msg.result)
      } else {
        pending.reject(makeHostError(msg.error))
      }

      return
    }

    if (msg.type === "person_act_result") {
      const pending = pendingPerson.get(msg.id)

      if (pending) {
        pendingPerson.delete(msg.id)
        pending.resolve({ gen: msg.gen, result: msg.result, ...(msg.view ? { view: msg.view } : {}) })
      }
      if (msg.view) {
        emitView(msg.gen, msg.view)
      }

      return
    }

    if (msg.type === "person_view_result") {
      const pending = pendingPerson.get(msg.id)

      if (pending) {
        pendingPerson.delete(msg.id)
        pending.resolve({ gen: msg.gen, view: msg.view })
      }
      // Only the asker gets the answer: announced to listeners, a view whose route differs from the asked one makes them ask again, forever.
      currentGen = msg.gen

      return
    }

    if (msg.type === "view_push") {
      emitView(msg.gen, msg.view)

      return
    }

    if (msg.type === "fs_watch_event") {
      watchHandlers.get(msg.event.watchId)?.(msg.event)

      return
    }

    if (msg.type === "vm_view" || msg.type === "vm_act" || msg.type === "vm_dump" || msg.type === "vm_load") {
      const program = options.program ?? scope.__baba

      if (!program) {
        send({
          type: "reply",
          id: msg.id,
          ok: false,
          error: { code: ERROR_CODES.E_RUNTIME_FAILED, message: "window.__baba not registered" },
        })

        return
      }

      try {
        let result: unknown

        if (msg.type === "vm_view") {
          result = await program.view(msg.route)
        } else if (msg.type === "vm_act") {
          result = await program.act(msg.action, msg.payload, msg.route ? { route: msg.route } : undefined)
        } else if (msg.type === "vm_dump") {
          result = await program.dump()
        } else {
          await program.load(msg.snapshot)
          result = { ok: true }
        }
        send({ type: "reply", id: msg.id, ok: true, result })
      } catch (err) {
        const shape = (err as { shape?: HostErrorShape } | null)?.shape ?? {
          code: ERROR_CODES.E_RUNTIME_FAILED,
          message: err instanceof Error ? err.message : String(err),
        }
        send({ type: "reply", id: msg.id, ok: false, error: shape })
      }
    }
  })

  return {
    get role(): LeaseRole {
      return role
    },
    get gen(): number {
      return currentGen
    },
    host,
    async view(route = "/"): Promise<PersonViewResponse> {
      await openPromise

      return new Promise((resolve, reject) => {
        const id = nextId("pv")
        pendingPerson.set(id, { resolve: (v) => resolve(v as PersonViewResponse), reject })
        send({ type: "person_view", id, route })
      })
    },
    async act(action: string, payload?: unknown, route = "/"): Promise<PersonActResponse> {
      await openPromise

      return new Promise((resolve, reject) => {
        const id = nextId("pa")
        pendingPerson.set(id, { resolve: (v) => resolve(v as PersonActResponse), reject })
        send({ type: "person_act", id, action, payload, route })
      })
    },
    subscribe(listener: (event: ViewPushEvent) => void): () => void {
      viewListeners.add(listener)

      return () => viewListeners.delete(listener)
    },
    onRoleChange(listener: (event: RoleChangeEvent) => void): () => void {
      roleListeners.add(listener)

      return () => roleListeners.delete(listener)
    },
    stealLease(): void {
      send({ type: "hello", role: "browser", steal: true })
    },
    close(): void {
      ws.close()
    },
  }
}

export interface FollowerBridge {
  readonly getRole: () => LeaseRole
  readonly getGen: () => number
  readonly refresh: (route?: string) => Promise<PersonViewResponse>
  readonly dispatch: (action: string, payload?: unknown, route?: string) => Promise<PersonActResponse>
  readonly onView: (listener: (event: ViewPushEvent) => void) => () => void
  readonly onRole: (listener: (event: RoleChangeEvent) => void) => () => void
  readonly stealLease: () => void
}

export function createFollowerBridge(client: BabaBridge = connectBaba()): FollowerBridge {
  return {
    getRole: () => client.role,
    getGen: () => client.gen,
    refresh: (route = "/") => client.view(route),
    dispatch: (action, payload, route = "/") => client.act(action, payload, route),
    onView: (listener) => client.subscribe(listener),
    onRole: (listener) => client.onRoleChange(listener),
    stealLease: () => client.stealLease(),
  }
}

export * from "./legacy.ts"
