// Build-time imports for conventional babas. The only host interface is the injected browser SDK.
import { createElement } from "react"
import { Hints } from "./ui/controls.tsx"
import { createRoot } from "react-dom/client"
import type { ReactNode } from "react"
import { followAppearance } from "./ui/appearance.ts"
import { voss } from "./adapters/baba.ts"
export * from "./adapters/baba.ts"
export * from "./ui/workspace.tsx"
export * from "./ui/button.tsx"
export * from "./ui/controls.tsx"
export * from "./ui/input.tsx"
export * from "./ui/dialog.tsx"
export * from "./ui/segmented.tsx"
export * from "./ui/cn.ts"
export type { BrowserSDK, Description, Frame, Patch } from "./contracts/sdk.ts"

export function mount(view: ReactNode) {
  followAppearance()
  const root = createRoot(document.getElementById("root")!)
  void voss.ready.then(() => root.render(createElement(Hints, null, view)))
}

export * from "./core/when.ts"
export * from "./ui/mark.tsx"
export * from "./ui/badge.tsx"
export * from "./ui/reader.tsx"
export * from "./ui/popover.tsx"
export * from "./ui/chart.tsx"
export * from "./ui/screen.tsx"
export * from "./ui/sheet.tsx"
export * from "./ui/table.tsx"
export * from "./ui/scroll-fade.ts"
