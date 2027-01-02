// The framework of babas, imported as "voss". Every baba shares the copy that Voss serves.
import { createElement } from "react"
import { createRoot } from "react-dom/client"
import type { ReactNode } from "react"
import { voss } from "./adapters/baba.ts"
import { restoreTrees } from "./views/folds.ts"
import { restorePanels } from "./views/panels.ts"
import { ActionSearch } from "./ui/action-search.tsx"
import { followAppearance } from "./ui/appearance.ts"
import { followScrollbars } from "./ui/scrollbars.ts"
import { Hints } from "./ui/controls.tsx"
import { Safe } from "./ui/layout.tsx"
import { leavePanels } from "./ui/leave.ts"
import { runNames } from "./ui/run-names.ts"
import { Corner } from "./ui/notices.tsx"
import { Asking } from "./ui/perform.tsx"

export * from "./adapters/baba.ts"
export * from "./core/when.ts"
export type { Read } from "./ui/reads.tsx"
export { Facts, Row, Rows } from "./ui/rows.tsx"
export type { RowColumn } from "./core/columns.ts"
export * from "./ui/progress.tsx"
export * from "./ui/jobs.tsx"
export type { RowProps } from "./ui/rows.tsx"
export * from "./views/layouts/column.tsx"
export * from "./views/layouts/split.tsx"
export * from "./views/layouts/studio.tsx"
export * from "./ui/layouts/side.tsx"
export * from "./ui/layouts/work.tsx"
export * from "./ui/layouts/inspector.tsx"
export * from "./ui/layouts/dock.tsx"
export * from "./ui/layouts/custom.tsx"
export * from "./ui/timeline.tsx"
export type { DotMark } from "./ui/dot.tsx"
export * from "./ui/jump-list.tsx"
export * from "./ui/layout.tsx"
export * from "./ui/preview.tsx"
export * from "./ui/diff.tsx"
export * from "./ui/source.tsx"
export * from "./ui/file-tabs.tsx"
export * from "./ui/keys.ts"
export { useActions } from "./ui/actions.ts"
export { notify, Notice } from "./ui/notices.tsx"
export type { Told } from "./ui/notices.tsx"
export type { UnsavedOf } from "./ui/unsaved.tsx"
export * from "./ui/settings.tsx"
export * from "./ui/copy.ts"
export * from "./ui/page.tsx"
export * from "./ui/action.tsx"
export * from "./views/markdown.tsx"
export * from "./views/link.tsx"
export * from "./ui/bar-chart.tsx"
export * from "./ui/diagram.tsx"
export * from "./ui/button.tsx"
export * from "./ui/select.tsx"
export * from "./ui/segmented.tsx"
export * from "./ui/switch.tsx"
export * from "./ui/slider.tsx"
export * from "./ui/input.tsx"
export * from "./ui/field.tsx"
export * from "./ui/collection.tsx"
export * from "./ui/dialog.tsx"
export * from "./views/form.tsx"
export * from "./ui/popover.tsx"
export { Hint } from "./ui/controls.tsx"
export { ActionMenu, Menu } from "./ui/menu.tsx"
export type { Icon, MenuAction } from "./ui/menu.tsx"
export * from "./ui/toolbar.tsx"
export * from "./ui/tree.tsx"
export * from "./ui/file-icon.tsx"
export type { FoldIcon, IconLook, IconMotion } from "./ui/fold-icon.tsx"
export * from "./ui/badge.tsx"
export { Mark } from "./ui/mark.tsx"
export { usePalette } from "./ui/appearance.ts"
export * from "./ui/cn.ts"
export type { BrowserSDK, Description, Frame, Patch } from "./contracts/sdk.ts"

const page = [
  createElement(Asking, { key: "asking" }),
  createElement(ActionSearch, { key: "actions" }),
  createElement(Corner, { key: "corner", className: "fixed inset-x-0 bottom-0 p-2.5 max-[720px]:pl-14" }),
]
/** Shows the baba once Voss is ready, in the palette of the desktop. */
export function mount(view: ReactNode) {
  followAppearance()
  followScrollbars()
  leavePanels()
  runNames()
  const root = createRoot(document.getElementById("root")!)
  void voss.ready
    .then(() => Promise.all([restorePanels(), restoreTrees()]))
    .then(() => root.render(createElement(Hints, null, createElement(Safe, null, view), page)))
}
