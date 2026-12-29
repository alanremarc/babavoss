// Put agent problems and Voss problems on the same days, and find the threads behind them.
import type { Problem as VossProblem } from "./calls.ts"

export type Day = { day: string }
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
/** A problem in a list, whichever source it comes from. */
export type Row = {
  key: string
  calls: number
  recent: boolean
  agent?: AgentProblem
  voss?: VossProblem
}
export type Thread = {
  title: string
  harness: string
  last: string
  problems: { id: string; title: string; calls: number }[]
}

const local = (at: Date) =>
  [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-")

export function recentDays(count: number, now: number): Day[] {
  return Array.from({ length: count }, (_, i) => {
    const at = new Date(now)
    at.setDate(at.getDate() - (count - 1 - i))
    return { day: local(at) }
  })
}

export function perDay(days: readonly Day[], times: readonly string[]) {
  const index = new Map(days.map((d, i) => [d.day, i]))
  const counts = days.map(() => 0)
  for (const time of times) {
    const i = index.get(local(new Date(time)))
    if (i !== undefined) counts[i]!++
  }
  return counts
}

const unsorted = (id: string) => id.startsWith("other-")

export function rowsOf(days: readonly Day[], agent: readonly AgentProblem[], voss: readonly VossProblem[]): Row[] {
  const inRange = (p: VossProblem) =>
    perDay(
      days,
      p.calls.map((c) => c.Started)
    ).reduce((a, b) => a + b, 0)
  const rows = [
    ...agent.map((p): Row => ({ key: p.id, calls: p.calls, recent: p.recent, agent: p })),
    ...voss.map((p): Row => ({ key: p.key, calls: inRange(p), recent: !p.recovered, voss: p })),
  ].filter((row) => row.calls)
  // The wider a problem is spread, the more it is the repository's. What nobody has sorted yet goes last.
  const rank = (row: Row) => Number(!row.recent) * 2 + Number(unsorted(row.key))
  const spread = (row: Row) => row.agent?.spread ?? 0
  return rows.sort((a, b) => rank(a) - rank(b) || spread(b) - spread(a) || b.calls - a.calls)
}

/** What keeps failing in more than one thread belongs to the repository, not to a task. */
export const across = (rows: readonly Row[]) =>
  rows.filter((row) => row.recent && !unsorted(row.key) && row.agent && row.agent.spread > 1)

export function threadsOf(problems: readonly AgentProblem[]) {
  const found = new Map<string, Thread>()
  for (const { id, title, threads } of problems)
    for (const t of threads) {
      const thread = found.get(t.id) ?? { title: t.title, harness: t.harness, last: t.last, problems: [] }
      // The kind that failed most names the harness, and the latest failure names the moment.
      if (t.calls > (thread.problems[0]?.calls ?? 0)) thread.harness = t.harness
      if (t.last > thread.last) thread.last = t.last
      thread.problems.push({ id, title, calls: t.calls })
      thread.problems.sort((a, b) => b.calls - a.calls)
      found.set(t.id, thread)
    }
  return found
}
