// Pure Surface Page SDK: hooks, tab provider, door client, and mountSurface for skill surface pages.
// Decoupled from the Host chrome so surface bundles never pull in <Shell />, EditMode, LayoutCatalog, Settings, or Rail.
export { TabProvider, matchRoute, useTab, useLive, useShell, useConventions, type CallOptions, type TabContext, type ShellServices } from "./tab.tsx"
export type { Act } from "./act.ts"
export { mountSurface } from "./surface-app.tsx"
export type { Conventions } from "./conventions.ts"
export type { NotificationInput, NotificationItem, NotificationTone } from "./notifications.ts"
export type { ConfirmOptions } from "./modals.ts"
export { read, call, changes, type Answer, type CallEvent, type Change, type Health } from "./client.ts"
