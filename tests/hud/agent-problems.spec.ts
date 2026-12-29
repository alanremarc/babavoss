// Failed agent calls become problems on one row of days, and an answered question is not a failure.
import { expect, test } from "bun:test"
import type { ThreadEvent, ThreadHistory } from "@voss/tools"
import { command, kindOf, output } from "../../examples/diagnostics/tools/kinds.ts"
import { review } from "../../examples/diagnostics/tools/problems.ts"
import { across, perDay, rowsOf, threadsOf } from "../../examples/diagnostics/babas/diagnostics/timeline.ts"

function event(day: string, signs: string[], rest: Partial<ThreadEvent> = {}): ThreadEvent {
  return { thread: "a", harness: "claudeAgent", day, at: day + "T12:00:00.000Z", tool: "", code: 1, signs, ...rest }
}
const day = (n: number) => "2026-01-0" + n
const history: ThreadHistory = {
  days: [1, 2, 3, 4, 5].map((n) => ({ day: day(n), calls: n === 4 ? 0 : 10, seconds: 60, compactions: 0 })),
  threads: { a: "First", b: "Second" },
  failures: [
    event(day(1), ["tests"]),
    event(day(1), ["go-build"]),
    event(day(2), ["go-build"]),
    event(day(3), [], { thread: "b" }),
    event(day(3), [], { thread: "b" }),
    event(day(5), ["missing-path-shell"], { harness: "codex", thread: "b" }),
    event(day(5), ["empty"]),
  ],
  stops: [event(day(5), [])],
  changes: [],
}

test("a kind is chosen by what stopped the call", () => {
  expect(kindOf(event(day(1), ["tests", "refused"]))).toBe("refused")
  expect(kindOf(event(day(1), [], { code: 124 }))).toBe("timeout")
  expect(kindOf(event(day(1), ["missing-path-tool"]))).toBe("other-command")
  expect(kindOf(event(day(1), ["missing-path-tool"], { tool: "Read" }))).toBe("missing-path")
})

test("a search that found nothing is an answer", () => {
  expect(kindOf(event(day(1), ["empty"]))).toBeUndefined()
  expect(kindOf(event(day(1), ["lookup"]))).toBeUndefined()
  expect(kindOf(event(day(1), ["empty"], { code: 2 }))).toBe("other-command")
  const lookup = new RegExp(command.lookup.replaceAll("\\A", "^").replaceAll("\\z", "$"), "i")
  expect(lookup.test("make; grep x y | head")).toBe(true)
  expect(lookup.test("grep x y; make")).toBe(false)
  expect(new RegExp(output.tests!, "im").test("206 pass\n0 fail")).toBe(false)
  expect(new RegExp(output.tests!, "im").test("205 pass\n1 fail")).toBe(true)
})

test("problems still happening come first and unsorted ones last", () => {
  const { days, problems } = review(history)
  expect(days.map((d) => d.failed)).toEqual([2, 1, 2, 0, 1])
  // The last three days with work are the 2nd, 3rd and 5th.
  expect(problems.map((p) => [p.id, p.recent, p.calls])).toEqual([
    ["go-build", true, 2],
    ["missing-path", true, 1],
    ["stopped", true, 1],
    ["other-command", true, 2],
    ["tests", false, 1],
  ])
  expect(problems[1]!.threads).toEqual([
    { id: "b", title: "Second", harness: "Codex", calls: 1, last: day(5) + "T12:00:00.000Z" },
  ])
  expect(review(history, "tests").problems.map((p) => p.id)).toEqual(["tests"])
  expect(review(history, "tests").days).toEqual(days)
})

test("a thread that moved names every harness, the one that failed most first", () => {
  const moved = ["claudeAgent", "codex", "codex"].map((harness) => event(day(5), ["tests"], { harness }))
  const [problem] = review({ ...history, failures: moved, stops: [] }).problems
  expect(problem!.threads.map((t) => [t.harness, t.calls])).toEqual([["Codex, Claude", 3]])
})

test("the widest problems come first, and only those within the range", () => {
  const { days, problems } = review(history)
  const at = (n: number) => new Date(2026, 0, n, 12).toISOString()
  expect(perDay(days, [at(2), at(2), at(5), at(9)])).toEqual([0, 2, 0, 0, 1])
  const call = {
    ID: "1",
    Interface: "cli",
    Caller: "",
    Scope: "p",
    Operation: "files.read",
    Version: "v",
    Outcome: "failed",
    DurationMS: 1,
  }
  const problem = (key: string, n: number) => ({
    key,
    operation: "files.read",
    outcome: "failed",
    calls: [{ ...call, Started: at(n) }],
  })
  const rows = rowsOf(days, problems, [problem("in", 5), problem("out", 9)])
  expect(rows.map((r) => r.key)).toEqual(["go-build", "missing-path", "stopped", "in", "other-command", "tests"])
  expect(across(rows)).toEqual([])
  const wide = review({ ...history, failures: [event(day(4), ["tests"]), event(day(5), ["tests"], { thread: "b" })] })
  expect(across(rowsOf(days, wide.problems, [problem("in", 5)])).map((r) => r.key)).toEqual(["tests"])
})

test("a thread gathers its problems, the most frequent first", () => {
  const found = threadsOf(review(history).problems)
  expect(found.get("a")).toMatchObject({ title: "First", harness: "Claude", last: day(5) + "T12:00:00.000Z" })
  expect(found.get("a")!.problems.map((p) => [p.id, p.calls])).toEqual([
    ["go-build", 2],
    ["stopped", 1],
    ["tests", 1],
  ])
  expect(found.get("b")!.problems.map((p) => p.id)).toEqual(["other-command", "missing-path"])
  // An agent asks for a few threads, the page for all of them.
  expect(review(history, "other-command", 0).problems[0]).toMatchObject({ spread: 1, threads: [] })
})
