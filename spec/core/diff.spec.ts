// Unit specs for per-route net-diff engine, --gen guard, and CLI formatting

import { describe, expect, it } from "bun:test"
import type { ViewSnapshot } from "../../src/contracts/index.ts"
import { checkGen, computeViewDiff, formatViewRead, RouteCursorStore } from "../../src/core/index.ts"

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

    const first = cursors.read("s1", "notes", VIEW_A, 0)
    expect(first.kind).toBe("full")

    const second = cursors.read("s1", "notes", VIEW_A, 0)
    expect(second.kind).toBe("unchanged")
    expect(formatViewRead("notes", second)).toBe("notes / unchanged (gen 0)")

    const third = cursors.read("s1", "notes", VIEW_B, 1)
    expect(third.kind).toBe("diff")
    const formatted = formatViewRead("notes", third, [
      { kind: "opened_by_person", skill: "board", session: "s1", at: "2026-12-17T20:00:00Z" },
    ])
    expect(formatted).toContain("notice: opened by person: board")
    expect(formatted).toContain("diff gen 0 -> 1")
    expect(formatted).toContain("~ count: 1 -> 2")
    expect(formatted).toContain("+ clear")

    const forced = cursors.read("s1", "notes", VIEW_B, 1, true)
    expect(forced.kind).toBe("full")
  })

  it("checks optimistic concurrency gen strictly", () => {
    expect(checkGen(3, 3)).toEqual({ ok: true })
    expect(checkGen(2, 3)).toEqual({ ok: false, expectedGen: 2, currentGen: 3 })
  })
})
