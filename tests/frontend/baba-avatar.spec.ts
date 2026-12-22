// Unit specs for baba avatars: stable per baba, distinct between babas, mirrored, and inside the circle

import { describe, expect, test } from "bun:test"
import { AVATAR_RADIUS, avatarShape } from "../../frontend/baba-avatar.tsx"

const IDS = Array.from({ length: 300 }, (_, i) => `review-${(i * 7919).toString(16).padStart(8, "0")}`)

describe("baba avatar", () => {
  test("the same baba always gets the same avatar", () => {
    for (const id of IDS) {
      expect(avatarShape(id)).toEqual(avatarShape(id))
    }
  })

  test("babas of one skill rarely look alike", () => {
    const looks = new Set(IDS.map((id) => JSON.stringify([avatarShape(id).hue, avatarShape(id).dots])))
    expect(looks.size).toBeGreaterThan(IDS.length * 0.8)
  })

  test("every circle has its mirror image and stays inside the avatar", () => {
    for (const id of IDS) {
      const { dots } = avatarShape(id)
      for (const dot of dots) {
        expect(Math.hypot(dot.x, dot.y) + dot.r).toBeLessThan(AVATAR_RADIUS)
        expect(
          dots.some((o) => Math.abs(o.x + dot.x) < 1e-6 && Math.abs(o.y - dot.y) < 1e-6 && o.r === dot.r && o.tone === dot.tone),
        ).toBe(true)
      }
    }
  })
})
