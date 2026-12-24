// Storage adapter: keeps recent sessions and the selected workdir in localStorage, and does without where it is blocked

const RECENT_KEY = "babavoss.recent"
const WORKDIR_KEY = "babavoss.workdir"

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

export function readSelectedWorkdir(): string | undefined {
  return read(WORKDIR_KEY) || undefined
}

export function writeSelectedWorkdir(path: string | undefined): void {
  write(WORKDIR_KEY, path ?? null)
}
