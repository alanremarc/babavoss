// One way to write a moment in every list, with the exact time kept for a title.
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()

/** `Today`, `Yesterday` or the date. For a date without a time, such as a due date. */
export function day(value: string | number, now = Date.now()) {
  const date = new Date(value)
  const today = new Date(now)
  if (sameDay(date, today)) return "Today"
  today.setDate(today.getDate() - 1)
  if (sameDay(date, today)) return "Yesterday"
  const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric"
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year })
}

/** The time of day. */
export function clock(value: string | number) {
  return new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
}

/** The time for today, the date for anything older. For the value of a row. */
export function when(value: string | number, now = Date.now()) {
  return sameDay(new Date(value), new Date(now)) ? clock(value) : day(value, now)
}

/** The day and the time, such as `Yesterday, 10:36 PM`. For a fact. */
export function moment(value: string | number, now = Date.now()) {
  return day(value, now) + ", " + clock(value)
}

/** Date and time to the second, for a title. */
export function exactly(value: string | number) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })
}

/** A duration, such as `2m 5s`. */
export function lasting(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return "–"
  if (ms < 1000) return Math.round(ms) + " ms"
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s"
}
