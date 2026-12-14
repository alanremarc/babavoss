// The browser side of the door: the surface's paths are the URLs, GET reads, POST calls, and the event stream tells of
// changes, agent/person calls, health notices, and sleep.
import type { Args, Noticed, View } from "../core/surface/index.ts"
import { doorMount } from "../kit/mount.ts"

/** A path of the door as the page asks for it: below the page's own mount, where it has one. */
const at = (path: string) => `${doorMount()}${path}`

export type Answer<V = View> = { outcome: "written"; view: V } | { outcome: "refused"; reason: string }
export type Change = { version: number; jobs: string[]; surface?: string }
export type CallEvent = { path: string; handle: string; args: Args; actor: string; refused?: string }
export type Health = { text: string }

/** The view at `path`; throws with the door's reason when there is none. */
export async function read<V = View>(path: string): Promise<V> {
  const response = await fetch(at(path), { headers: { accept: "application/json" } })
  const result = (await response.json()) as V & { error?: string }

  if (!response.ok) throw new Error(result.error ?? `could not read ${path}`)

  return result
}

/** A call at `path`: written with the view after it, or refused with the reason. */
export async function call<V = View>(path: string, handle: string, args: Args): Promise<Answer<V>> {
  const response = await fetch(at(path), {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ handle, args }),
    signal: AbortSignal.timeout(30_000),
  })

  if (response.status !== 200 && response.status !== 409) throw new Error(((await response.json()) as { error?: string }).error ?? `could not call ${path}`)

  const body = (await response.json()) as Answer<V> & { reason?: string }

  return body.outcome === "written" ? { outcome: "written", view: body.view } : { outcome: "refused", reason: body.reason ?? "refused" }
}

export type StreamListeners<S = Record<string, unknown>> = {
  onCall?: (event: CallEvent) => void
  onHealth?: (health: Health) => void
  onNotice?: (notice: Noticed) => void
  onSupervisor?: (status: S) => void
}

/**
 * Told on every change of the surface, agent/person calls, health lines, and whether the stream is up or asleep.
 * The open EventSource itself keeps the session runtime awake while connected. The browser reconnects by itself;
 * returns stop, which also ends asking whether a gone runtime is back.
 */
export function changes<S = Record<string, unknown>>(
  onChange: (change: Change) => void,
  onConnected?: (up: boolean, asleep?: boolean) => void,
  listen?: StreamListeners<S>
): () => void {
  const source = new EventSource(at("/"))

  let asleep = false
  let stopped = false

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
  source.addEventListener("supervisor", (event) => listen?.onSupervisor?.(JSON.parse((event as MessageEvent<string>).data) as S))
  // The page's own code changed: only a fresh page has it.
  source.addEventListener("page", () => location.reload())
  source.onerror = () => {
    onConnected?.(false, asleep)
    // The browser retries a stream that dropped, and gives up on one that is refused: the runtime at this address is a new
    // instance, with a token this page does not hold. A fresh page is given it.
    if (source.readyState === EventSource.CLOSED) renew(() => onConnected?.(false, true), () => stopped)
  }

  return () => {
    stopped = true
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
 * and asks again, so a runtime that is gone never turns the tab into the browser's own error page. Where the front door
 * answers that the session is asleep, as it does for a runtime that went without saying so, the page is told `asleep`
 * as the stream's own `asleep` event tells it, and still asks again, so it comes back once the agent wakes the session.
 * Asks no more once the page stopped listening.
 */
function renew(asleep: () => void, stopped: () => boolean) {
  if (stopped()) return

  const last = Number(sessionStorage.getItem(RENEWED) ?? 0)
  const wait = last + RENEW_MS - Date.now()

  if (wait > 0) return void setTimeout(() => renew(asleep, stopped), wait)
  fetch(location.href, { cache: "no-store", headers: { accept: "text/html" } }).then(
    async (response) => {
      if (stopped()) return
      if (!response.ok) {
        if (response.status === 503 && (await sleeping(response))) asleep()

        return void setTimeout(() => renew(asleep, stopped), RETRY_MS)
      }
      sessionStorage.setItem(RENEWED, String(Date.now()))
      location.reload()
    },
    () => void setTimeout(() => renew(asleep, stopped), RETRY_MS)
  )
}

/** Whether a refusal is the front door's word that the session is asleep: `{ asleep: true }`. */
async function sleeping(response: Response): Promise<boolean> {
  try {
    return ((await response.json()) as { asleep?: unknown }).asleep === true
  } catch {
    return false
  }
}
