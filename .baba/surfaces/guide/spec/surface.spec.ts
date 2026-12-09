// The Design Guide's interactive 2-level Layout Composer: switching frames, filling slots, refusing invalid slot
// layouts, and reading the full catalogue with Good at / Bad at / Contract for every layout.
import { expect, test } from "bun:test"
import { story } from "babavoss/core/index.ts"
import { CONTENT_LAYOUTS, FRAMES, SIDEBAR_LAYOUTS } from "../src/recipes.ts"
import guide from "../src/surface.ts"

test("starts on frame/split with sidebar/tree + header/bar + content/prose and composes live across both levels", async () => {
  const { agent, person } = story(guide)
  const initial = agent.sees("/") as { formula: string; frame: string; slots: Record<string, string> }

  expect(initial.frame).toBe("split")
  expect(initial.formula).toBe("frame/split = sidebar/tree + header/bar + content/prose")
  expect(initial.slots).toEqual({ sidebar: "sidebar/tree", header: "header/bar", content: "content/prose" })

  // Pick a different content layout and sidebar layout on Layer 2.
  expect((await person.call("/", "set_slot", { slot: "content", layout: "split" })).outcome).toBe("written")
  expect((await person.call("/", "set_slot", { slot: "sidebar", layout: "list" })).outcome).toBe("written")
  expect((agent.sees("/") as { formula: string }).formula).toBe("frame/split = sidebar/list + header/bar + content/split")

  // Switch Layer 1 to frame/canvas and inspect its slots.
  expect((await agent.call("/", "set_frame", { frame: "canvas" })).outcome).toBe("written")
  expect((agent.sees("/") as { formula: string; slots: Record<string, string> }).slots).toEqual({
    stage: "content/stage",
    panel: "sidebar/list",
    toolbar: "toolbar/floating",
  })

  // Switch Layer 1 to frame/sheet: sidebar slot is not offered and is refused.
  expect((await person.call("/", "set_frame", { frame: "sheet" })).outcome).toBe("written")
  expect((await person.call("/", "set_slot", { slot: "sidebar", layout: "tree" })).outcome).toBe("refused")
  expect((await person.call("/", "set_slot", { slot: "content", layout: "grid" })).outcome).toBe("written")
  expect((agent.sees("/") as { formula: string }).formula).toBe("frame/sheet = header/bar + content/grid")
})

test("exposes Good at, Bad at, and Contract for every Level 1 and Level 2 layout at /catalogue", () => {
  const { agent } = story(guide)
  const cat = agent.sees("/catalogue") as {
    frames: { id: string; goodAt: string; badAt: string; contract: string }[]
    sidebar: { id: string; goodAt: string; badAt: string; contract: string }[]
    content: { id: string; goodAt: string; badAt: string; contract: string }[]
  }

  expect(cat.frames.map((f) => f.id)).toEqual(FRAMES.map((f) => f.id))
  expect(cat.sidebar.map((s) => s.id)).toEqual(SIDEBAR_LAYOUTS.map((s) => s.id))
  expect(cat.content.map((c) => c.id)).toEqual(CONTENT_LAYOUTS.map((c) => c.id))
  for (const item of [...cat.frames, ...cat.sidebar, ...cat.content]) {
    expect(item.goodAt.length).toBeGreaterThan(10)
    expect(item.badAt.length).toBeGreaterThan(10)
    expect(item.contract.length).toBeGreaterThan(10)
  }
})
