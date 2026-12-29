// Diagnostics groups failures and never blames a tool for a caller that left.
import { expect, test } from "bun:test"
import { problems } from "../../examples/diagnostics/babas/diagnostics/calls.ts"

const now = Date.parse("2026-01-02T12:00:00Z")
function call(minutes: number, Operation: string, Outcome: string, Version = "v1") {
  const Started = new Date(now - minutes * 60_000).toISOString()
  return {
    ID: Operation + minutes,
    Interface: "browser",
    Caller: "a",
    Scope: "project",
    Operation,
    Version,
    Outcome,
    Started,
    DurationMS: 1,
  }
}
const calls = [
  call(0, "notes.save", "started"),
  call(2, "files.read", "completed", "v2"),
  call(3, "runs.list", "source_unavailable"),
  call(4, "notes.save", "started"),
  call(5, "files.read", "execution_failed"),
  call(6, "files.read", "cancelled"),
  call(7, "files.read", "execution_failed"),
  call(8, "runs.list", "completed"),
]

test("problems that still hold come before the ones that work again", () => {
  const found = problems(calls, now)
  expect(found.map((p) => [p.operation, p.outcome, p.calls.length, !!p.recovered])).toEqual([
    ["runs.list", "source_unavailable", 1, false],
    ["notes.save", "started", 1, false],
    ["files.read", "execution_failed", 2, true],
  ])
})
