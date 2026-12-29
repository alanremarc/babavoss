// Gather unsuccessful calls by operation and outcome, and tell whether the operation works again.
export type Call = {
  ID: string
  Interface: string
  Caller: string
  Scope: string
  Operation: string
  Version: string
  Outcome: string
  Started: string
  DurationMS: number
}
export type Problem = {
  key: string
  operation: string
  outcome: string
  calls: Call[]
  /** The first completed call after the last bad one. */
  recovered?: Call
}

// A call ends within ten seconds, so one without a result after that has none to report.
const settling = 30_000
const at = (call: Call) => Date.parse(call.Started)

export function isRunning(call: Call, now: number) {
  return call.Outcome === "started" && now - at(call) < settling
}

/** Neither a finished call nor one its caller walked away from says anything is wrong. */
export function isBad(call: Call, now: number) {
  return call.Outcome !== "completed" && call.Outcome !== "cancelled" && !isRunning(call, now)
}

/** Problems that still hold come first, then the ones whose operation has completed since. */
export function problems(calls: readonly Call[], now: number): Problem[] {
  const found = new Map<string, Problem>()
  for (const call of calls) {
    if (!isBad(call, now)) continue
    const key = call.Operation + " " + call.Outcome
    const problem = found.get(key) ?? { key, operation: call.Operation, outcome: call.Outcome, calls: [] }
    problem.calls.push(call)
    found.set(key, problem)
  }
  const all = [...found.values()]
  for (const problem of all) {
    problem.calls.sort((a, b) => at(b) - at(a))
    const last = at(problem.calls[0]!)
    for (const call of calls) {
      if (call.Operation !== problem.operation || call.Outcome !== "completed" || at(call) <= last) continue
      if (!problem.recovered || at(call) < at(problem.recovered)) problem.recovered = call
    }
  }
  return all.sort(
    (a, b) => Number(!!a.recovered) - Number(!!b.recovered) || at(b.calls[0]!) - at(a.calls[0]!)
  )
}

/** How each installed version of an operation fared, the latest first. */
export function versions(calls: readonly Call[], problem: Problem) {
  const found = new Map<string, { version: string; failed: number; completed: number; last: string }>()
  for (const call of calls) {
    if (call.Operation !== problem.operation) continue
    const row = found.get(call.Version) ?? { version: call.Version, failed: 0, completed: 0, last: call.Started }
    if (call.Outcome === problem.outcome) row.failed++
    if (call.Outcome === "completed") row.completed++
    if (Date.parse(call.Started) > Date.parse(row.last)) row.last = call.Started
    found.set(call.Version, row)
  }
  return [...found.values()].sort((a, b) => Date.parse(b.last) - Date.parse(a.last))
}
