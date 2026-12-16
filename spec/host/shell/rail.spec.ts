// The side rail: dragging, close successor, arrow/Home/End navigation, tab marks, and fixed shortcuts.
import { describe, expect, it } from "bun:test"
import { cycled, dragged, grip, markOf, moved, standing, stepOf, successor } from "../../../host/shell/ui/rail/rail.ts"
import { ALLOW_SHORTCUTS_MARK, commandOf, yields, type Focused } from "../../../ui/shortcuts.ts"

const tab = (name: string) => ({ at: `/${name}` })

describe("dragging a baba", () => {
  // Three entries 100 tall with a gap of 4, from y=10; the strip may be travelled down all three.
  const rects = [0, 1, 2].map((i) => ({ top: 10 + i * 104, bottom: 110 + i * 104 }))
  const span = { top: 10, bottom: 318 }

  it("holds an entry in place until its leading edge is past a neighbour's middle, then makes room", () => {
    expect(dragged(rects, 2, -40, span)).toMatchObject({ to: 2, shifts: [0, 0, -40] })
    expect(dragged(rects, 2, -60, span)).toMatchObject({ to: 1, shifts: [0, 104, -60] })
    expect(dragged(rects, 2, -180, span)).toMatchObject({ to: 0, shifts: [104, 104, -180] })
    expect(dragged(rects, 0, 100, span)).toMatchObject({ to: 1, shifts: [100, -104, 0] })
  })

  it("holds the dragged entry inside the strip", () => {
    expect(dragged(rects, 2, -999, span).shifts[2]).toBe(-208)
    expect(dragged(rects, 0, 999, span).shifts[0]).toBe(208)
  })

  it("moves one entry to an index and leaves the rest in order", () => {
    const order = ["a", "b", "c"]

    expect(moved(order, "c", 0)).toEqual(["c", "a", "b"])
    expect(moved(order, "a", 2)).toEqual(["b", "c", "a"])
    expect(moved(order, "b", 9)).toEqual(["a", "c", "b"])
    expect(moved(order, "x", 0)).toEqual(order)
  })
})

describe("a pinned baba", () => {
  const entries = [{ id: "/baba", pinned: true }, { id: "/a" }, { id: "/b" }]

  it("is never lifted, and a drag travels only the others", () => {
    expect(grip(entries, "/baba")).toBeUndefined()
    expect(grip(entries, "/b")).toEqual({ ids: ["/a", "/b"], from: 1 })
  })

  it("stays above a drop at the top: the others' order is what a drop leaves", () => {
    const { ids, from } = grip(entries, "/b")!
    // Their strip starts below the pinned one: a drag far up stops at its top and lands first among them.
    const rects = [0, 1].map((i) => ({ top: 42 + i * 32, bottom: 70 + i * 32 }))
    const { to } = dragged(rects, from, -999, { top: rects[0]!.top, bottom: rects[1]!.bottom })

    expect(moved(ids, "/b", to)).toEqual(["/b", "/a"])
  })
})

describe("closing a tab", () => {
  const tabs = [tab("canvas"), tab("files"), tab("notes")]

  it("lands on the next open tab below, else the one above, else nowhere", () => {
    expect(successor(tabs, "/files")).toBe("/notes")
    expect(successor(tabs, "/notes")).toBe("/files")
    expect(successor([tab("files")], "/files")).toBeUndefined()
  })
})

describe("moving along the rail", () => {
  it("steps vertically with Down/Up, jumps with Home/End, and ignores horizontal arrows", () => {
    expect([stepOf("ArrowDown"), stepOf("ArrowUp"), stepOf("ArrowRight"), stepOf("ArrowLeft")]).toEqual([1, -1, undefined, undefined])
    expect([stepOf("Home"), stepOf("End")]).toEqual(["first", "last"])
  })

  it("cycles around the order from either end", () => {
    const order = ["/canvas", "/files", "/notes"]

    expect(cycled(order, "/notes", 1)).toBe("/canvas")
    expect(cycled(order, "/canvas", -1)).toBe("/notes")
    expect(cycled([], "/canvas", 1)).toBeUndefined()
  })
})

describe("a tab's mark", () => {
  it("marks broken tabs and leaves healthy tabs unmarked", () => {
    expect(markOf({ broken: "fails" })).toBe("broken")
    expect(markOf({})).toBeUndefined()
    expect(standing({ broken: "fails" })).toEqual(["Broken"])
    expect(standing({})).toEqual([])
  })
})

describe("the shortcuts", () => {
  const focused = (tagName: string, more: Partial<Focused> = {}, marks: string[] = []): Focused => ({ tagName, marked: (m) => marks.includes(m), ...more })

  it("matches mod+k (next) and mod+j (previous) on macOS and Linux/Windows, and nothing else", () => {
    expect(commandOf({ key: "k", code: "KeyK", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, true)).toBe("next")
    expect(commandOf({ key: "j", code: "KeyJ", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }, false)).toBe("previous")
    expect(commandOf({ key: "p", code: "KeyP", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, true)).toBeUndefined()
    expect(commandOf({ key: "k", code: "KeyK", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }, true)).toBeUndefined()
  })

  it("work from anywhere except text fields (unless marked to allow shortcuts)", () => {
    expect(yields(undefined)).toBe(false)
    expect(yields(focused("BUTTON"))).toBe(false)
    expect(yields(focused("INPUT", { type: "checkbox" }))).toBe(false)
    expect(yields(focused("INPUT", { type: "text" }))).toBe(true)
    expect(yields(focused("INPUT", { type: "text" }, [ALLOW_SHORTCUTS_MARK]))).toBe(false)
    expect(yields(focused("TEXTAREA"))).toBe(true)
    expect(yields(focused("DIV", { isContentEditable: true }))).toBe(true)
  })
})
