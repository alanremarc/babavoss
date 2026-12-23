// Unit specs for per-route net-diff engine, --gen guard, and CLI formatting

import { describe, expect, it } from "bun:test"
import type { BabaView } from "../../sdk/contracts/index.ts"
import { checkGen, computeViewDiff, formatViewDiff, formatViewRead, formatView, RouteCursorStore } from "../../sdk/core/index.ts"

const VIEW_A: BabaView = {
  route: "/",
  title: "Notes",
  facts: { count: 1, items: ["first"] },
  actions: [{ name: "add", description: "Add a note" }],
  links: ["/archive"],
}

const VIEW_B: BabaView = {
  route: "/",
  title: "Notes (2)",
  facts: { count: 2, items: ["first", "second"], dirty: true },
  actions: [
    { name: "add", description: "Add a note" },
    { name: "clear", description: "Clear all notes" },
  ],
  links: ["/archive", "/export"],
}

describe("diff & concurrency guard", () => {
  it("computes structured diffs for title, facts, actions, and links", () => {
    const diff = computeViewDiff(VIEW_A, VIEW_B)
    expect(diff.empty).toBe(false)
    expect(diff.titleChanged).toEqual({ before: "Notes", after: "Notes (2)" })
    expect(diff.facts).toEqual([
      { key: "count", kind: "changed", before: 1, after: 2 },
      { key: "dirty", kind: "added", after: true },
      { key: "items", kind: "changed", before: ["first"], after: ["first", "second"] },
    ])
    expect(diff.actions.added.map((action) => action.name)).toEqual(["clear"])
    expect(diff.actions.removed).toEqual([])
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
      { kind: "opened_by_person", skill: "board", babaId: "p-2", at: "2026-12-17T20:00:00Z" },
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
    const view: BabaView = {
      route: "/1",
      title: "Baba",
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
      actions: [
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

    const text = formatView("demo (T)", 1, view)
    expect(text).toContain("  count: 2")
    expect(text).toContain('  items:\n    - {"id":1,"title":"First"}\n    - {"id":2,"title":"Second"}')
    expect(text).toContain(`  summary:\n    alpha: "${"a".repeat(40)}"`)
    expect(text).toContain("  - record(severity:blocker|should, summary:string, by?:string, note?:string) — Record item")

    const diff = computeViewDiff(
      { route: "/1", title: "Baba", facts: { blob: "x".repeat(80) }, actions: [] },
      {
        route: "/1",
        title: "Baba",
        facts: { blob: "y".repeat(80) },
        actions: [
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

  it("reads a view without actions as one that offers none", () => {
    const { actions: _none, ...silent } = VIEW_A
    const view = silent as BabaView

    expect(computeViewDiff(VIEW_A, view).actions.removed).toEqual(["add"])
    expect(computeViewDiff(view, view).empty).toBe(true)
    expect(formatView("notes (p-1)", 1, view)).toContain("count: 1")
  })

  it("reads a view that has text as its text, and later only the parts that changed", () => {
    const actions: BabaView["actions"] = [
      { name: "add", description: "Add a card", params: { title: { type: "string", required: true } } },
      { name: "remove", description: "Remove a card", params: { id: { type: "string", required: true } } },
    ]
    const before: BabaView = {
      route: "/",
      title: "Canvas",
      facts: { cards: 1 },
      actions,
      links: ["/card/c1"],
      text: [
        { key: "how", text: "A canvas holds cards.\n", actions: ["add", "clear"] },
        { key: "card c1", text: "c1 First" },
      ],
    }
    const after: BabaView = {
      ...before,
      links: ["/card/c2"],
      text: [
        { key: "how", text: "A canvas holds cards.", actions: ["add"] },
        { key: "card c2", text: "c2 Second" },
      ],
    }

    expect(formatView("canvas", 3, before)).toBe([
      "canvas / (gen 3) — Canvas",
      "",
      "A canvas holds cards.",
      "  - add(title:string) — Add a card",
      "",
      "c1 First",
      "",
      "You can also:",
      "  - remove(id:string) — Remove a card",
      "",
      "links: /card/c1",
    ].join("\n"))

    const diff = computeViewDiff(before, after)

    expect(diff.told).toBe(true)
    expect(diff.facts).toEqual([])
    expect(diff.text).toEqual([
      { key: "card c2", kind: "added", said: "c2 Second" },
      { key: "card c1", kind: "removed" },
    ])
    expect(formatViewDiff("canvas", 3, 4, diff)).toBe([
      "canvas / (diff gen 3 -> 4)",
      "",
      "c2 Second",
      "",
      "no longer said: card c1",
      "",
      "links: +/card/c2, -/card/c1",
    ].join("\n"))
    expect(computeViewDiff(before, before).empty).toBe(true)
  })
})
