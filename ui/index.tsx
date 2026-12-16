// Pure Surface Page SDK (`babavoss/ui`): hooks, tab provider, door client, actor identicons, and `mountSurface` for skill surface pages.
// Decoupled from the Host chrome so surface bundles never pull in <Shell />, EditMode, LayoutCatalog, Settings, or Rail.
//
// Core exports:
// - `useLive<T>(path)`: Suspense-backed live view `{ view?, error? }` below this tab; holds the previous view across route changes (no initial spinner).
// - `useTab()`: `{ address, surface, route, active, navigate, read, call(path, handle, args, { quiet? }), live }`;
//   `call()` auto-toasts refusals unless `quiet: true`.
// - `matchRoute(route, pattern)`: matches a parameterized route (e.g. `"/items/:slug"`, or `"/open/*path"` for all that is left) and returns decoded params or `null`.
// - `useConventions()`: live shell conventions `{ motion, scale, side, mode }` (freeze canvas/shader motion when `motion === "reduced"`).
// - `useShell()`: host services `{ open, go, notify, confirm, appearance }`; prefer `confirm(...)` over `window.confirm` so dialogs escape iframe clipping.
// - `Face`: deterministic actor/author identicon (`{ name, size, state?, className? }`).
// - `modKey`: platform modifier label (`⌘` on macOS, `Ctrl+` elsewhere) for keyboard shortcut hints.
// - `mountSurface`: mounts a surface page default export inside the shell iframe or standalone preview.
export { TabProvider, matchRoute, useTab, useLive, useShell, useConventions, type CallOptions, type TabContext, type ShellServices } from "./tab.tsx"
export { mountSurface } from "./surface-app.tsx"
export { Face, Faces, hueOf, hues, useHue, type Standing } from "./face.tsx"
export type { Conventions } from "./conventions.ts"
export type { NotificationInput, NotificationItem, NotificationTone } from "./notifications.ts"
export type { ConfirmOptions } from "./modals.ts"
export { read, call, changes, type Answer, type CallEvent, type Change, type Health } from "./client.ts"
export { modKey } from "./shortcuts.ts"
export * from "./kit/index.ts"
