// Authenticated player transport and the message channel to the SDK of the page.
import { message } from "../core/failures.ts"
import { applicationPath, homeAddress, viewFrame } from "../core/view-path.ts"
import type { LibraryRecord } from "../contracts/library.ts"
import type { Description, Frame, Patch } from "../contracts/sdk.ts"

export type BridgeMessage =
  | { op: "state"; name: string }
  | { op: "invoke"; name: string; version: string; value: unknown }
  | { op: "dirty"; value: boolean }
  | { op: "update"; patch: Patch; replace: boolean }
  | { op: "describe"; generation: number; value: Description }
  | { op: "open"; url: string }
  | { op: "browse" }
  | { op: "settled" }
  | { op: "storage.get" | "storage.set" | "read" | "write"; name: string; value: unknown }

const isHome = applicationPath(location.pathname) === "/"
// The page of a baba may ask for a part of what Home may.
const endpoint = isHome ? "/_/api/run" : "/_/page/run"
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
    if (res.status === 401 && path === endpoint) window.dispatchEvent(new Event("voss:locked"))
    throw new Error((await res.text()).trim())
  }
  return res.status === 204 ? (true as T) : res.json()
}
export function run<T = unknown>(op: string, params: Record<string, unknown> = {}, signal?: AbortSignal) {
  return request<T>(endpoint, { op, url: here(), ...params }, {}, signal)
}
/** Whether this browser is let in, without asking the person. */
export const letIn = () =>
  fetch("/_/access", { method: "HEAD", headers: { "X-Voss": "1" } }).then(
    (res) => res.status === 204,
    () => false
  )
export const records = () => run<LibraryRecord[]>("library")

function frame() {
  return viewFrame(location.pathname, new URLSearchParams(location.search))
}

export function changeFrame(patch: Patch, replace: boolean) {
  const params = new URLSearchParams(location.search)
  if (isHome) {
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
  const path = isHome ? homeAddress(params) : location.pathname + (params.size ? "?" + params : "")
  const url = new URL(path, location.origin)
  if (url.href.length > 8192) throw Error("Framing is too long")
  const canonical = (f: Frame) => JSON.stringify(Object.entries(f).sort(([a], [b]) => a.localeCompare(b)))
  if (canonical(frame()) === canonical(viewFrame(url.pathname, url.searchParams))) return false
  history[replace ? "replaceState" : "pushState"](history.state, "", url)
  return true
}

/** Answers the SDK of the page. */
export function connect(port: MessagePort, handle: (m: BridgeMessage) => Promise<unknown>, onSettled: () => void) {
  let generation = 0
  let published = ""
  /** Tells the address when it changed. `resumed` also tells a page that the browser brought back whole. */
  function sync(resumed = false) {
    if (published === here() && !resumed) return
    const opened = !published || resumed
    published = here()
    generation++
    port.postMessage({
      frame: frame(),
      url: location.href,
      generation,
      opening: opened ? generation : undefined,
      resumed,
    })
  }
  port.onmessage = async ({ data }: MessageEvent<BridgeMessage & { id: number }>) => {
    if (data.op === "settled") return onSettled()
    try {
      const late = data.op === "describe" && data.generation !== generation
      port.postMessage({ id: data.id, value: late ? false : await handle(data) })
    } catch (error) {
      port.postMessage({ id: data.id, error: message(error) })
    }
  }
  sync()
  return {
    sync,
    libraryChanged: () => port.postMessage({ libraryChanged: true }),
    filesChanged: () => port.postMessage({ filesChanged: true }),
    close: () => port.close(),
  }
}
