// How wide the panels beside the work are and whether they are shown, as the person left them.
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

/** Reads them before the first picture, so that nothing moves after it. */
export async function restorePanels() {
  await Promise.all(
    names.map(async (name) => {
      try {
        panels[name] = { ...panels[name], ...(await voss.storage.get<Partial<PanelState>>("voss." + name)) }
      } catch {
        // The usual width does as well.
      }
    })
  )
}
export const panelState = (name: PanelName) => panels[name]
export function keepPanel(name: PanelName, next: PanelState) {
  panels[name] = next
  void voss.storage.set("voss." + name, next).catch(() => {})
}
