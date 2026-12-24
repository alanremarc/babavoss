// Spec for HUD routes: parsing, formatting, and the way back

import { describe, expect, it } from "bun:test"
import { formatRoute, parseRoute } from "../../hud/core/routes.ts"
import type { HudRoute } from "../../hud/core/routes.ts"

describe("routes", () => {
  const pairs: readonly (readonly [string, HudRoute])[] = [
    ["/", { kind: "home" }],
    ["/-/settings", { kind: "settings" }],
    ["/-/audit", { kind: "audit" }],
    ["/-/audit?sessionId=id-1&skill=canvas", { kind: "audit", sessionId: "id-1", skill: "canvas" }],
    ["/-/audit?skill=canvas", { kind: "audit", skill: "canvas" }],
    ["/kizi", { kind: "session", name: "kizi" }],
  ]

  for (const [path, route] of pairs) {
    it(`reads and writes ${path}`, () => {
      expect(parseRoute(path)).toEqual(route)
      expect(formatRoute(route)).toBe(path)
    })
  }

  it("ignores a trailing slash, a hash, and foreign query fields", () => {
    expect(parseRoute("/kizi/?a=1#top")).toEqual({ kind: "session", name: "kizi" })
    expect(parseRoute("/-/audit/?sessionId=&x=1")).toEqual({ kind: "audit" })
  })

  it("leads home from a path that names no view", () => {
    for (const path of ["", "/-/", "/-", "/-/tools", "/-/audit/more", "/a/b", "/%E0%A4%A"]) {
      expect(parseRoute(path)).toEqual({ kind: "home" })
    }
  })
})
