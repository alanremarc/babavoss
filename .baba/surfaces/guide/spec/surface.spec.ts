// The Design Guide's screen recipes: unique ids, listed at /, and read in full at /:id.
import { expect, test } from "bun:test"
import { story } from "babavoss/core/index.ts"
import { RECIPES } from "../src/recipes.ts"
import guide from "../src/surface.ts"

test("each screen recipe has a unique id", () => {
  const ids = RECIPES.map((r) => r.id)

  expect(new Set(ids).size).toBe(ids.length)
})

test("the agent reads the recipe list at / and each recipe's anatomy and rules at /:id", () => {
  const { agent } = story(guide)
  const root = agent.sees("/") as { recipes: { at: string; title: string; usedIn: string[] }[] }

  expect(root.recipes.map((r) => r.at)).toEqual(["/sidebar-content"])
  expect(root.recipes[0]!.usedIn).toEqual(["Canvas", "Settings", "Guide"])

  const detail = agent.sees("/sidebar-content") as { at: string; title: string; parts: { name: string }[]; rules: string[] }

  expect(detail.title).toBe("Sidebar & Content")
  expect(detail.parts.length).toBeGreaterThan(0)
  expect(detail.rules.length).toBeGreaterThan(0)
  expect(agent.sees("/no-such-recipe")).toBeUndefined()
})
