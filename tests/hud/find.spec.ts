// Words found in a text, and keys as they are written.
import { expect, test } from "bun:test"
import { cutParts } from "../../hud/core/colors.ts"
import { MOST_HITS, findIn } from "../../hud/core/find.ts"
import { keyName, presses } from "../../hud/core/presses.ts"

test("words are found as they are written, in any case unless asked", () => {
  const lines = ["const a = (b)", "Const c = İ(b)"]
  expect(findIn(lines, "const")).toEqual([
    { line: 0, from: 0, to: 5 },
    { line: 1, from: 0, to: 5 },
  ])
  expect(findIn(lines, "const", true)).toHaveLength(1)
  expect(findIn(lines, "(b)")).toEqual([
    { line: 0, from: 10, to: 13 },
    { line: 1, from: 11, to: 14 },
  ])
  expect(findIn(lines, "")).toEqual([])
  expect(findIn(["a-b/c"], "-b/")).toHaveLength(1)
  expect(findIn(["a".repeat(MOST_HITS + 5)], "a")).toHaveLength(MOST_HITS)
})

test("a line is cut without losing its colors", () => {
  const parts = [{ text: "const ", color: "keyword" as const }, { text: "ab" }]
  expect(cutParts(parts, 3, 7)).toEqual([{ text: "st ", color: "keyword" }, { text: "a" }])
})

const press = (key: string, more: object = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...more,
})

test("a key is the one that is written", () => {
  expect(presses("mod+f", press("f", { ctrlKey: true }))).toBe(true)
  expect(presses("mod+f", press("f", { metaKey: true }))).toBe(true)
  expect(presses("mod+f", press("f"))).toBe(false)
  expect(presses("j", press("j", { ctrlKey: true }))).toBe(false)
  expect(presses("j", press("J", { shiftKey: true }))).toBe(false)
  expect(presses("shift+j", press("J", { shiftKey: true }))).toBe(true)
  // Some keyboards need Shift for a sign.
  expect(presses("?", press("?", { shiftKey: true }))).toBe(true)
  expect(presses("[", press("["))).toBe(true)
  expect(presses("mod++", press("+", { ctrlKey: true }))).toBe(true)
  expect(presses("alt+z", press("ż", { altKey: true, code: "KeyZ" }))).toBe(true)
})

test("the space bar has a name", () => {
  expect(presses("space", press(" "))).toBe(true)
  expect(presses("space", press(" ", { ctrlKey: true }))).toBe(false)
})
test("a combination is told as it is written on the keyboard", () => {
  expect(
    ["mod+shift+p", "k", "space", "mod+enter", "mod++", "+", "escape", "arrowleft"].map((key) => keyName(key))
  ).toEqual(["Ctrl Shift P", "K", "Space", "Ctrl ↵", "Ctrl +", "+", "Esc", "←"])
  expect(keyName("mod+alt+b", true)).toBe("⌘⌥B")
})
