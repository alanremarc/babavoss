// The tools of this package, as the baba calls them.
import { client } from "voss"
import type skill from "../../tools/index.ts"

export const tools = client<typeof skill>()
