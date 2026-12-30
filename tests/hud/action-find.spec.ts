// Tests of the order in which a search lists actions.
import { expect, test } from "bun:test"
import { findActions } from "../../hud/core/action-find.ts"

const names = (query: string) =>
  findActions(
    ["Play from here", "Open in its own tab", "Copy link for the agent", "Size, Compact", "Show the side"].map(
      (name) => ({
        name,
      })
    ),
    query
  ).map(({ name }) => name)

test("everything stands in its order until something is typed", () => {
  expect(names(" ")).toHaveLength(5)
  expect(names("")[0]).toBe("Play from here")
})
test("the beginning of a name comes before that of a word, and that before the middle", () => {
  expect(names("co")).toEqual(["Copy link for the agent", "Size, Compact"])
  expect(names("o")).toEqual([
    "Open in its own tab",
    "Play from here",
    "Copy link for the agent",
    "Size, Compact",
    "Show the side",
  ])
  expect(names("si")).toEqual(["Size, Compact", "Show the side"])
})
test("the words come in any order, and all of them are needed", () => {
  expect(names("agent copy")).toEqual(["Copy link for the agent"])
  expect(names("compact size")).toEqual(["Size, Compact"])
  expect(names("copy tab")).toEqual([])
})
