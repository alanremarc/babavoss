// The Design Guide's 2-layer layout recipes: unique namespace/name keys, listed at /, and read in full at /:ns/:name.
import { expect, test } from "bun:test"
import { story } from "babavoss/core/index.ts"
import { keyOf, RECIPES } from "../src/recipes.ts"
import guide from "../src/surface.ts"

test("each layout recipe has a unique namespace/name key", () => {
  const keys = RECIPES.map(keyOf)

  expect(new Set(keys).size).toBe(keys.length)
})

test("the agent reads the 2-layer taxonomy at / and every recipe's anatomy and rules at /:ns/:name", () => {
  const { agent } = story(guide)
  const root = agent.sees("/") as { recipes: { at: string; ns: string; name: string; title: string }[] }

  expect(root.recipes.map((r) => r.at)).toEqual([
    "/frame/split",
    "/frame/canvas",
    "/frame/sheet",
    "/content/prose",
    "/content/list",
    "/content/split",
    "/content/stage",
    "/content/grid",
    "/sidebar/tree",
    "/sidebar/inspector",
    "/sidebar/list",
    "/toolbar/floating",
  ])

  for (const r of root.recipes) {
    const detail = agent.sees(r.at) as { at: string; title: string; parts: { name: string }[]; rules: string[] }

    expect(detail.title).toBe(r.title)
    expect(detail.parts.length).toBeGreaterThan(0)
    expect(detail.rules.length).toBeGreaterThan(0)
  }
  expect(agent.sees("/frame/missing")).toBeUndefined()
})
