// Each isolated document receives one browser SDK and one private reply channel.
import { isHomeKey } from "../core/keys.ts"
import type { BrowserSDK, Frame } from "../contracts/sdk.ts"

const { port1: port, port2 } = new MessageChannel()
const pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>()
const listeners = new Set<() => void>()
const snapshots = new WeakMap<Frame, number>()
let sequence = 0,
  generation = 0,
  current: Frame = {}
const { promise: ready, resolve } = Promise.withResolvers<void>()

async function call<T>(op: string, params: Record<string, unknown> = {}): Promise<T> {
  await ready
  return new Promise<T>((ok, fail) => {
    const id = ++sequence
    pending.set(id, { ok: (v) => ok(v as T), fail })
    port.postMessage({ id, op, ...params })
  })
}
port.onmessage = ({
  data,
}: MessageEvent<{
  frame?: Frame
  resumed?: boolean
  libraryChanged?: boolean
  generation: number
  id: number
  value: unknown
  error?: string
}>) => {
  if (data.libraryChanged) {
    window.dispatchEvent(new Event("voss:library"))
    return
  }
  if (data.frame) {
    current = data.frame
    generation = data.generation
    resolve()
    for (const listener of listeners) listener()
    if (data.resumed) window.dispatchEvent(new Event("voss:resume"))
    return
  }
  const request = pending.get(data.id)
  if (!request) return
  pending.delete(data.id)
  if (data.error) request.fail(new Error(data.error))
  else request.ok(data.value)
}
const sdk: BrowserSDK = {
  ready,
  frame: {
    current() {
      const copy = structuredClone(current)
      snapshots.set(copy, generation)
      return copy
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update: (patch, options) => call("update", { patch, replace: !!options?.replace }),
  },
  hud: {
    dirty: (value) => call("dirty", { value }),
    describe: (value, snapshot) =>
      call("describe", { value, generation: snapshot ? snapshots.get(snapshot) : generation }),
  },
  open: (url) => call("open", { url }),
  invoke: (name, value, version) => call("invoke", { name, value, version }),
  host: {
    read: (name, value) => call("read", { name, value }),
    write: (name, value) => call("write", { name, value }),
  },
  storage: { get: (name) => call("storage.get", { name }), set: (name, value) => call("storage.set", { name, value }) },
}
window.voss = sdk
window.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || !isHomeKey(event)) return
  event.preventDefault()
  if (!event.repeat) void call("browse")
})
parent.postMessage("voss:connect", "*", [port2])
