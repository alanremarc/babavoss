// Optional browser helper for skills: connects a page to its baba as a screen, with no dependencies

import { ERROR_CODES } from "../contracts/index.ts"
import type {
  ActResult,
  ConfigLayer,
  HostCapabilityClient,
  LayeredSkillSettingsSnapshot,
  RpcDaemonToClient,
  SkillSettingsBridge,
  SkillSettingsValues,
  HostErrorShape,
  BabaBootstrapEnv,
  BabaProgram,
  BabaView,
} from "../contracts/index.ts"

export interface ViewPushEvent {
  readonly gen: number
  readonly view: BabaView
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

/** A page's connection to its baba. The baba's program runs in the host: the page asks for views, sends actions, and hears when the view changes. */
export interface BabaBridge {
  readonly gen: number
  view(route?: string): Promise<PersonViewResponse>
  act(action: string, payload?: unknown, route?: string): Promise<PersonActResponse>
  subscribe(listener: (event: ViewPushEvent) => void): () => void
  close?(): void
}

interface BabaGlobalScope extends BabaBootstrapEnv {
  __babaBridge?: BabaBridge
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
    message: "the baba did not answer",
  }
  const err = new Error(resolved.message) as Error & { shape: HostErrorShape }
  err.shape = resolved

  return err
}

export interface ConnectBabaOptions {
  /** Where the baba is reached. A page the host served knows its own. */
  readonly url?: string
}

/** Connects a page to its baba. A page the host served already has a connection, and gets that one. */
export function connectBaba(options: ConnectBabaOptions = {}): BabaBridge {
  const scope = getScope()

  if (!options.url && scope.__babaBridge) {
    const injected = scope.__babaBridge

    return {
      get gen(): number {
        return injected.gen
      },
      view: (route = "/") => injected.view(route),
      act: (action, payload, route = "/") => injected.act(action, payload, route),
      subscribe: (listener) => injected.subscribe(listener),
    }
  }

  const rpcUrl = options.url ?? scope.__BABA_RPC_URL

  if (!rpcUrl) {
    throw new Error("No RPC URL was given and window.__BABA_RPC_URL is unset")
  }

  const ws = new WebSocket(rpcUrl)
  let seq = 0
  let currentGen = 0

  let resolveOpen = () => {}
  const openPromise = new Promise<void>((resolve) => {
    resolveOpen = resolve
  })

  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  const viewListeners = new Set<(event: ViewPushEvent) => void>()

  function ask<T>(prefix: string, frame: Record<string, unknown>): Promise<T> {
    return openPromise.then(
      () =>
        new Promise<T>((resolve, reject) => {
          seq += 1
          const id = `${prefix}-${seq}`
          pending.set(id, { resolve: (v) => resolve(v as T), reject })
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ ...frame, id }))
          } else {
            pending.delete(id)
            reject(makeHostError({ code: ERROR_CODES.E_RUNTIME_FAILED, message: "The connection to the baba ended" }))
          }
        }),
    )
  }

  function answer(id: string, value: unknown): void {
    pending.get(id)?.resolve(value)
    pending.delete(id)
  }

  function emitView(gen: number, view: BabaView): void {
    currentGen = gen
    for (const listener of viewListeners) {
      listener({ gen, view })
    }
  }

  ws.addEventListener("open", () => {
    ws.send(JSON.stringify({ type: "hello", role: "browser" }))
    resolveOpen()
  })

  ws.addEventListener("close", () => {
    resolveOpen()
    for (const waiting of pending.values()) {
      waiting.reject(makeHostError({ code: ERROR_CODES.E_RUNTIME_FAILED, message: "The connection to the baba ended" }))
    }
    pending.clear()
  })

  ws.addEventListener("message", (ev) => {
    let msg: RpcDaemonToClient

    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data)) as RpcDaemonToClient
    } catch {
      return
    }

    if (msg.type === "screen") {
      currentGen = msg.gen
    } else if (msg.type === "error") {
      if (msg.id) {
        pending.get(msg.id)?.reject(makeHostError(msg.error))
        pending.delete(msg.id)
      }
    } else if (msg.type === "reload") {
      if (typeof location !== "undefined" && typeof location.reload === "function") {
        location.reload()
      }
    } else if (msg.type === "person_act_result") {
      answer(msg.id, { gen: msg.gen, result: msg.result, ...(msg.view ? { view: msg.view } : {}) })
      if (msg.view) {
        emitView(msg.gen, msg.view)
      }
    } else if (msg.type === "person_view_result") {
      // Only the asker gets the answer: announced to listeners, a view whose route differs from the asked one makes them ask again, forever.
      currentGen = msg.gen
      answer(msg.id, { gen: msg.gen, view: msg.view })
    } else if (msg.type === "view_push") {
      emitView(msg.gen, msg.view)
    }
  })

  return {
    get gen(): number {
      return currentGen
    },
    view: (route = "/") => ask<PersonViewResponse>("pv", { type: "person_view", route }),
    act: (action, payload, route = "/") => ask<PersonActResponse>("pa", { type: "person_act", action, payload, route }),
    subscribe(listener: (event: ViewPushEvent) => void): () => void {
      viewListeners.add(listener)

      return () => viewListeners.delete(listener)
    },
    close(): void {
      ws.close()
    },
  }
}

export * from "./legacy.ts"
