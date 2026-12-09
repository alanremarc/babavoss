// Design Guide: screen layout recipes for Baba Voss surfaces. Pure read-only views backed by recipes.ts — `/` lists
// all recipes by group, and `/:id` returns one recipe's anatomy and rules.
import { surface, view } from "babavoss/core/index.ts"
import { RECIPES, type Recipe } from "./recipes.ts"

type Model = Record<string, never>

const summary = (r: Recipe) => ({ at: `/${r.id}`, group: r.group, title: r.title, summary: r.summary, usedIn: [...r.usedIn] })

const pages = view<Model, never>([], {
  "/": () => ({
    title: "Design Guide",
    recipes: RECIPES.map(summary),
  }),
  "/:id": (_, { id }) => {
    const recipe = RECIPES.find((r) => r.id === id)

    return (
      recipe && {
        ...summary(recipe),
        parts: recipe.parts.map((p) => ({ ...p })),
        rules: [...recipe.rules],
      }
    )
  },
})

export default surface<Model, never, never>({
  description: "Screen layout recipes for Baba Voss surfaces, with live interactive previews and structure rules. Use when designing or reviewing a surface layout.",
  init: () => ({}),
  update: (m) => ({ model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => {
    throw new Error("the guide runs no commands")
  },
})
