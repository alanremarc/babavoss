// The horizontal rail: open order with Home (+) at the end, successor when the active tab closes, arrow/Home/End keys,
// broken mark, and shortcuts yielding to text inputs and binding recorders.
import { describe, expect, it } from "bun:test"
import { cycled, markOf, newestFirst, onScreen, openOrder, standing, stepOf, successor } from "../../framework/shell/ui/rail.ts"
import { ALLOW_SHORTCUTS_MARK, RECORDING_MARK, yields, type Focused } from "../../framework/shell/ui/shortcuts.ts"

const tab = (n: number) => ({ at: `/tabs/${n}`, n })

describe("the rail's order", () => {
  const ordered = openOrder([tab(1), tab(3), tab(2)]).map((t) => t.at)
  const newest = newestFirst([tab(1), tab(3), tab(2)]).map((t) => t.at)

  it("orders tabs in open order left to right, and newestFirst newest first", () => {
    expect(ordered).toEqual(["/tabs/1", "/tabs/2", "/tabs/3"])
    expect(newest).toEqual(["/tabs/3", "/tabs/2", "/tabs/1"])
  })

  it("places Home (+) at the end of the horizontal tab strip", () => {
    expect(onScreen(ordered, "home")).toEqual(["/tabs/1", "/tabs/2", "/tabs/3", "home"])
  })

  it("lands on the next tab to the right when one closes, else to the left, else nowhere", () => {
    const tabs = openOrder([tab(1), tab(2), tab(3)])

    expect(successor(tabs, "/tabs/2")).toBe("/tabs/3")
    expect(successor(tabs, "/tabs/3")).toBe("/tabs/2")
    expect(successor([tab(5)], "/tabs/5")).toBeUndefined()
  })
})

describe("moving along the rail", () => {
  it("steps horizontally with Left/Right, jumps with Home/End, and ignores vertical arrows", () => {
    expect([stepOf("ArrowRight"), stepOf("ArrowLeft"), stepOf("ArrowDown"), stepOf("ArrowUp")]).toEqual([1, -1, undefined, undefined])
    expect([stepOf("Home"), stepOf("End")]).toEqual(["first", "last"])
  })

  it("cycles around the horizontal order from either end", () => {
    const order = onScreen(["/tabs/1", "/tabs/2", "/tabs/3"], "home")

    expect(cycled(order, "home", 1)).toBe("/tabs/1")
    expect(cycled(order, "home", -1)).toBe("/tabs/3")
    expect(cycled(order, "/tabs/1", -1)).toBe("home")
    expect(cycled(["home"], "home", 1)).toBe("home")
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

  it("work from anywhere except text fields (unless marked to allow shortcuts) and active binding recorders", () => {
    expect(yields(undefined)).toBe(false)
    expect(yields(focused("BUTTON"))).toBe(false)
    expect(yields(focused("INPUT", { type: "checkbox" }))).toBe(false)
    expect(yields(focused("INPUT", { type: "text" }))).toBe(true)
    expect(yields(focused("INPUT", { type: "text" }, [ALLOW_SHORTCUTS_MARK]))).toBe(false)
    expect(yields(focused("INPUT", { type: "text" }, [ALLOW_SHORTCUTS_MARK, RECORDING_MARK]))).toBe(true)
    expect(yields(focused("TEXTAREA"))).toBe(true)
    expect(yields(focused("DIV", { isContentEditable: true }))).toBe(true)
    expect(yields(focused("BUTTON", {}, [RECORDING_MARK]))).toBe(true)
  })
})
