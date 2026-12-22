// Unit tests for workspace addresses and the picker's rows

import { describe, expect, it } from "bun:test"
import type { ApiProjectSummary } from "../../sdk/contracts/index.ts"
import { folderQuery, isPathQuery, placeOf, placeParts, placeRows, workspacePath } from "../../frontend/workspaces.ts"

function project(name: string, more: Partial<ApiProjectSummary> = {}): ApiProjectSummary {
  return {
    slug: name,
    name,
    path: `/work/${name}`,
    addedAt: "",
    lastSeenAt: "",
    exists: true,
    skillCount: 0,
    openTasks: 0,
    savedTasks: 0,
    ...more,
  }
}

const worktree = (name: string, repo: string, branch: string) =>
  project(name, { isWorktree: true, repoRoot: `/work/${repo}`, branch })

const rowsOf = (projects: readonly ApiProjectSummary[], query?: string) =>
  placeRows(projects, query).map(({ place, nested }) => {
    const { name, branch } = placeParts(place)

    return nested ? `- ${branch}` : [name, branch].filter(Boolean).join(" / ")
  })

describe("workspace addresses", () => {
  it("puts the workspace first and nothing before it", () => {
    expect(workspacePath("shop")).toBe("/shop")
    expect(workspacePath("shop", "/tasks/review-1")).toBe("/shop/tasks/review-1")
  })

  it("reads the place back", () => {
    for (const place of ["/", "/audit", "/skills/review/settings"]) {
      expect(placeOf("shop", workspacePath("shop", place))).toBe(place)
    }
    expect(placeOf("shop", "/shop/")).toBe("/")
    expect(placeOf("shop", "/shop-two/audit")).toBe("/")
  })
})

describe("picker rows", () => {
  const PROJECTS = [
    worktree("t3-1", "shop", "fix-cart"),
    project("money"),
    project("shop"),
    worktree("t3-2", "gone", "try"),
    project("vlad", { displayPath: "~" }),
  ]

  it("nests a worktree under its repository, and names it in full when the repository is not listed", () => {
    expect(rowsOf(PROJECTS)).toEqual(["gone / try", "home", "money", "shop", "- fix-cart"])
  })

  it("keeps only matches, so Enter opens what was typed", () => {
    expect(rowsOf(PROJECTS, "cart")).toEqual(["shop / fix-cart"])
    expect(rowsOf(PROJECTS, "shop")).toEqual(["shop", "- fix-cart"])
    expect(rowsOf(PROJECTS, "nope")).toEqual([])
  })

  it("keeps every workspace in its place, whatever was used last", () => {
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
