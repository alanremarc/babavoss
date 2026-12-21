// Unit specs for per-route net-diff engine, --gen guard, and CLI formatting

import { describe, expect, it } from "bun:test"
import type { ViewSnapshot } from "../../sdk/contracts/index.ts"
import { checkGen, computeViewDiff, formatViewDiff, formatViewRead, formatViewSnapshot, RouteCursorStore } from "../../sdk/core/index.ts"

const VIEW_A: ViewSnapshot = {
  route: "/",
  title: "Notes",
  facts: { count: 1, items: ["first"] },
  handles: [{ name: "add", description: "Add a note" }],
  links: ["/archive"],
}

const VIEW_B: ViewSnapshot = {
  route: "/",
  title: "Notes (2)",
  facts: { count: 2, items: ["first", "second"], dirty: true },
  handles: [
    { name: "add", description: "Add a note" },
    { name: "clear", description: "Clear all notes" },
  ],
  links: ["/archive", "/export"],
}

describe("diff & concurrency guard", () => {
  it("computes structured diffs for title, facts, handles, and links", () => {
    const diff = computeViewDiff(VIEW_A, VIEW_B)
    expect(diff.empty).toBe(false)
    expect(diff.titleChanged).toEqual({ before: "Notes", after: "Notes (2)" })
    expect(diff.facts).toEqual([
      { key: "count", kind: "changed", before: 1, after: 2 },
      { key: "dirty", kind: "added", after: true },
      { key: "items", kind: "changed", before: ["first"], after: ["first", "second"] },
    ])
    expect(diff.handles.added.map((h) => h.name)).toEqual(["clear"])
    expect(diff.handles.removed).toEqual([])
    expect(diff.links.added).toEqual(["/export"])
  })

  it("returns full on first read, unchanged when identical, diff on mutation, and full on --full", () => {
    const cursors = new RouteCursorStore()

    const first = cursors.read("p-1", VIEW_A, 0)
    expect(first.kind).toBe("full")

    const second = cursors.read("p-1", VIEW_A, 0)
    expect(second.kind).toBe("unchanged")
    expect(formatViewRead("notes (p-1)", second)).toBe("notes (p-1) / unchanged (gen 0)")

    const third = cursors.read("p-1", VIEW_B, 1)
    expect(third.kind).toBe("diff")
    const formatted = formatViewRead("notes (p-1)", third, [
      { kind: "opened_by_person", skill: "board", taskId: "p-2", at: "2026-12-17T20:00:00Z" },
    ])
    expect(formatted).toContain("notice: opened by person: board (p-2)")
    expect(formatted).toContain("diff gen 0 -> 1")
    expect(formatted).toContain("~ count: 1 -> 2")
    expect(formatted).toContain("+ clear")

    const forced = cursors.read("p-1", VIEW_B, 1, true)
    expect(forced.kind).toBe("full")
  })

  it("checks optimistic concurrency gen strictly", () => {
    expect(checkGen(3, 3)).toEqual({ ok: true })
    expect(checkGen(2, 3)).toEqual({ ok: false, expectedGen: 2, currentGen: 3 })
  })

  it("formats required params first, expands structured facts, and keeps large diffs compact", () => {
    const view: ViewSnapshot = {
      route: "/1",
      title: "Task",
      facts: {
        count: 2,
        items: [
          { title: "First", id: 1 },
          { title: "Second", id: 2 },
        ],
        summary: {
          beta: "b".repeat(40),
          alpha: "a".repeat(40),
        },
      },
      handles: [
        {
          name: "record",
          description: "Record item",
          params: {
            by: { type: "string", required: false },
            summary: { type: "string", required: true },
            severity: { type: "blocker|should", required: true },
            note: { type: "string", required: false },
          },
        },
      ],
    }

    const snap = formatViewSnapshot("demo (T)", 1, view)
    expect(snap).toContain("  count: 2")
    expect(snap).toContain('  items:\n    - {"id":1,"title":"First"}\n    - {"id":2,"title":"Second"}')
    expect(snap).toContain(`  summary:\n    alpha: "${"a".repeat(40)}"`)
    expect(snap).toContain("  - record(severity:blocker|should, summary:string, by?:string, note?:string) — Record item")

    const diff = computeViewDiff(
      { route: "/1", title: "Task", facts: { blob: "x".repeat(80) }, handles: [] },
      {
        route: "/1",
        title: "Task",
        facts: { blob: "y".repeat(80) },
        handles: [
          {
            name: "sign",
            description: "Sign it",
            params: {
              by: { type: "string", required: false },
              note: { type: "string", required: true },
            },
          },
        ],
      },
    )
    const diffText = formatViewDiff("demo (T)", 1, 2, diff)
    expect(diffText).not.toContain("x".repeat(80))
    expect(diffText).toContain(`  ~ blob: "${"y".repeat(80)}"`)
    expect(diffText).toContain("  + sign(note:string, by?:string) — Sign it")
  })
})
