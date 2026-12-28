// Authenticated player transport and document-scoped message channel.
import type { Baba, LibraryRecord } from "../contracts/library.ts"
import type { Description, Frame, Patch } from "../contracts/sdk.ts"

export type Installed = Baba & { src: string }
export type BridgeMessage =
  | { op: "dirty"; value: boolean }
  | { op: "update"; patch: Patch; replace: boolean }
  | { op: "describe"; generation: number; value: Description }
  | { op: "open"; url: string }
  | { op: "browse" }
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
    if (res.status === 401 && path === "/api/run") window.dispatchEvent(new Event("voss:locked"))
    throw new Error((await res.text()).trim())
  }
  return res.status === 204 ? (true as T) : res.json()
}
export function run<T = unknown>(op: string, params: Record<string, unknown> = {}) {
  return request<T>("/api/run", { op, url: here(), ...params })
}
export const records = () => run<LibraryRecord[]>("library")

export function frame(q = new URLSearchParams(location.search)): Frame {
  return Object.fromEntries([...new Set(q.keys())].map((k) => [k, q.getAll(k).length === 1 ? q.get(k)! : q.getAll(k)]))
}
export function changeFrame(patch: Patch, replace: boolean) {
  const url = new URL(location.href)
  for (const [key, v] of Object.entries(patch)) {
    const values = Array.isArray(v) ? v : [v]
    if (v !== null && (!values.length || values.some((x) => typeof x !== "string"))) throw Error("Invalid frame field")
    url.searchParams.delete(key)
    if (v !== null) for (const value of values) url.searchParams.append(key, value)
  }
  if (url.href.length > 8192) throw Error("Framing is too long")
  const canonical = (f: Frame) => JSON.stringify(Object.entries(f).sort(([a], [b]) => a.localeCompare(b)))
  if (canonical(frame()) === canonical(frame(url.searchParams))) return false
  history[replace ? "replaceState" : "pushState"](history.state, "", url)
  return true
}

export function connect(
  doc: HTMLIFrameElement,
  handle: (m: BridgeMessage) => Promise<unknown>,
  onChange: (generation: number) => void
) {
  let port: MessagePort | undefined
  let generation = 0
  function publish() {
    port?.postMessage({ frame: frame(), generation: ++generation })
    onChange(generation)
  }
  function accept(e: MessageEvent) {
    if (port || e.source !== doc.contentWindow || e.data !== "voss:connect" || !e.ports[0]) return
    const channel = (port = e.ports[0])
    channel.onmessage = async ({ data }: MessageEvent<BridgeMessage & { id: number }>) => {
      try {
        if (data.op === "update") {
          if (changeFrame(data.patch, data.replace)) publish()
          channel.postMessage({ id: data.id })
        } else if (data.op === "describe" && data.generation !== generation)
          channel.postMessage({ id: data.id, value: false })
        else channel.postMessage({ id: data.id, value: await handle(data) })
      } catch (error) {
        channel.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
      }
    }
    publish()
  }
  window.addEventListener("message", accept)
  window.addEventListener("popstate", publish)
  return () => {
    window.removeEventListener("message", accept)
    window.removeEventListener("popstate", publish)
    port?.close()
  }
}
