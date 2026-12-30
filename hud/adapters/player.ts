// Authenticated player transport and document-scoped message channel.
import { applicationPath, homeAddress, viewFrame } from "../core/view-path.ts"
import type { Baba, LibraryRecord } from "../contracts/library.ts"
import type { Description, Frame, Patch } from "../contracts/sdk.ts"

export type Installed = Baba & { src: string }
export type BridgeMessage =
  | { op: "invoke"; name: string; version: string; value: unknown }
  | { op: "dirty"; value: boolean }
  | { op: "update"; patch: Patch; replace: boolean }
  | { op: "describe"; generation: number; value: Description }
  | { op: "open"; url: string }
  | { op: "browse" }
  | { op: "settled"; opening: number }
  | { op: "storage.get" | "storage.set" | "read" | "write"; name: string; value: unknown }

export const here = () => location.pathname + location.search
export async function request<T>(
  path: string,
  data?: unknown,
  headers: Record<string, string> = {},
  signal?: AbortSignal
): Promise<T> {
  const res = await fetch(path, {
    method: data ? "POST" : "GET",
    headers: { "X-Voss": "1", "Content-Type": "application/json", ...headers },
    body: JSON.stringify(data),
    signal,
  })
  if (!res.ok) {
    if (res.status === 401 && path === "/_/api/run") window.dispatchEvent(new Event("voss:locked"))
    throw new Error((await res.text()).trim())
  }
  return res.status === 204 ? (true as T) : res.json()
}
export function run<T = unknown>(op: string, params: Record<string, unknown> = {}, signal?: AbortSignal) {
  return request<T>("/_/api/run", { op, url: here(), ...params }, {}, signal)
}
export const records = () => run<LibraryRecord[]>("library")

function frame() {
  return viewFrame(location.pathname, new URLSearchParams(location.search))
}

export function changeFrame(patch: Patch, replace: boolean) {
  const home = applicationPath(location.pathname) === "/"
  const params = new URLSearchParams(location.search)
  if (home) {
    for (const [key, value] of Object.entries(frame())) {
      if (typeof value === "string") params.set(key, value)
    }
  }
  for (const [key, v] of Object.entries(patch)) {
    const values = Array.isArray(v) ? v : [v]
    if (v !== null && (!values.length || values.some((x) => typeof x !== "string"))) throw Error("Invalid frame field")
    params.delete(key)
    if (v !== null) for (const value of values) params.append(key, value)
  }
  const path = home ? homeAddress(params) : location.pathname + (params.size ? "?" + params : "")
  const url = new URL(path, location.origin)
  if (url.href.length > 8192) throw Error("Framing is too long")
  const canonical = (f: Frame) => JSON.stringify(Object.entries(f).sort(([a], [b]) => a.localeCompare(b)))
  if (canonical(frame()) === canonical(viewFrame(url.pathname, url.searchParams))) return false
  history[replace ? "replaceState" : "pushState"](history.state, "", url)
  return true
}

export function connect(
  doc: HTMLIFrameElement,
  pathname: string,
  handle: (m: BridgeMessage) => Promise<unknown>,
  onChange: () => void,
  onSettled: () => void
) {
  let port: MessagePort | undefined
  let generation = 0
  let opening = 0
  let published = ""
  const active = () => doc.isConnected && applicationPath(location.pathname) === pathname
  function sync() {
    if (!active()) {
      published = ""
      return
    }
    if (!port || published === here()) return
    const opened = !published
    const resumed = opened && generation > 0
    published = here()
    port.postMessage({
      frame: frame(),
      url: location.href,
      generation: ++generation,
      opening: opened ? ++opening : undefined,
      resumed,
    })
  }
  function accept(e: MessageEvent) {
    if (port || e.source !== doc.contentWindow || e.data !== "voss:connect" || !e.ports[0]) return
    const channel = (port = e.ports[0])
    channel.onmessage = async ({ data }: MessageEvent<BridgeMessage & { id: number }>) => {
      if (data.op === "settled") {
        if (active() && data.opening === opening) onSettled()
        return
      }
      try {
        if (data.op === "describe" && (!active() || data.generation !== generation)) {
          channel.postMessage({ id: data.id, value: false })
          return
        }
        // A save can finish after its baba left the screen.
        if (!active() && data.op !== "dirty") throw Error("Inactive baba")
        if (data.op === "update") {
          if (changeFrame(data.patch, data.replace)) {
            sync()
            onChange()
          }
          channel.postMessage({ id: data.id })
        } else channel.postMessage({ id: data.id, value: await handle(data) })
      } catch (error) {
        channel.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
      }
    }
    sync()
  }
  window.addEventListener("message", accept)
  return {
    sync,
    connected: () => !!port,
    invalidateLibrary() {
      if (active()) port?.postMessage({ libraryChanged: true })
    },
    filesChanged() {
      port?.postMessage({ filesChanged: true })
    },
    close() {
      window.removeEventListener("message", accept)
      port?.close()
    },
  }
}
