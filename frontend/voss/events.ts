// The stream on which the voss reports what changed

import type { StudioEvent } from "../../sdk/contracts/index.ts"

/** With a home's slug the stream carries only that home. */
export function openEvents(token: string, slug?: string): EventSource {
  const home = slug ? `&home=${encodeURIComponent(slug)}` : ""

  return new EventSource(`/__api/events?token=${encodeURIComponent(token)}${home}`)
}

/** Null for a frame that cannot be read. */
export function eventOf(frame: MessageEvent): StudioEvent | null {
  try {
    return JSON.parse(frame.data) as StudioEvent
  } catch {
    return null
  }
}
