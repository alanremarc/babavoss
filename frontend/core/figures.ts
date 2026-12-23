// How Studio writes sizes, durations and times

export function formatKB(bytes: number): string {
  const kb = bytes / 1024

  return kb >= 10 ? String(Math.round(kb)) : kb.toFixed(1)
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`
}

export function formatUptime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const days = Math.floor(totalSec / 86_400)
  const hours = Math.floor((totalSec % 86_400) / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60

  if (days > 0) {
    return `${days}d ${hours}h`
  }
  if (hours > 0) {
    return `${hours}h ${mins}m`
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, "0")}s`
  }

  return `${secs}s`
}

/** The time of day, to the minute. */
export function clockTime(at: string): string {
  const date = new Date(at)

  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("en", { hour12: false, hour: "2-digit", minute: "2-digit" })
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** How long ago, and from a week on the date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) {
    return ""
  }
  const past = now - at
  if (past < MINUTE) {
    return "now"
  }
  if (past < HOUR) {
    return `${Math.floor(past / MINUTE)} min ago`
  }
  if (past < DAY) {
    return `${Math.floor(past / HOUR)} h ago`
  }
  if (past < 7 * DAY) {
    return `${Math.floor(past / DAY)} d ago`
  }
  const date = new Date(at)
  const sameYear = date.getFullYear() === new Date(now).getFullYear()

  return date.toLocaleDateString("en", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })
}
