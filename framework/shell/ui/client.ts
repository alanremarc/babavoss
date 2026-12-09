// The browser side of the door: the surface's paths are the URLs, GET reads, POST calls, and the event stream tells of
// changes, agent/person calls, health notices, and sleep.
import type { Args, Noticed, SupervisedStatus, View } from "../../core/index.ts"

export type Answer<V = View> = { outcome: "written"; view: V } | { outcome: "refused"; reason: string }
export type Change = { version: number; jobs: string[] }
export type CallEvent = { path: string; handle: string; args: Args; actor: string; refused?: string }
export type Health = { text: string }
export type SupervisorSnapshot = Record<string, SupervisedStatus>

/** The view at `path`; throws with the door's reason when there is none. */
export async function read<V = View>(path: string): Promise<V> {
  const response = await fetch(path, { headers: { accept: "application/json" } })
  const result = (await response.json()) as V & { error?: string }

  if (!response.ok) throw new Error(result.error ?? `could not read ${path}`)

  return result
}

/** A call at `path`: written with the view after it, or refused with the reason. */
export async function call<V = View>(path: string, handle: string, args: Args): Promise<Answer<V>> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ handle, args }),
    signal: AbortSignal.timeout(30_000),
  })

  if (response.status !== 200 && response.status !== 409) throw new Error(((await response.json()) as { error?: string }).error ?? `could not call ${path}`)

  const body = (await response.json()) as Answer<V> & { reason?: string }

  return body.outcome === "written" ? { outcome: "written", view: body.view } : { outcome: "refused", reason: body.reason ?? "refused" }
}

export type StreamListeners = {
  onCall?: (event: CallEvent) => void
  onHealth?: (health: Health) => void
  onNotice?: (notice: Noticed) => void
  onSupervisor?: (status: SupervisorSnapshot) => void
}

const VISIBLE_PING_MS = 30_000

/**
 * Told on every change of the surface, agent/person calls, health lines, and whether the stream is up or asleep.
 * The browser reconnects by itself; returns stop.
 */
export function changes(
  onChange: (change: Change) => void,
  onConnected?: (up: boolean, asleep?: boolean) => void,
  listen?: StreamListeners
): () => void {
  const source = new EventSource("/")

  let asleep = false

  const keepAwake = () => {
    if (source.readyState !== EventSource.OPEN || document.visibilityState !== "visible") return
    void fetch("/_/visible", { method: "POST" }).catch(() => {})
  }
  const ping = setInterval(keepAwake, VISIBLE_PING_MS)

  source.addEventListener("open", keepAwake)
  document.addEventListener("visibilitychange", keepAwake)
  source.addEventListener("change", (event) => {
    asleep = false
    onChange(JSON.parse((event as MessageEvent<string>).data) as Change)
    onConnected?.(true)
  })
  source.addEventListener("asleep", () => {
    asleep = true
    onConnected?.(false, true)
  })
  source.addEventListener("call", (event) => listen?.onCall?.(JSON.parse((event as MessageEvent<string>).data) as CallEvent))
  source.addEventListener("health", (event) => listen?.onHealth?.(JSON.parse((event as MessageEvent<string>).data) as Health))
  source.addEventListener("notice", (event) => listen?.onNotice?.(JSON.parse((event as MessageEvent<string>).data) as Noticed))
  source.addEventListener("supervisor", (event) => listen?.onSupervisor?.(JSON.parse((event as MessageEvent<string>).data) as SupervisorSnapshot))
  // The page's own code changed: only a fresh page has it.
  source.addEventListener("page", () => location.reload())
  source.onerror = () => {
    onConnected?.(false, asleep)
    // The browser retries a stream that dropped, and gives up on one that is refused: the runtime at this address is a new
    // instance, with a token this page does not hold. A fresh page is given it.
    if (source.readyState === EventSource.CLOSED) renew()
  }

  return () => {
    clearInterval(ping)
    document.removeEventListener("visibilitychange", keepAwake)
    source.close()
  }
}

const RENEWED = "babavoss-renewed"
const RENEW_MS = 10_000
/** How often a page whose runtime is gone asks whether it is back. */
const RETRY_MS = 2000

/**
 * Loads the page again, at most once in RENEW_MS, so a runtime that keeps refusing does not spin the tab; and only once
 * the page is there to load: while nothing answers at its address the page stays as it is, saying it is reconnecting,
 * and asks again, so a runtime that is gone never turns the tab into the browser's own error page.
 */
function renew() {
  const last = Number(sessionStorage.getItem(RENEWED) ?? 0)
  const wait = last + RENEW_MS - Date.now()

  if (wait > 0) return void setTimeout(renew, wait)
  fetch(location.href, { cache: "no-store", headers: { accept: "text/html" } }).then(
    (response) => {
      if (!response.ok) return void setTimeout(renew, RETRY_MS)
      sessionStorage.setItem(RENEWED, String(Date.now()))
      location.reload()
    },
    () => void setTimeout(renew, RETRY_MS)
  )
}
