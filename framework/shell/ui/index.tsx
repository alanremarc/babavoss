// The shell's page, the default export: the whole page holding each surface's component in its tabs, plus the hooks a
// surface's page uses to reach its tab, live views, shell services, conventions, and door client.
export { Shell as default, type Registry } from "./shell.tsx"
export { TabProvider, matchRoute, useTab, useLive, useShell, useConventions, type CallOptions, type TabContext, type ShellServices } from "./tab.tsx"
export { mountSurface } from "./surface-app.tsx"
export type { Conventions } from "../src/conventions.ts"
export type { NotificationInput, NotificationItem, NotificationTone } from "./notifications.ts"
export type { ConfirmOptions, CustomModalOptions } from "./modals.ts"
export { read, call, changes, type Answer, type CallEvent, type Change, type Health } from "./client.ts"
