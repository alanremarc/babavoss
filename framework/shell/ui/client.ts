// The browser side of the door: the surface's paths are the URLs, GET reads, POST calls, the event stream tells of change
// and per-tab ownership. When a browser mutation hits an agent-owned tab (409 with owner: "agent"), the registered
// take-control prompt asks the person to confirm and retries with TAKE_HEADER to reclaim atomically.
import type { Args, OwnerSnapshot, PastSummary, View } from "../../core/index.ts"

export type Answer<V = View> = { outcome: "written"; view: V } | { outcome: "refused"; reason: string }
export type Change = { version: number; jobs: string[] }
export type CallEvent = { path: string; handle: string; args: Args; actor: string; refused?: string }
export type Health = { text: string }
export type TakePrompt = { slot: string; edits: number; since: number }

export const TAKE_HEADER = "babavoss-take"

type TakeHandler = (prompt: TakePrompt) => Promise<boolean>

let takeHandler: TakeHandler | undefined

/** Registers the shell's inline Take-Control confirm handler for browser writes against agent-owned tabs. Returns unregister. */
export function onTakePrompt(handler: TakeHandler | undefined): () => void {
  takeHandler = handler

  return () => {
    if (takeHandler === handler) takeHandler = undefined
  }
}

type RefusedBody = { outcome?: string; reason?: string; owner?: string; slot?: string; edits?: number; since?: number; error?: string }

const isAgentBlock = (body: RefusedBody): body is RefusedBody & { owner: "agent"; slot: string } =>
  body.outcome === "refused" && body.owner === "agent" && typeof body.slot === "string"

/** The view at `path`; throws with the door's reason when there is none. */
export async function read<V = View>(path: string): Promise<V> {
  const response = await fetch(path, { headers: { accept: "application/json" } })
  const result = (await response.json()) as V & { error?: string }

  if (!response.ok) throw new Error(result.error ?? `could not read ${path}`)

  return result
}

/**
 * A call at `path`: written with the view after it, or refused with the reason. If the tab is currently owned by the
 * agent, prompts the person to take control and retries atomically with TAKE_HEADER on confirm.
 */
export async function call<V = View>(path: string, handle: string, args: Args, take = false): Promise<Answer<V>> {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" }

  if (take) headers[TAKE_HEADER] = "1"

  const response = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify({ handle, args }),
    signal: AbortSignal.timeout(30_000),
  })

  if (response.status !== 200 && response.status !== 409) throw new Error(((await response.json()) as { error?: string }).error ?? `could not call ${path}`)

  const body = (await response.json()) as Answer<V> & RefusedBody

  if (!take && response.status === 409 && isAgentBlock(body) && takeHandler) {
    const confirmed = await takeHandler({ slot: body.slot, edits: body.edits ?? 0, since: body.since ?? Date.now() })

    if (confirmed) return call<V>(path, handle, args, true)
  }

  return body.outcome === "written" ? { outcome: "written", view: body.view } : { outcome: "refused", reason: body.reason ?? "refused" }
}

/** Explicitly reclaims an agent-owned tab at `path` for the person. */
export async function takeControl(path: string): Promise<{ took: boolean; owners: OwnerSnapshot }> {
  const response = await fetch("/_/owner", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ do: "take", path }),
  })
  const body = (await response.json()) as { took?: boolean; owners?: OwnerSnapshot; error?: string }

  if (!response.ok) throw new Error(body.error ?? "could not take control")

  return { took: Boolean(body.took), owners: body.owners ?? {} }
}

/** Reads the turn-level version history for the tab at `path`. */
export async function readPast(path: string): Promise<PastSummary> {
  const response = await fetch(`/_/past?path=${encodeURIComponent(path)}`, { headers: { accept: "application/json" } })
  const body = (await response.json()) as PastSummary & { error?: string }

  if (!response.ok) throw new Error(body.error ?? "could not read history")

  return body
}

/** Runs an atomic turn-level undo, redo, reset, or goto on the tab at `path`. Prompts to take control if agent-owned. */
export async function settlePast(what: "undo" | "redo" | "reset" | "goto", path: string, n?: number, take = false): Promise<PastSummary | { cannot: string }> {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" }

  if (take) headers[TAKE_HEADER] = "1"

  const response = await fetch("/_/past", {
    method: "POST",
    headers,
    body: JSON.stringify({ do: what, path, ...(n !== undefined && { n }) }),
  })
  const body = (await response.json()) as PastSummary & RefusedBody & { cannot?: string }

  if (!take && response.status === 409 && isAgentBlock(body) && takeHandler) {
    const confirmed = await takeHandler({ slot: body.slot, edits: body.edits ?? 0, since: body.since ?? Date.now() })

    if (confirmed) return settlePast(what, path, n, true)

    return { cannot: body.reason ?? "cancelled" }
  }
  if (response.status === 409) return { cannot: body.cannot ?? body.reason ?? "cannot change history" }
  if (!response.ok) throw new Error(body.error ?? `could not ${what}`)

  return body
}

export type StreamListeners = {
  onOwners?: (owners: OwnerSnapshot) => void
  onCall?: (event: CallEvent) => void
  onHealth?: (health: Health) => void
}

const VISIBLE_PING_MS = 30_000

/**
 * Told on every change of the surface, ownership updates, agent/person calls, health lines, and whether the stream is up
 * or asleep. The browser reconnects by itself; returns stop.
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
  source.addEventListener("owner", (event) => listen?.onOwners?.(JSON.parse((event as MessageEvent<string>).data) as OwnerSnapshot))
  source.addEventListener("call", (event) => listen?.onCall?.(JSON.parse((event as MessageEvent<string>).data) as CallEvent))
  source.addEventListener("health", (event) => listen?.onHealth?.(JSON.parse((event as MessageEvent<string>).data) as Health))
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
