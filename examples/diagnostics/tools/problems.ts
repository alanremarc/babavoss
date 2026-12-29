// Gather failed agent calls into problems. A problem names its days and threads, so the evidence stays where the harness keeps it.
import type { ThreadEvent, ThreadHistory } from "@voss/tools"
import { kindOf, titleOf } from "./kinds.ts"

const harnesses: Record<string, string> = { claudeAgent: "Claude", codex: "Codex", antigravity: "Antigravity" }
/** A problem is over once this many days with work have passed without it. */
const calm = 3

/** A thread can move between harnesses. The one behind most of the calls comes first. */
const ranIn = (ran: ReadonlyMap<string, number>) =>
  [...ran]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => harnesses[id] ?? id)
    .join(", ")

export function review(history: ThreadHistory, only?: string, named = 12) {
  const index = new Map(history.days.map((d, i) => [d.day, i]))
  const failed = history.days.map(() => 0)
  const found = new Map<string, ThreadEvent[]>()
  function add(kind: string, event: ThreadEvent) {
    if (!index.has(event.day)) return
    found.set(kind, [...(found.get(kind) ?? []), event])
  }
  for (const failure of history.failures) {
    const kind = kindOf(failure)
    if (!kind) continue
    add(kind, failure)
    const day = index.get(failure.day)
    if (day !== undefined) failed[day]!++
  }
  for (const stop of history.stops) add("stopped", stop)
  const worked = history.days.filter((d) => d.calls)
  const recently = worked.at(-calm)?.day ?? ""
  const problems = [...found]
    .filter(([id]) => !only || id === only)
    .map(([id, events]) => {
      const days = history.days.map(() => 0)
      const threads = new Map<
        string,
        { id: string; title: string; harnesses: Map<string, number>; calls: number; last: string }
      >()
      for (const e of events) {
        days[index.get(e.day)!]!++
        const thread = threads.get(e.thread) ?? {
          id: e.thread,
          title: history.threads[e.thread] ?? "",
          harnesses: new Map<string, number>(),
          calls: 0,
          last: e.at,
        }
        thread.calls++
        thread.harnesses.set(e.harness, (thread.harnesses.get(e.harness) ?? 0) + 1)
        if (e.at > thread.last) thread.last = e.at
        threads.set(e.thread, thread)
      }
      const last = events.reduce((a, e) => (e.at > a.at ? e : a))
      return {
        id,
        title: titleOf(id),
        calls: events.length,
        last: last.at,
        recent: last.day >= recently,
        days,
        spread: threads.size,
        threads: [...threads.values()]
          .sort((a, b) => b.calls - a.calls || b.last.localeCompare(a.last))
          .slice(0, named)
          .map(({ harnesses: ran, ...thread }) => ({ ...thread, harness: ranIn(ran) })),
      }
    })
  // What nobody has sorted yet goes last, however often it happened.
  const rank = (p: { id: string; recent: boolean }) => Number(!p.recent) * 2 + Number(p.id.startsWith("other-"))
  return {
    days: history.days.map((d, i) => ({ ...d, failed: failed[i]! })),
    problems: problems.sort((a, b) => rank(a) - rank(b) || b.calls - a.calls),
    changes: history.changes,
  }
}
