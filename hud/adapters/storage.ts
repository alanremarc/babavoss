// Storage adapter: keeps recent sessions, the chosen place, and what was seen in localStorage, and does without where it is blocked

import type { Seen } from "../core/sessions.ts"

const RECENT_KEY = "babavoss.recent"
const PLACE_KEY = "babavoss.place"
const SEEN_KEY = "babavoss.seen"

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // The choice then lasts as long as the page.
  }
}

/** Session ids, the newest first, shared by every tab. */
export function readRecentSessions(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(read(RECENT_KEY) ?? "[]")

    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

export function writeRecentSessions(recent: readonly string[]): void {
  write(RECENT_KEY, JSON.stringify(recent))
}

/** Key of the place the person last chose. */
export function readChosenPlace(): string | undefined {
  return read(PLACE_KEY) ?? undefined
}

export function writeChosenPlace(key: string): void {
  write(PLACE_KEY, key)
}

/** The last seen gen by session id, or null in a browser that never showed the HUD. */
export function readSeen(): Seen | null {
  try {
    const parsed: unknown = JSON.parse(read(SEEN_KEY) ?? "null")
    if (typeof parsed !== "object" || parsed === null) return null

    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === "number")
    )
  } catch {
    return null
  }
}

export function writeSeen(seen: Seen): void {
  write(SEEN_KEY, JSON.stringify(seen))
}

/** Another tab saw something. Returns what ends the subscription. */
export function subscribeSeen(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === SEEN_KEY) onChange()
  }
  window.addEventListener("storage", onStorage)

  return () => window.removeEventListener("storage", onStorage)
}
