// Put agent problems and Voss problems on one row of days, cut to the chosen range.
import type { Call, Problem as VossProblem } from "./calls.ts"

export type Day = { day: string; calls: number; failed: number; seconds: number; compactions: number }
export type AgentProblem = {
  id: string
  title: string
  calls: number
  last: string
  recent: boolean
  days: number[]
  spread: number
  threads: { id: string; title: string; harness: string; calls: number; last: string }[]
}
export type Row = {
  key: string
  title: string
  days: number[]
  calls: number
  recent: boolean
  last: string
  agent?: AgentProblem
  voss?: VossProblem
}

const local = (time: string) => {
  const at = new Date(time)
  return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-")
}

export function perDay(days: readonly Day[], times: readonly string[]) {
  const index = new Map(days.map((d, i) => [d.day, i]))
  const counts = days.map(() => 0)
  for (const time of times) {
    const i = index.get(local(time))
    if (i !== undefined) counts[i]!++
  }
  return counts
}

export const total = (counts: readonly number[]) => counts.reduce((a, b) => a + b, 0)

export function rowsOf(
  days: readonly Day[],
  agent: readonly AgentProblem[],
  voss: readonly VossProblem[],
  name: (problem: VossProblem) => string
): Row[] {
  const rows = [
    ...agent.map((p): Row => ({
      key: p.id,
      title: p.title,
      days: p.days,
      calls: p.calls,
      recent: p.recent,
      last: p.last,
      agent: p,
    })),
    ...voss.map((p): Row => {
      const counts = perDay(
        days,
        p.calls.map((c: Call) => c.Started)
      )
      return {
        key: p.key,
        title: name(p),
        days: counts,
        calls: total(counts),
        recent: !p.recovered,
        last: p.calls[0]!.Started,
        voss: p,
      }
    }),
  ].filter((row) => row.calls)
  // What nobody has sorted yet goes last, however often it happened.
  const rank = (row: Row) => Number(!row.recent) * 2 + Number(row.key.startsWith("other-"))
  return rows.sort((a, b) => rank(a) - rank(b) || b.calls - a.calls)
}

/** Round steps for a count axis. Time counts in minutes, so its steps follow the clock. */
export function ticks(most: number, minutes = false) {
  const steps = minutes
    ? [1, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720]
    : [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]
  const step = steps.find((s) => most / s <= 4) ?? Math.ceil(most / 4)
  return Array.from({ length: Math.max(1, Math.ceil(most / step)) }, (_, i) => (i + 1) * step)
}
