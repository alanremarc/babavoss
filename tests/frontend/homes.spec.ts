// Unit tests for home addresses and the rows of homes

import { describe, expect, it } from "bun:test"
import type { ApiHomeSummary } from "../../sdk/contracts/index.ts"
import { folderQuery, homeOfUrl, isPathQuery, placeOf, placeParts, placeRows, homePath } from "../../frontend/homes.ts"

function home(name: string, more: Partial<ApiHomeSummary> = {}): ApiHomeSummary {
  return {
    slug: name,
    name,
    path: `/work/${name}`,
    addedAt: "",
    lastSeenAt: "",
    exists: true,
    skillCount: 0,
    openBabas: 0,
    savedBabas: 0,
    ...more,
  }
}

const worktree = (name: string, repo: string, branch: string) =>
  home(name, { isWorktree: true, repoRoot: `/work/${repo}`, branch })

const rowsOf = (homes: readonly ApiHomeSummary[], query?: string) =>
  placeRows(homes, query).map(({ place, nested }) => {
    const { name, branch } = placeParts(place)

    return nested ? `- ${branch}` : [name, branch].filter(Boolean).join(" / ")
  })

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

describe("rows of homes", () => {
  const PROJECTS = [
    worktree("t3-1", "shop", "fix-cart"),
    home("money"),
    home("shop"),
    worktree("t3-2", "gone", "try"),
    home("vlad", { displayPath: "~" }),
  ]

  it("nests a worktree under its repository, and names it in full when the repository is not listed", () => {
    expect(rowsOf(PROJECTS)).toEqual(["gone / try", "home", "money", "shop", "- fix-cart"])
  })

  it("keeps only matches, so Enter opens what was typed", () => {
    expect(rowsOf(PROJECTS, "cart")).toEqual(["shop / fix-cart"])
    expect(rowsOf(PROJECTS, "shop")).toEqual(["shop", "- fix-cart"])
    expect(rowsOf(PROJECTS, "nope")).toEqual([])
  })

  it("keeps every home in its place, whatever was used last", () => {
    expect(rowsOf([...PROJECTS].reverse())).toEqual(rowsOf(PROJECTS))
  })
})

describe("folder paths in the field", () => {
  it("tells a path from a search", () => {
    expect(["~", "~/Work", "/tmp", "./x", "../x"].every(isPathQuery)).toBe(true)
    expect(["shop", "fix/cart", ".config", ""].some(isPathQuery)).toBe(false)
  })

  it("shortens the home folder and lists what is inside", () => {
    expect(folderQuery("/home/vlad/Work", "/home/vlad")).toBe("~/Work/")
    expect(folderQuery("/home/vlad", "/home/vlad")).toBe("~/")
    expect(folderQuery("/home/vladimir", "/home/vlad")).toBe("/home/vladimir/")
    expect(folderQuery("/", "/home/vlad")).toBe("/")
  })
})
