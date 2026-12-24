// Formatters for sizes, durations, and times

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatLatency(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** How long ago in short, such as `3m`. From a week on, the date. */
export function timeAgo(iso: string, now: number): string {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return ""
  const past = now - at
  if (past < MINUTE) return "now"
  if (past < HOUR) return `${Math.floor(past / MINUTE)}m`
  if (past < DAY) return `${Math.floor(past / HOUR)}h`
  if (past < 7 * DAY) return `${Math.floor(past / DAY)}d`

  return new Date(at).toLocaleDateString("en", { month: "short", day: "numeric" })
}

/** The time of day, with the date before it unless that is today. */
export function clockTime(iso: string, now: number): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ""
  const time = at.toLocaleTimeString("en", { hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" })
  const isToday = at.toDateString() === new Date(now).toDateString()

  return isToday ? time : `${at.toLocaleDateString("en", { month: "short", day: "numeric" })} ${time}`
}
