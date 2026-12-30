// Keeps what is open in the trees of a baba with its other settings.
import { voss } from "../adapters/baba.ts"
import { restoreFolds } from "../ui/folds.ts"

const name = "voss.folds"
/** Reads them before the first picture, so that no tree opens after it. */
export async function restoreTrees() {
  type All = Parameters<typeof restoreFolds>[0]
  const all = await voss.storage.get<NonNullable<All>>(name).catch(() => null)
  restoreFolds(all, (next) => void voss.storage.set(name, next).catch(() => {}))
}
