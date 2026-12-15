// The side rail: close successor, arrow/Home/End navigation, tab marks, and fixed shortcuts.
import { describe, expect, it } from "bun:test"
import { cycled, markOf, standing, stepOf, successor } from "../../framework/tribe/ui/rail.ts"
import { ALLOW_SHORTCUTS_MARK, commandOf, yields, type Focused } from "../../framework/ui/shortcuts.ts"

const tab = (name: string) => ({ at: `/${name}` })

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
