// The active entry stays under the avatar at every edge of the window.
import { expect, test } from "bun:test"
import { arrange, opensLeft, placeStack } from "../../hud/core/stack-place.ts"

const size = { room: 680, row: 28, gap: 1, padding: 4 }
/** The middle of the active entry as drawn. */
const center = (p: ReturnType<typeof placeStack>) => p.top + 4 + p.index * 29 + 14 - p.scroll

test("keeps the usual order where there is room for it", () => {
  const place = placeStack({ ...size, count: 5, index: 1, center: 300 })
  expect(place).toEqual({ index: 1, top: 253, height: 152, scroll: 0 })
  expect(center(place)).toBe(300)
})

test("moves only the active entry in a corner", () => {
  const bottom = placeStack({ ...size, count: 4, index: 0, center: 662 })
  expect([bottom.index, center(bottom), bottom.top + bottom.height]).toEqual([3, 662, 680])
  expect(arrange(["home", "a", "b", "c"], 0, bottom.index)).toEqual(["a", "b", "c", "home"])
  const top = placeStack({ ...size, count: 4, index: 2, center: 18 })
  expect([top.index, center(top), top.top]).toEqual([0, 18, 0])
  expect(arrange(["home", "a", "b", "c"], 2, top.index)).toEqual(["b", "home", "a", "c"])
})

test("scrolls a list taller than the window to the active entry", () => {
  for (const at of [18, 200, 340, 662]) {
    const place = placeStack({ ...size, count: 60, index: 30, center: at })
    expect(center(place)).toBe(at)
    expect(place.top).toBeGreaterThanOrEqual(-4)
    expect(place.top + place.height).toBeLessThanOrEqual(684)
    expect(place.scroll).toBe(60 * 29 - 1 + 8 - place.height)
  }
})

test("opens to the right unless only the left has room", () => {
  const left = (start: number, room: number) => opensLeft({ start, handle: 36, room, stack: 240 })
  expect([left(0, 1240), left(700, 1240), left(1000, 1240)]).toEqual([false, false, false])
  expect([left(1001, 1240), left(1204, 1240)]).toEqual([true, true])
  // Neither side has room, so the stack moves over as far as it must.
  expect(left(120, 280)).toBe(false)
})
