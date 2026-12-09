// Design Guide: 2-layer composable layout recipes (`frame/*`, `content/*`, `sidebar/*`, `toolbar/*`). Pure read-only
// views backed by recipes.ts — `/` lists every recipe by namespace, and `/:ns/:name` returns its anatomy and rules.
import { surface, view } from "babavoss/core/index.ts"
import { keyOf, NAMESPACES, RECIPES, type Recipe } from "./recipes.ts"

type Model = Record<string, never>

const summary = (r: Recipe) => ({
  at: `/${keyOf(r)}`,
  ns: r.ns,
  name: r.name,
  layer: r.layer,
  symbol: r.symbol,
  title: r.title,
  summary: r.summary,
  ...(r.fills && { fills: r.fills }),
  usedIn: [...r.usedIn],
})

const pages = view<Model, never>([], {
  "/": () => ({
    title: "Design Guide",
    namespaces: NAMESPACES.map((n) => ({ ...n })),
    recipes: RECIPES.map(summary),
  }),
  "/:ns/:name": (_, { ns, name }) => {
    const recipe = RECIPES.find((r) => r.ns === ns && r.name === name)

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
  description: "2-layer composable layout recipes (frame/*, content/*, sidebar/*, toolbar/*) with live interactive previews and structure rules. Use when designing or reviewing a surface layout.",
  init: () => ({}),
  update: (m) => ({ model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => {
    throw new Error("the guide runs no commands")
  },
})
