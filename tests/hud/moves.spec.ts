// A key that counts from the open object waits until the last change is drawn.
import { expect, test } from "bun:test"
import { move, moving, still } from "../../hud/core/moves.ts"

test("waits for a change to be drawn, and for one that comes meanwhile", async () => {
  const said: string[] = []
  const change = (name: string, then?: () => void) =>
    move(Promise.resolve(), async () => {
      await Promise.resolve()
      said.push(name)
      then?.()
    })
  change("first", () => change("second"))
  await still()
  expect(said).toEqual(["first", "second"])
  expect(moving()).toBeUndefined()
})
test("goes on after a change that was refused", async () => {
  const refused = Promise.reject(Error("no"))
  move(refused, async () => {})
  moving()!.catch(() => {})
  await still()
  expect(moving()).toBeUndefined()
})
