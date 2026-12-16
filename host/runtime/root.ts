// A root is a definition: its identity, where its state lives, its baba, and the ui that shows it.
// Every root has all of them; whatever works with a root assumes both a baba and a ui, so a definition without them fails here.
import type { Ui } from "./door.ts"
import type { Ports } from "../../core/baba/run.ts"
import type { AnyBaba } from "../../core/baba/baba.ts"

export type RootDefinition = {
  name: string
  baba: AnyBaba
  /** The page: a directory with index.html and assets served under /_/, or a hosting that serves them. */
  ui: Ui
  /** The paths whose views the page at a path needs first: given with its html, read as the person (door.ts). */
  boot?: (path: string) => string[]
  /** How the baba's model is kept in the root's state directory: one file, model.json, where it says nothing (state.ts). */
  keep?: (dir: string) => Pick<Ports<unknown>, "load" | "save">
}

export const defineRoot = (definition: RootDefinition): RootDefinition => {
  const missing = (["baba", "ui"] as const).filter((part) => !definition[part])

  if (missing.length) throw new Error(`root ${definition.name || "(unnamed)"} has no ${missing.join(" and no ")}: every root has a baba and a ui`)

  return definition
}
