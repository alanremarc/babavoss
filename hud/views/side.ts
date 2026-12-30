// How wide the side of this baba is and whether it is shown, as the person left it.
import { voss } from "../adapters/baba.ts"

export interface SideState {
  width: number
  hidden: boolean
}
export const [SIDE_MIN, SIDE_MAX] = [200, 520]
const KEY = "voss.side"
let state: SideState = { width: 288, hidden: false }

/** Reads it before the first picture, so that nothing moves after it. */
export async function restoreSide() {
  try {
    state = { ...state, ...(await voss.storage.get<Partial<SideState>>(KEY)) }
  } catch {
    // The usual width does as well.
  }
}
export const sideState = () => state
export function keepSide(next: SideState) {
  state = next
  void voss.storage.set(KEY, next).catch(() => {})
}
