// Pure helpers for the sessions the front door lists: their order, which are old, how long ago each was active, and the
// address each has.

/** A session as the front door lists it (src/front.ts). `active`: when it last did anything, in ms. */
export type SessionRow = { name: string; said: string; project?: string; directory?: string; awake: boolean; active: number }

/** How long a sleeping session goes without activity before it is listed among the older ones. */
export const OLD_MS = 14 * 24 * 60 * 60_000

/** A session's address at the front door: opening it wakes the session. */
export const addressOf = (name: string): string => `/${name}/`

/** The sessions by last activity, newest first; those asleep and inactive for OLD_MS apart, as older. Nothing is left out. */
export function ordered(rows: readonly SessionRow[], now: number): { recent: SessionRow[]; older: SessionRow[] } {
  const sorted = [...rows].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name))
  const old = (row: SessionRow) => !row.awake && now - row.active >= OLD_MS

  return { recent: sorted.filter((row) => !old(row)), older: sorted.filter(old) }
}

/** The sessions whose name or project has every word of `query`. */
export function matching(rows: readonly SessionRow[], query: string): SessionRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)

  return rows.filter((row) => words.every((word) => `${row.said} ${row.name} ${row.project ?? ""}`.toLowerCase().includes(word)))
}

/** How long ago `at` was, said shortly: `now`, `5 min ago`, `3 h ago`, `2 d ago`; nothing for a time never set. */
export function ago(at: number, now: number): string {
  if (!at) return ""

  const minutes = Math.floor(Math.max(0, now - at) / 60_000)

  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} h ago`

  return `${Math.floor(minutes / (60 * 24))} d ago`
}
