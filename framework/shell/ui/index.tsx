// The shell's page, the default export: the whole page holding each surface's component in its tabs, and the project's
// own home where it draws one (HomeProps). Plus the hooks a surface's page uses to reach its tab, live views, turn
// history, shell services, conventions, and door client.
export { Shell as default, type Registry } from "./shell.tsx"
export type { HomeProps } from "./home.ts"
export { TabProvider, useTab, useLive, usePast, useShell, useConventions, type TabContext, type ShellServices } from "./tab.tsx"
export type { Conventions } from "../src/conventions.ts"
export { read, call, changes, takeControl, readPast, settlePast, type Answer, type CallEvent, type Change, type Health, type TakePrompt } from "./client.ts"
