// The browser side of the door: the baba's paths are the URLs, GET reads, POST calls, and the event stream tells of
// changes, agent/person calls, health notices, and sleep.
import { PROOF_META, PROOF_PATH } from "../core/session.ts"
import type { Args, Noticed, View } from "../core/baba/index.ts"

export type Answer<V = View> = { outcome: "written"; view: V } | { outcome: "refused"; reason: string }
export type Change = { version: number; jobs: string[]; surface?: string }
export type CallEvent = { path: string; handle: string; args: Args; actor: string; refused?: string }
export type Health = { text: string }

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

export type StreamListeners<S = Record<string, unknown>> = {
  onCall?: (event: CallEvent) => void
  onHealth?: (health: Health) => void
  onNotice?: (notice: Noticed) => void
  onSupervisor?: (status: S) => void
  /** The person's settings file changed: whoever wrote it, the page reads it again. */
  onSettings?: () => void
  /** The page's address answers, but cannot prove it is the front door's: something else holds it, and the page stays as it is. */
  onHeld?: () => void
}

/**
 * Told on every change of the baba, agent/person calls, health lines, and whether the stream is up or asleep.
 * The open EventSource itself keeps the session runtime awake while connected. The browser reconnects by itself;
 * returns stop, which also ends asking whether a gone runtime is back.
 */
export function changes<S = Record<string, unknown>>(
  onChange: (change: Change) => void,
  onConnected?: (up: boolean, asleep?: boolean) => void,
  listen?: StreamListeners<S>
): () => void {
  key ??= taken()

  const source = new EventSource("/")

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
  source.addEventListener("settings", () => listen?.onSettings?.())
  // The page's own code changed: only a fresh page has it, and only an address that proves it is the door's gives it.
  source.addEventListener("page", () => {
    void proven().then((door) => {
      if (stopped) return
      if (door) return location.reload()
      listen?.onHeld?.()
    })
  })
  source.onerror = () => {
    onConnected?.(false, asleep)
    // The browser retries a stream that dropped, and gives up on one that is refused: the runtime at this address is a new
    // instance, with a token this page does not hold. A fresh page is given it.
    if (source.readyState === EventSource.CLOSED) renew(() => onConnected?.(false, true), () => listen?.onHeld?.(), () => stopped)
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

/** The id and key the front door gave this page as it loaded, of this page alone, kept in memory alone; null where the door gave none. */
let key: { id: string; secret: string } | null | undefined

/** Takes the id and key out of the page, so they are in no document a later script reads. */
function taken(): { id: string; secret: string } | null {
  const meta = typeof document === "undefined" ? null : document.querySelector(`meta[name="${PROOF_META}"]`)
  const [id, secret] = (meta?.getAttribute("content") ?? "").split(" ")

  meta?.remove()

  return id && secret ? { id, secret } : null
}

/**
 * Whether the page's address is still the front door's: it proves so over a fresh nonce with the key this page was given,
 * which the door derives again from the page's id. A page the door gave no key, at a runtime's own port, has nothing to ask.
 */
async function proven(): Promise<boolean> {
  if (!key) return true
  try {
    const nonce = crypto.randomUUID()
    const answer = await fetch(`${PROOF_PATH}?id=${key.id}&nonce=${nonce}`, { cache: "no-store", headers: { accept: "application/json" } })
    const given = ((await answer.json()) as { proof?: unknown }).proof
    const encode = (text: string) => new TextEncoder().encode(text)
    const signer = await crypto.subtle.importKey("raw", encode(key.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    const want = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", signer, encode(nonce))), (byte) => byte.toString(16).padStart(2, "0")).join("")

    return answer.ok && given === want
  } catch {
    return false
  }
}

/**
 * Loads the page again, at most once in RENEW_MS, so a runtime that keeps refusing does not spin the tab; and only once
 * the page is there to load: while nothing answers at its address the page stays as it is, saying it is reconnecting,
 * and asks again, so a runtime that is gone never turns the tab into the browser's own error page. Where the front door
 * answers that the session is asleep, as it does for a runtime that went without saying so, the page is told `asleep`
 * as the stream's own `asleep` event tells it, and still asks again, so it comes back once the agent wakes the session.
 * Where the address answers but cannot prove it is the front door's, another program holds it: the page never loads what
 * it answers, is told `held`, and asks again, so it comes back once the door holds its port again. Asks no more once the
 * page stopped listening.
 */
function renew(asleep: () => void, held: () => void, stopped: () => boolean) {
  if (stopped()) return

  const again = () => void setTimeout(() => renew(asleep, held, stopped), RETRY_MS)
  const last = Number(sessionStorage.getItem(RENEWED) ?? 0)
  const wait = last + RENEW_MS - Date.now()

  if (wait > 0) return void setTimeout(() => renew(asleep, held, stopped), wait)
  fetch(location.href, { cache: "no-store", headers: { accept: "text/html" } }).then(async (response) => {
    if (stopped()) return
    if (!response.ok) {
      if (response.status === 503 && (await sleeping(response))) asleep()

      return again()
    }
    if (!(await proven())) {
      if (!stopped()) held()

      return again()
    }
    if (stopped()) return
    sessionStorage.setItem(RENEWED, String(Date.now()))
    location.reload()
  }, again)
}

/** Whether a refusal is the front door's word that the session is asleep: `{ asleep: true }`. */
async function sleeping(response: Response): Promise<boolean> {
  try {
    return ((await response.json()) as { asleep?: unknown }).asleep === true
  } catch {
    return false
  }
}
