// How wide the panels beside the work are, whether they are shown, and which bars are folded, as the person left them.
import { voss } from "../adapters/baba.ts"

export interface PanelState {
  width: number
  hidden: boolean
}
export type PanelName = "side" | "inspector"
export const [PANEL_MIN, PANEL_USUAL, PANEL_MAX] = [200, 288, 520]
const panels: Record<PanelName, PanelState> = {
  side: { width: PANEL_USUAL, hidden: false },
  inspector: { width: PANEL_USUAL, hidden: false },
}
const names: readonly PanelName[] = ["side", "inspector"]
/** The parts of a page with a bar of their own, and whether the person folded it away. */
export type ScopeName = "side" | "work" | "inspector"
let folded: Partial<Record<ScopeName, boolean>> = {}

/** Reads them before the first picture, so that nothing moves after it. */
export async function restorePanels() {
  await Promise.all([
    voss.storage.get<typeof folded>("voss.bars").then(
      (kept) => (folded = { ...kept }),
      () => {}
    ),
    ...names.map(async (name) => {
      try {
        panels[name] = { ...panels[name], ...(await voss.storage.get<Partial<PanelState>>("voss." + name)) }
      } catch {
        // The usual width does as well.
      }
    }),
  ])
}
let saved = Promise.resolve()
/** One write at a time, because writes sent together can land in any order and the last choice has to stay. */
function keep(name: string, value: unknown) {
  saved = saved.then(() => voss.storage.set(name, value)).catch(() => {})
}
export const panelState = (name: PanelName) => panels[name]
export function keepPanel(name: PanelName, next: PanelState) {
  panels[name] = next
  keep("voss." + name, next)
}
export const barFolded = (name: ScopeName) => !!folded[name]
export function keepBar(name: ScopeName, next: boolean) {
  folded = { ...folded, [name]: next }
  keep("voss.bars", folded)
}
