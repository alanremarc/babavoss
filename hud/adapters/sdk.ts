// Each isolated document receives one browser SDK and one private reply channel.
import { failure } from "../core/failures.ts"
import { isHomeKey } from "../core/keys.ts"
import { isPage } from "../core/view-path.ts"
import type { BrowserSDK, Frame } from "../contracts/sdk.ts"

const { port1: port, port2 } = new MessageChannel()
const pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>()
const listeners = new Set<() => void>()
const snapshots = new WeakMap<Frame, number>()
let sequence = 0,
  generation = 0,
  opening = 0,
  current: Frame = {},
  place = ""
const { promise: ready, resolve } = Promise.withResolvers<void>()

const parsed = new Promise<void>((done) => {
  if (document.readyState === "complete") done()
  else window.addEventListener("DOMContentLoaded", () => done(), { once: true })
})
// Idle time comes after the rendering that a new frame or an answered read has queued.
// A page that is held back until then gets no frames, so it counts the time of one.
const calm = () =>
  new Promise<unknown>((done) => {
    if (isPage(location.pathname)) setTimeout(done, 16)
    else requestAnimationFrame(() => requestIdleCallback(done, { timeout: 100 }))
  })

/** Report an opened view once its reads have answered and what they brought is on screen. */
async function settle(turn: number, first: boolean) {
  await parsed
  // Everything on a first view is new, and drawing it can take a frame longer.
  const enough = first ? 3 : 2
  for (let quiet = 0; quiet < enough;) {
    await calm()
    // The baba may refine its own frame meanwhile. Only a later opening replaces this one.
    if (turn !== opening) return
    quiet = pending.size || document.fonts.status === "loading" ? 0 : quiet + 1
  }
  port.postMessage({ op: "settled", opening: turn })
}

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
  url?: string
  opening?: number
  resumed?: boolean
  libraryChanged?: boolean
  filesChanged?: boolean
  generation: number
  id: number
  value: unknown
  error?: string
}>) => {
  if (data.libraryChanged) {
    window.dispatchEvent(new Event("voss:library"))
    return
  }
  if (data.filesChanged) {
    window.dispatchEvent(new Event("voss:changed"))
    return
  }
  if (data.frame) {
    current = data.frame
    place = data.url ?? place
    generation = data.generation
    resolve()
    for (const listener of listeners) listener()
    if (data.resumed) window.dispatchEvent(new Event("voss:resume"))
    if (data.opening) void settle((opening = data.opening), !data.resumed)
    return
  }
  const request = pending.get(data.id)
  if (!request) return
  pending.delete(data.id)
  if (data.error) request.fail(failure(data.error))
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
    url(patch = {}) {
      const url = new URL(place)
      for (const [key, value] of Object.entries(patch)) {
        url.searchParams.delete(key)
        for (const one of [value ?? []].flat()) url.searchParams.append(key, one)
      }
      return url.href
    },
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
