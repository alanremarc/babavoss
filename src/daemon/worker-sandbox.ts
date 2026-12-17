// Isolated Bun Worker sandbox executing Phase 1 surface.ts with zero Bun/Node globals

import type { RpcDaemonToClient, SurfaceGlobal } from "../contracts/index.ts"

interface WorkerStartPayload {
  readonly rpcUrl: string
  readonly launchToken: string
  readonly skill: string
  readonly session: string
  readonly entryBundleCode: string
}

const BLOCKED_GLOBALS = new Set([
  "Bun",
  "process",
  "require",
  "module",
  "exports",
  "Buffer",
  "Deno",
  "fetch",
  "WebSocket",
  "Worker",
  "SharedWorker",
  "XMLHttpRequest",
  "EventSource",
  "importScripts",
  "postMessage",
  "onmessage",
  "close",
])

const BIND_GLOBALS = new Set([
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "queueMicrotask",
  "atob",
  "btoa",
  "structuredClone",
])

function prepareModuleForSandbox(code: string): string {
  // Make packed ESM bundles (including code-split Bun.build chunks) executable inside sandboxed AsyncFunction
  return code
    .replace(/\bimport\.meta\.url\b/g, "\"http://surface.local/surface.js\"")
    .replace(/\bimport\.meta\b/g, "({ url: \"http://surface.local/surface.js\" })")
    .replace(/^\s*export\s+\{[^}]*\}\s*;?\s*$/gm, "")
    .replace(/^\s*export\s+default\s+/gm, "")
    .replace(/^\s*export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, "")
}

function scrubWorkerGlobals(): void {
  for (const key of ["process", "Buffer", "require"]) {
    try {
      Object.defineProperty(globalThis, key, {
        value: undefined,
        configurable: true,
        writable: false,
      })
    } catch {
      // Ignore non-configurable globals; Proxy + parameter shadowing still hides them
    }
  }
}

const NativeWebSocket = globalThis.WebSocket
const nativePostMessage = globalThis.postMessage.bind(globalThis)

