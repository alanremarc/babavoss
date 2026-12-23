// Unit tests for home addresses, the names of homes, and what counts as a path

import { describe, expect, it } from "bun:test"
import { homeOfUrl, homePath, isPathQuery, placeLabel, placeOf, placeParts } from "../../frontend/core/homes.ts"

describe("home addresses", () => {
  it("puts the home first and nothing before it", () => {
    expect(homePath("shop")).toBe("/shop")
    expect(homePath("shop", "/babas/review-1")).toBe("/shop/babas/review-1")
  })

  it("reads the place back", () => {
    for (const place of ["/", "/audit", "/skills/review/settings"]) {
      expect(placeOf("shop", homePath("shop", place))).toBe(place)
    }
    expect(placeOf("shop", "/shop/")).toBe("/")
    expect(placeOf("shop", "/shop-two/audit")).toBe("/")
  })

  it("names the home an address leads into", () => {
    expect(homeOfUrl("http://localhost:7777/shop/babas/notes-1")).toBe("shop")
    expect(homeOfUrl("/my%20shop/audit")).toBe("my shop")
    expect(homeOfUrl("http://localhost:7777/")).toBeNull()
  })
})

describe("the name of a home", () => {
  const main = { name: "shop", path: "/work/shop", repoRoot: "/work/shop", branch: "main" }
  const worktree = { name: "t3-1", path: "/trees/t3-1", isWorktree: true, repoRoot: "/work/shop", branch: "fix-cart" }

  it("is the repository's for a worktree, with the branch it is on", () => {
    expect(placeParts(worktree)).toEqual({ name: "shop", branch: "fix-cart" })
    expect(placeParts(main)).toEqual({ name: "shop", branch: "main" })
    expect(placeLabel(worktree)).toBe("shop / fix-cart")
    expect(placeLabel(main)).toBe("shop")
  })

  it("says no branch without git, nor for the person's own folder", () => {
    expect(placeParts({ name: "notes", path: "/work/notes" })).toEqual({ name: "notes" })
    expect(placeParts({ name: "vlad", path: "/home/vlad", displayPath: "~" })).toEqual({ name: "home" })
  })
})

it("tells a path from a search", () => {
  expect(["~", "~/Work", "/tmp", " /tmp"].every(isPathQuery)).toBe(true)
  expect(["shop", "fix/cart", ".config", "~x", ""].some(isPathQuery)).toBe(false)
})
