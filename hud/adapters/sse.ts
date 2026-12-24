// SSE adapter: follows the daemon's global event stream and comes back after every loss of it

import type { SSEGlobalEvent } from "../contracts/index.ts"

const FIRST_RETRY_MS = 500
const LAST_RETRY_MS = 10_000

const EVENT_TYPES: ReadonlySet<unknown> = new Set<SSEGlobalEvent["type"]>([
  "sessions_changed",
  "skills_changed",
  "settings_changed",
  "audit_appended",
])

export interface StreamListeners {
  /** The stream is up. Whatever changed while it was down was not sent. */
  readonly onOpen?: () => void
  /** The stream is up after a loss, right after `onOpen`. The daemon may have restarted meanwhile. */
  readonly onReconnect?: () => void
  /** The stream broke, or the daemon refused it. It is being opened again. */
  readonly onLost?: () => void
}

function parseEvent(data: unknown): SSEGlobalEvent | null {
  if (typeof data !== "string") return null
  try {
    const parsed: unknown = JSON.parse(data)
    const isKnown = typeof parsed === "object" && parsed !== null && "type" in parsed && EVENT_TYPES.has(parsed.type)

    return isKnown ? (parsed as SSEGlobalEvent) : null
  } catch {
    return null
  }
}

/** Returns what ends the subscription. */
export function subscribeGlobalEvents(
  token: string | undefined,
  onEvent: (event: SSEGlobalEvent) => void,
  listeners: StreamListeners = {},
): () => void {
  // An EventSource cannot send a header, so the token goes into the query.
  const url = `/__api/events${token ? `?token=${encodeURIComponent(token)}` : ""}`
  let source: EventSource | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let delay = FIRST_RETRY_MS
  let isLost = false

  const onMessage = (message: MessageEvent): void => {
    const event = parseEvent(message.data)
    if (event) onEvent(event)
  }

  const connect = (): void => {
    const opened = new EventSource(url)
    source = opened
    opened.addEventListener("open", () => {
      delay = FIRST_RETRY_MS
      const isReconnect = isLost
      isLost = false
      listeners.onOpen?.()
      if (isReconnect) listeners.onReconnect?.()
    })
    opened.addEventListener("global", onMessage)
    opened.addEventListener("message", onMessage)
    opened.addEventListener("error", () => {
      // The browser reconnects by itself after a lost connection, but gives up after an HTTP error.
      if (source !== opened) return
      isLost = true
      if (opened.readyState === EventSource.CLOSED) {
        source = null
        retry = setTimeout(connect, delay)
        delay = Math.min(delay * 2, LAST_RETRY_MS)
      }
      listeners.onLost?.()
    })
  }
  connect()

  return () => {
    clearTimeout(retry)
    source?.close()
    source = null
  }
}
