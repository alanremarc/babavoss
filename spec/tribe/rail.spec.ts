// The top tab rail: open order, close successor, arrow/Home/End navigation, tab marks, and fixed shortcuts.
import { describe, expect, it } from "bun:test"
import { arranged, cycled, dragged, markOf, moved, openOrder, savedOrder, standing, stepOf, successor } from "../../framework/tribe/ui/rail.ts"
import { ALLOW_SHORTCUTS_MARK, commandOf, yields, type Focused } from "../../framework/ui/shortcuts.ts"

const tab = (n: number) => ({ at: `/tabs/${n}`, n })

describe("the rail's order", () => {
  const ordered = openOrder([tab(1), tab(3), tab(2)]).map((t) => t.at)

  it("orders tabs in open order left to right", () => {
    expect(ordered).toEqual(["/tabs/1", "/tabs/2", "/tabs/3"])
  })

  it("lands on the next tab to the right when one closes, else to the left, else nowhere", () => {
    const tabs = openOrder([tab(1), tab(2), tab(3)])

    expect(successor(tabs, "/tabs/2")).toBe("/tabs/3")
    expect(successor(tabs, "/tabs/3")).toBe("/tabs/2")
    expect(successor([tab(5)], "/tabs/5")).toBeUndefined()
  })
})

describe("the rail's saved order", () => {
  const tabs = openOrder([tab(1), tab(2), tab(3)])

  it("puts saved tabs first in the saved order and the rest after in open order, ignoring saved tabs that are not open", () => {
    expect(arranged(tabs, ["/tabs/3", "/tabs/gone", "/tabs/1"]).map((t) => t.at)).toEqual(["/tabs/3", "/tabs/1", "/tabs/2"])
    expect(arranged(tabs, []).map((t) => t.at)).toEqual(["/tabs/1", "/tabs/2", "/tabs/3"])
  })

  it("reads a broken preference as empty", () => {
    expect(savedOrder('["/a","/b"]')).toEqual(["/a", "/b"])
    expect([savedOrder("not json"), savedOrder('{"a":1}'), savedOrder("")]).toEqual([[], [], []])
    expect(savedOrder('["/a",3,null]')).toEqual(["/a"])
  })

  it("moves one tab to an index and leaves the rest in order", () => {
    const order = ["a", "b", "c"]

    expect(moved(order, "c", 0)).toEqual(["c", "a", "b"])
    expect(moved(order, "a", 2)).toEqual(["b", "c", "a"])
    expect(moved(order, "b", 9)).toEqual(["a", "c", "b"])
    expect(moved(order, "x", 0)).toEqual(order)
  })
})

describe("dragging a tab", () => {
  // Three tabs 100 wide with a gap of 4, from x=10; the strip may be travelled across all three.
  const rects = [0, 1, 2].map((i) => ({ left: 10 + i * 104, right: 110 + i * 104 }))
  const span = { left: 10, right: 318 }

  it("holds a tab in place until its leading edge is past a neighbour's middle, then makes room", () => {
    expect(dragged(rects, 2, -40, span)).toMatchObject({ to: 2, shifts: [0, 0, -40] })
    expect(dragged(rects, 2, -60, span)).toMatchObject({ to: 1, shifts: [0, 104, -60] })
    expect(dragged(rects, 2, -180, span)).toMatchObject({ to: 0, shifts: [104, 104, -180] })
    expect(dragged(rects, 0, 100, span)).toMatchObject({ to: 1, shifts: [100, -104, 0] })
  })

  it("holds the dragged tab inside the strip", () => {
    expect(dragged(rects, 2, -999, span).shifts[2]).toBe(-208)
    expect(dragged(rects, 0, 999, span).shifts[0]).toBe(208)
  })
})

describe("moving along the rail", () => {
  it("steps horizontally with Left/Right, jumps with Home/End, and ignores vertical arrows", () => {
    expect([stepOf("ArrowRight"), stepOf("ArrowLeft"), stepOf("ArrowDown"), stepOf("ArrowUp")]).toEqual([1, -1, undefined, undefined])
    expect([stepOf("Home"), stepOf("End")]).toEqual(["first", "last"])
  })

  it("cycles around the horizontal order from either end", () => {
    const order = ["/tabs/1", "/tabs/2", "/tabs/3"]

    expect(cycled(order, "/tabs/3", 1)).toBe("/tabs/1")
    expect(cycled(order, "/tabs/1", -1)).toBe("/tabs/3")
    expect(cycled([], "/tabs/1", 1)).toBeUndefined()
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

  it("matches mod+k (next), mod+j (previous), and mod+p (home) on macOS and Linux/Windows", () => {
    expect(commandOf({ key: "k", code: "KeyK", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, true)).toBe("next")
    expect(commandOf({ key: "j", code: "KeyJ", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }, false)).toBe("previous")
    expect(commandOf({ key: "p", code: "KeyP", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, true)).toBe("home")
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
