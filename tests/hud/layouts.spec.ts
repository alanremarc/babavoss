// A slot names what it takes when something else stands in it.
import { expect, test } from "bun:test"
import { misfit } from "../../hud/core/layouts.ts"

test("a slot takes one layout that fits, its own drawing, or nothing yet", () => {
  expect(misfit("Studio", "side", ["Outline"])).toBeUndefined()
  expect(misfit("Studio", "dock", ["Custom"])).toBeUndefined()
  expect(misfit("Studio", "work", [])).toBeUndefined()
})

test("a slot says what it takes instead of what it got", () => {
  expect(misfit("Studio", "dock", ["Outline"])).toBe(
    "Outline does not fit into the dock of Studio. It takes Strip, Transport or Custom."
  )
  expect(misfit("Studio", "inspector", [undefined])).toBe(
    "The inspector of Studio takes a layout: Properties, Transcript or Custom."
  )
  expect(misfit("Studio", "side", ["Outline", "List"])).toBe("The side of Studio takes one layout and got 2.")
})

test("a page layout offers only the slots it has", () => {
  expect(misfit("Split", "work", ["Stage"])).toBeUndefined()
  expect(misfit("Column", "work", ["Stage"])).toBe(
    "Stage does not fit into the work of Column. It takes Document, List or Custom."
  )
  expect(misfit("Split", "dock", ["Strip"])).toBe("Strip does not fit into the dock of Split. It takes Custom.")
})
