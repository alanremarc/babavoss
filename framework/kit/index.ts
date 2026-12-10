// The kit: shadcn's primitives with one layer of opinions, the 2-layer composable layout system, worktree-shared
// prefs, a minimal selector store, and the design language every surface page is built with; it imports no shell.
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
export { createStore, type StoreHook, type StoreSetter } from "./store.ts"
export { Content, Frame, Header, Sidebar, Toolbar, useNarrow, useSidebar, type SidebarTabItem, type StatusTone, type TableColumn } from "./layouts/parts.tsx"
export { Button, buttonVariants } from "./components/button"
export { Input } from "./components/input"
export { Textarea } from "./components/textarea"
export { Switch } from "./components/switch"
export { Checkbox } from "./components/checkbox"
export { Slider } from "./components/slider"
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
} from "./components/select"
export { Alert, AlertAction, AlertDescription, AlertTitle } from "./components/alert"
export { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./components/empty"
export { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./components/dialog"
export { Popover, PopoverContent, PopoverTrigger } from "./components/popover"
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/tooltip"
export { Toggle, toggleVariants } from "./components/toggle"
export { ToggleGroup, ToggleGroupItem } from "./components/toggle-group"
export { Badge, badgeVariants } from "./components/badge"
export { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "./components/resizable"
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
} from "./components/context-menu"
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
} from "./components/dropdown-menu"
export { ThemePicker } from "./components/theme-picker"
export { derive, PRESETS, presetOf, varsOf, type Theme, type PresetId } from "./theme.ts"
