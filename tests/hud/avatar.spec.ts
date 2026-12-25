// Tests the avatar of a session: always the same for an id, another one for another id, and never cut at the edge

import { describe, expect, it } from "bun:test"
import { AVATAR_OUTLINE, AVATAR_RADIUS, avatarShape } from "../../hud/core/avatar.ts"

const IDS = Array.from({ length: 1000 }, (_, index) => `46affc5fbb4a${index.toString(16).padStart(4, "0")}`)

describe("avatarShape", () => {
  it("follows from the id alone", () => {
    for (const id of IDS) expect(avatarShape(id)).toEqual(avatarShape(id))
  })

  it("has many shapes, so that the sessions of one list differ, also when their ids are close", () => {
    expect(new Set(IDS.map((id) => avatarShape(id).path + avatarShape(id).cut)).size).toBeGreaterThan(40)
    const lists = Array.from({ length: IDS.length / 10 }, (_, index) => IDS.slice(index * 10, index * 10 + 10))
    const looks = lists.map((list) => new Set(list.map((id) => JSON.stringify(avatarShape(id)))).size)
    expect(looks.reduce((sum, size) => sum + size, 0)).toBeGreaterThan(IDS.length * 0.98)
  })

  it("stays well inside its disc", () => {
    for (const { path } of IDS.map(avatarShape)) {
      for (const [, x, y] of path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) {
        expect(Math.hypot(Number(x), Number(y)) + AVATAR_OUTLINE / 2).toBeLessThan(AVATAR_RADIUS - 8)
      }
    }
  })
})
