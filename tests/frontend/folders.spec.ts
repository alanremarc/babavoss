// Unit tests for the names of folders, and what counts as a path

import { describe, expect, it } from "bun:test"
import { folderAt, folderLabel, folderParts, isPathQuery } from "../../frontend/core/folders.ts"

describe("the name of a folder", () => {
  const main = { name: "shop", path: "/work/shop", displayPath: "~/shop", repoRoot: "/work/shop", branch: "main" }
  const worktree = { name: "t3-1", path: "/trees/t3-1", displayPath: "/trees/t3-1", isWorktree: true, repoRoot: "/work/shop", branch: "fix-cart" }

  it("is the repository's for a worktree, with the branch it is on", () => {
    expect(folderParts(worktree)).toEqual({ name: "shop", branch: "fix-cart" })
    expect(folderParts(main)).toEqual({ name: "shop", branch: "main" })
    expect(folderLabel(worktree)).toBe("shop / fix-cart")
    expect(folderLabel(main)).toBe("shop")
  })

  it("says no branch without git, and writes the person's own folder short", () => {
    expect(folderParts({ name: "notes", path: "/work/notes", displayPath: "~/notes" })).toEqual({ name: "notes" })
    expect(folderParts({ name: "vlad", path: "/home/vlad", displayPath: "~" })).toEqual({ name: "~" })
  })

  it("is the end of its path until the voss told of it", () => {
    expect(folderAt([main, worktree], "/trees/t3-1")).toBe(worktree)
    expect(folderAt([main], "/work/new")).toEqual({ name: "new", path: "/work/new", displayPath: "/work/new" })
  })
})

it("tells a path from a search", () => {
  expect(["~", "~/Work", "/tmp", " /tmp"].every(isPathQuery)).toBe(true)
  expect(["shop", "fix/cart", ".config", "~x", ""].some(isPathQuery)).toBe(false)
})
