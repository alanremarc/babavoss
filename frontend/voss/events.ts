// The stream on which the voss reports what changed

import type { StudioEvent } from "../../sdk/contracts/index.ts"

export function openEvents(token: string): EventSource {
  return new EventSource(`/__api/events?token=${encodeURIComponent(token)}`)
}

/** Null for a frame that cannot be read. */
export function eventOf(frame: MessageEvent): StudioEvent | null {
  try {
    return JSON.parse(frame.data) as StudioEvent
  } catch {
    return null
  }
}