async function bootSandbox(payload: WorkerStartPayload): Promise<void> {
  let seq = 0
  let readySent = false
  const pendingSyscalls = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  const watchHandlers = new Map<string, (ev: unknown) => void>()

  let resolveOpen: () => void = () => {}
  const openPromise = new Promise<void>((resolve) => {
    resolveOpen = resolve
  })

  const box: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  box.__SURFACE_HEADLESS = true
  box.__SURFACE_RPC_URL = payload.rpcUrl
  box.__SURFACE_LAUNCH_TOKEN = payload.launchToken
  box.__SURFACE_SKILL = payload.skill
  box.__SURFACE_SESSION = payload.session

  const ws = new NativeWebSocket(payload.rpcUrl)

  function send(msg: unknown): void {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(msg))
    }
  }

  function nextId(prefix: string): string {
    seq += 1

    return `${prefix}-${seq}`
  }

  function makeHostError(shape: { code?: string; message?: string } | undefined): Error {
    const err = new Error(shape?.message ?? "host capability error") as Error & { shape?: unknown }
    err.shape = shape ?? { code: "E_INTERNAL", message: err.message }

    return err
  }

  async function syscall(method: string, params: unknown): Promise<unknown> {
    await openPromise

    return new Promise((resolve, reject) => {
      const id = nextId("sys")
      pendingSyscalls.set(id, { resolve, reject })
      send({ type: "syscall", id, method, params })
    })
  }

  box.__surfaceHost = {
    fs: {
      read: (params: unknown) => syscall("host.fs.read", params),
      write: (params: unknown) => syscall("host.fs.write", params),
      watch: async (params: unknown, onEvent?: (ev: unknown) => void) => {
        const res = (await syscall("host.fs.watch", params)) as { watchId?: string }
        const watchId = res?.watchId ?? ""

        if (watchId && onEvent) {
          watchHandlers.set(watchId, onEvent)
        }

        return {
          watchId,
          close: async () => {
            watchHandlers.delete(watchId)
          },
        }
      },
    },
    exec: (params: unknown) => syscall("host.exec", params),
    net: (params: unknown) => syscall("host.net", params),
  }

  function maybeSendReady(): void {
    if (readySent || ws.readyState !== 1 || !box.__surface) {
      return
    }
    readySent = true
    send({ type: "ready" })
  }

  async function waitForSurface(): Promise<SurfaceGlobal> {
    for (let i = 0; i < 400; i += 1) {
      if (box.__surface) {
        return box.__surface as SurfaceGlobal
      }
      await new Promise((r) => setTimeout(r, 10))
    }

    throw new Error("window.__surface was not registered by skill bundle")
  }

  ws.addEventListener("open", () => {
    send({ type: "hello", role: "headless" })
    resolveOpen()
    maybeSendReady()
  })

  ws.addEventListener("message", async (ev) => {
    let msg: RpcDaemonToClient

    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data)) as RpcDaemonToClient
    } catch {
      return
    }

    if (msg.type === "lease_assigned") {
      if (msg.role === "leader" && msg.hasSnapshot) {
        try {
          const surface = await waitForSurface()
          await surface.load(msg.snapshot)
        } catch {
          // Handled via vm_load if needed
        }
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

    if (msg.type === "fs_watch_event") {
      const handler = watchHandlers.get(msg.event.watchId)
      handler?.(msg.event)

      return
    }

    if (msg.type === "vm_view" || msg.type === "vm_act" || msg.type === "vm_dump" || msg.type === "vm_load") {
      try {
        const surface = await waitForSurface()
        let result: unknown

        if (msg.type === "vm_view") {
          result = await surface.view(msg.route)
        } else if (msg.type === "vm_act") {
          result = await surface.act(msg.handle, msg.payload)
        } else if (msg.type === "vm_dump") {
          result = await surface.dump()
        } else {
          await surface.load(msg.snapshot)
          result = { ok: true }
        }
        send({ type: "reply", id: msg.id, ok: true, result })
      } catch (err) {
        const maybeShape = (err as { shape?: { code: string; message: string } } | null)?.shape
        const shape = maybeShape ?? {
          code: "E_RUNTIME_FAILED",
          message: err instanceof Error ? err.message : String(err),
        }
        send({ type: "reply", id: msg.id, ok: false, error: shape })
      }
    }
  })

  scrubWorkerGlobals()

  const sandboxGlobal: Record<string, unknown> = new Proxy(box, {
    get(target, prop): unknown {
      if (prop === "window" || prop === "self" || prop === "globalThis") {
        return sandboxGlobal
      }
      if (typeof prop === "string" && BLOCKED_GLOBALS.has(prop)) {
        return undefined
      }
      if (prop in target) {
        return target[prop as string]
      }
      const value = Reflect.get(globalThis, prop)

      if (typeof prop === "string" && BIND_GLOBALS.has(prop) && typeof value === "function") {
        return (value as (...args: unknown[]) => unknown).bind(globalThis)
      }

      return value
    },
    set(target, prop, value): boolean {
      target[prop as string] = value
      if (prop === "__surface") {
        maybeSendReady()
      }

      return true
    },
  })

  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
    ...args: string[]
  ) => (...values: unknown[]) => Promise<unknown>

  const executable = prepareModuleForSandbox(payload.entryBundleCode)
  const runner = new AsyncFunction(
    "window",
    "self",
    "globalThis",
    "Bun",
    "process",
    "require",
    "module",
    "exports",
    "Buffer",
    "Deno",
    "fetch",
    "WebSocket",
    "Worker",
    executable,
  )

  try {
    await runner(
      sandboxGlobal,
      sandboxGlobal,
      sandboxGlobal,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    )
    maybeSendReady()
    nativePostMessage({ ok: true })
  } catch (err) {
    nativePostMessage({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}

self.addEventListener("message", (event: MessageEvent<WorkerStartPayload>) => {
  void bootSandbox(event.data)
})
