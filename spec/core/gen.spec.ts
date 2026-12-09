// Generations: per-tab monotonic counters persisted across reloads.

import { describe, expect, it } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { generations, isShellView, slotOf } from "../../framework/core/runtime/gen.ts"
import type { View } from "../../framework/core/surface/index.ts"

const shellView: View = {
  title: "Shell",
  tabs: [
    { n: 1, at: "/notes", surface: "notes", title: "Notes" },
    { n: 2, at: "/tasks", surface: "tasks", title: "Tasks" },
  ],
}

const singleView: View = {
  title: "Notes",
  items: [],
}

describe("slotOf and isShellView", () => {
  it("recognises shell views and maps shell tab paths to their slot", () => {
    expect(isShellView(shellView)).toBe(true)
    expect(isShellView(singleView)).toBe(false)

    expect(slotOf(shellView, "/")).toBeUndefined()
    expect(slotOf(shellView, "/activity")).toBeUndefined()
    expect(slotOf(shellView, "/tabs/1")).toBe("/notes")
    expect(slotOf(shellView, "/tabs/1/items/3")).toBe("/notes")
    expect(slotOf(shellView, "/notes")).toBe("/notes")
    expect(slotOf(shellView, "/notes/items/3")).toBe("/notes")
    expect(slotOf(shellView, "/tasks")).toBe("/tasks")
    expect(slotOf(shellView, "/unknown")).toBeUndefined()
  })

  it("maps every path on a single-surface root to '/'", () => {
    expect(slotOf(singleView, "/")).toBe("/")
    expect(slotOf(singleView, "/items/1")).toBe("/")
  })
})

describe("generations", () => {
  it("starts every slot at 1, bumps monotonically, prunes closed slots, and persists on disk", () => {
    const dir = mkdtempSync(join(tmpdir(), "baba-gen-"))

    try {
      const store = generations(dir)

      expect(store.current("/notes")).toBe(1)
      expect(store.bump("/notes")).toBe(2)
      expect(store.bump("/notes")).toBe(3)
      expect(store.bump("/tasks")).toBe(2)
      expect(store.snapshot(shellView)).toEqual({ "/notes": 3, "/tasks": 2 })
      expect(store.snapshot(singleView)).toEqual({ "/": 1 })

      const reloaded = generations(dir)

      expect(reloaded.current("/notes")).toBe(3)
      expect(reloaded.current("/tasks")).toBe(2)
      expect(reloaded.current("/tabs/3")).toBe(1)

      reloaded.prune(["/notes"])
      expect(reloaded.snapshot({ tabs: [{ n: 1, at: "/notes", surface: "notes", title: "Notes" }] })).toEqual({ "/notes": 3 })

      const afterPrune = generations(dir)

      expect(afterPrune.snapshot({ tabs: [{ n: 1, at: "/notes", surface: "notes", title: "Notes" }] })).toEqual({ "/notes": 3 })
      expect(afterPrune.current("/tasks")).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
