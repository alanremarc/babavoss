// When the person last had each baba in view, in whichever tab: kept by the browser for every home of the voss

const KEY = "studio.used"
/** Older ones are forgotten beyond this many. */
const KEPT = 200

function read(): Readonly<Record<string, number>> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown

    return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** A look at the notes as they are now. */
export function readUsed(): (babaId: string) => number {
  const used = read()

  return (babaId) => Number(used[babaId]) || 0
}

/** Without storage, babas are only ordered by their last change. */
export function noteUsed(babaId: string): void {
  try {
    const kept = Object.entries({ ...read(), [babaId]: Date.now() }).sort(([, a], [, b]) => b - a).slice(0, KEPT)
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Nothing else depends on it
  }
}
