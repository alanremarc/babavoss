// The order that a click on the head of a column asks for.
import { expect, test } from "bun:test"
import { nextSort, sortOf } from "../../hud/core/columns.ts"

const columns = [
  { id: "name", title: "Name" },
  { id: "kind", title: "Kind", align: "start" },
  { id: "size", title: "Size" },
] as const

test("words start at the first letter, numbers at the largest, and a second click turns the order", () => {
  expect(nextSort(columns, undefined, "name")).toBe("name")
  expect(nextSort(columns, "name", "name")).toBe("-name")
  expect(nextSort(columns, "name", "kind")).toBe("kind")
  expect(nextSort(columns, "name", "size")).toBe("-size")
  expect(nextSort(columns, "-size", "size")).toBe("size")
})
test("an order names its column and its direction", () => {
  expect(sortOf("-size")).toEqual({ by: "size", down: true })
  expect(sortOf(undefined)).toEqual({ by: "", down: false })
})
