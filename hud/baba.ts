// The framework of babas, imported as "voss". Every baba shares the copy that Voss serves.
import { createElement } from "react"
import { createRoot } from "react-dom/client"
import type { ReactNode } from "react"
import { voss } from "./adapters/baba.ts"
import { followAppearance } from "./ui/appearance.ts"
import { Hints } from "./ui/controls.tsx"
import { Safe } from "./ui/layout.tsx"

export * from "./adapters/baba.ts"
export * from "./core/when.ts"
export * from "./ui/screen.tsx"
export * from "./views/levels.tsx"
export * from "./ui/reader.tsx"
export * from "./ui/layout.tsx"
export * from "./ui/preview.tsx"
export * from "./ui/diff.tsx"
export * from "./ui/action.tsx"
export * from "./views/markdown.tsx"
export * from "./views/link.tsx"
export * from "./ui/bar-chart.tsx"
export * from "./ui/button.tsx"
export * from "./ui/select.tsx"
export * from "./ui/segmented.tsx"
export * from "./ui/switch.tsx"
export * from "./ui/input.tsx"
export * from "./ui/field.tsx"
export * from "./ui/collection.tsx"
export * from "./ui/dialog.tsx"
export * from "./views/form.tsx"
export * from "./ui/popover.tsx"
export { ActionMenu, Hint } from "./ui/controls.tsx"
export type { MenuAction } from "./ui/controls.tsx"
export * from "./ui/badge.tsx"
export * from "./ui/table.tsx"
export { Mark } from "./ui/mark.tsx"
export * from "./ui/cn.ts"
export type { BrowserSDK, Description, Frame, Patch } from "./contracts/sdk.ts"

/** Shows the baba once Voss is ready, in the palette of the desktop. */
export function mount(view: ReactNode) {
  followAppearance()
  const root = createRoot(document.getElementById("root")!)
  void voss.ready.then(() => root.render(createElement(Hints, null, createElement(Safe, null, view))))
}
