// What the person opened and closed in each tree, so that it is the same after its part left the screen or the page was
// loaded again.

export type Folds = ReadonlyMap<string, boolean>
const folds = new Map<string, Folds>()
let save: ((all: Record<string, [string, boolean][]>) => void) | undefined
/** A tree of a large project can have thousands, and the latest ones matter. */
const MOST = 400

export const foldsOf = (tree: string): Folds => folds.get(tree) ?? new Map()
export function keepFolds(tree: string, next: Folds) {
  folds.set(tree, next)
  save?.(Object.fromEntries([...folds].map(([id, all]) => [id, [...all].slice(-MOST)])))
}
/** Takes those of an earlier page, and tells `onChange` of every new one. */
export function restoreFolds(all: Record<string, [string, boolean][]> | null, onChange: typeof save) {
  for (const [id, of] of Object.entries(all ?? {})) folds.set(id, new Map(of))
  save = onChange
}
