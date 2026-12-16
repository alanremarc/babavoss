// The kit (`babavoss/ui`): shadcn primitives, the 2-layer composable layout system, worktree-shared prefs,
// Edit Mode inspector ports, and the design language every baba page is built with; it imports no shell.
//
// 2-layer layout contract (pick one Level 1 `Frame.*`, fill slots with Level 2 `Content.*`, `Sidebar.*`, `Header.*`, `Toolbar.*`):
// - `Frame.Split`: sidebar + single `h-bar` header + content; pass `id` (omit `side` to follow `:root[data-side]`);
//   collapses to overlay drawer `<640px`, persists width in `~/.baba/projects/<hash>/prefs.json`, keeps content mounted.
// - `Frame.Canvas`: edge-to-edge `stage` (`Content.Stage`), top-leading `identity` pill, opaque `bg-popover` floating `panel`
//   (never reflows stage), bottom-center `Toolbar.Floating`, optional `hud`. Pass `id` + optional `defaultOpen`.
// - `Frame.Sheet`: zero sidebar; single `h-bar` header (`headerNav` left, `headerTools` right) + full-height content.
// - `Content.*`: `Prose` (`max-w-4xl`, `wide`, `wide="full"`, optional `title`/`aside`/`meta`), `Markdown` (`inline`,
//   `density="note"`, `highlight(code, lang)` returning inner HTML spans or `null`, `Content.Markdown.load()`),
//   `List` + `Row` (`leading`, `title`, `subtitle`, `meta`, `actions`, `drill`; use `quiet` directly inside `Content.Prose`),
//   `Table` (`sortValue`, `mono`, `align`, `priority: "secondary"` hides `<640px`), `Split` (switches to `Header.Segments`
//   below `below`, default `720px`), `Stage` (zero padding, `flex-1 overflow-hidden`), `Grid` (`@container` auto-fit), `Empty`, `Error`.
// - `Sidebar.*`: `Tabs` (2–4 concise tabs), `Tree` + `Group` (`storageKey`) + `Item` (roving arrow focus, closes narrow drawer on click),
//   `List` (optional pill filter `query`/`onQuery` + flat `Item` with `status`/`meta`), `Section` + `Field` (`tip`, `modified`,
//   `onReset`, `stacked`) + `Scrub` (`onChange` 60fps preview, `onCommit` single baba `call()`).
// - `Header.*` & `Toolbar.*`: `Bar`, `Title` (`status`, `meta`, `note`), `Menu`, `Crumb` (sub-route drill-down only), `Segments`,
//   `Copy` (2-click URI), `Spacer`; `Toolbar.Floating` + `Toolbar.Divider` (compact `<Button variant="ghost" size="icon-sm" tip="…">`).
//
// State, Edit Mode & theme tokens (`babavoss/styles.css`):
// - `usePref(key, initial)`: typed worktree-shared layout preference persisted in `~/.baba/projects/<hash>/prefs.json`.
// - `useInspector(port, onControl)`: registers a mounted widget (`id`, `name`, `slot`, `status`, `summary`, `facts`, `handles`,
//   `controls`, `element`) with Edit Mode; snapshots only while Edit Mode is open.
// - Semantic tokens: `background`, `foreground`, `sidebar`, `popover`, `muted`, `muted-foreground`, `primary`, `secondary`, `accent`,
//   `destructive`, `success`, `warning`, `info`, `border`, `input`, `ring`, `chart-1`..`chart-5`.
// - Type scale (always `rem`): `text-badge` (9px), `text-meta` (11px), `text-body` (12px), `text-large` (13px), `text-title` (17px),
//   `text-figure` (26px). Use `font-mono tabular-nums` for counts, timings, coordinates, and values.
// - Conventions variants: `motion-safe:`, `motion-reduce:`, `side-left:`, `side-right:`, `dark:`. Place baba CSS in `ui/styles.css`.
export { cn } from "./cn.ts"
export { readPref, usePref, writePref } from "./prefs.ts"
export {
  useInspector,
  type InspectorControl,
  type InspectorControlHandler,
  type InspectorPort,
  type InspectorRect,
  type InspectorSnapshot,
  type InspectorStatus,
} from "./inspector.ts"
export { Content, Frame, Header, Sidebar, Toolbar, useNarrow, useSidebar, type SidebarTabItem, type StatusTone, type TableColumn } from "./layouts/parts.tsx"
export type { MarkdownDensity, MarkdownProps } from "./layouts/parts.tsx"
export { Button, buttonVariants } from "./components/button.tsx"
export { Input } from "./components/input.tsx"
export { Textarea } from "./components/textarea.tsx"
export { Switch } from "./components/switch.tsx"
export { Checkbox } from "./components/checkbox.tsx"
export { Slider } from "./components/slider.tsx"
export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./components/select.tsx"
export { Alert, AlertAction, AlertDescription, AlertTitle } from "./components/alert.tsx"
export { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./components/empty.tsx"
export { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./components/dialog.tsx"
export { Popover, PopoverContent, PopoverTrigger } from "./components/popover.tsx"
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/tooltip.tsx"
export { Toggle, toggleVariants } from "./components/toggle.tsx"
export { ToggleGroup, ToggleGroupItem } from "./components/toggle-group.tsx"
export { Badge, badgeVariants } from "./components/badge.tsx"
export { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "./components/resizable.tsx"
export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "./components/context-menu.tsx"
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./components/dropdown-menu.tsx"
export { bounded, derive, PRESETS, presetOf, varsOf, VIVID_CHROMA, type Theme, type PresetId } from "./theme.ts"
