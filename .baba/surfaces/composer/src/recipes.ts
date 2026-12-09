// Layout and advanced pattern catalogue backing the Surface Composer's blueprint controls and /catalogue view.
export type FrameId = "split" | "canvas" | "sheet"
export type SidebarId = "tree" | "inspector" | "list"
export type ContentId = "prose" | "list" | "table" | "split" | "stage" | "grid"
export type SlotId = "sidebar" | "panel" | "header" | "content" | "stage" | "toolbar"
export type AdvancedFeatureId = "sidebarTabs" | "nestedToolbar" | "fileMenu" | "contextMenu"

export type LayoutSpec = {
  readonly id: string
  readonly key: string
  readonly symbol: string
  readonly title: string
  readonly summary: string
  readonly goodAt: string
  readonly badAt: string
  readonly contract: string
}

export type FrameSpec = LayoutSpec & {
  readonly id: FrameId
  readonly slots: readonly SlotId[]
}

export const FRAMES: readonly FrameSpec[] = [
  {
    id: "split",
    key: "frame/split",
    symbol: "Frame.Split",
    title: "Split",
    summary: "Resizable/hideable sidebar + thin header + content area.",
    slots: ["sidebar", "header", "content"],
    goodAt: "Structured collections, settings, docs, canvases, and multi-item review tools where switching items stays 1 click away.",
    badAt: "Single-artifact screens with nothing to list (use frame/sheet) or spatial editors/graphs needing 100% viewport (use frame/canvas).",
    contract: "Pass `id` and `side`: Frame.Split owns narrow <640px drawer collapse, Escape dismissal, and prefs.json persistence. Toggle stays pinned at the exact edge.",
  },
  {
    id: "canvas",
    key: "frame/canvas",
    symbol: "Frame.Canvas",
    title: "Canvas",
    summary: "100% full-bleed stage with bottom-center floating toolbar & opaque floating panel.",
    slots: ["stage", "panel", "toolbar"],
    goodAt: "Node graphs, visual editors, spatial boards, architecture maps, and shaders where relationships are non-linear and panning needs full space.",
    badAt: "Text-heavy reading, forms, or linear tables where floating chrome adds unnecessary visual layers.",
    contract: "Pass `id` to own floating panel state. Stage fills 100% edge-to-edge; opaque bg-popover floating panel never resizes the stage underneath.",
  },
  {
    id: "sheet",
    key: "frame/sheet",
    symbol: "Frame.Sheet",
    title: "Sheet",
    summary: "Zero-sidebar single thin header + full-height content area.",
    slots: ["header", "content"],
    goodAt: "Focused single-artifact inspection (PR diff, report, spec, checklist) or flat list -> sub-page drill-down.",
    badAt: "Collections where the person switches rapidly between many items (use frame/split).",
    contract: "Zero sidebar chrome. Header left shows Header.Title (or clickable Header.Crumb on drill-down); header right holds icon tools + 2-click Header.Copy.",
  },
]

export const SIDEBAR_LAYOUTS: readonly (LayoutSpec & { readonly id: SidebarId })[] = [
  {
    id: "tree",
    key: "sidebar/tree",
    symbol: "Sidebar.Tree",
    title: "Tree",
    summary: "Filesystem-style nested sections, collapsible folders, indent guides, and roving arrow focus.",
    goodAt: "Grouped or hierarchical resources (files, docs, settings groups, canvas folders, component trees).",
    badAt: "Chronological or flat ungrouped feeds — never invent fake folders (use sidebar/list).",
    contract: "Roving arrow-key focus built in. Sidebar.Group persists fold state via storageKey; clicking any Sidebar.Item auto-closes narrow drawers.",
  },
  {
    id: "inspector",
    key: "sidebar/inspector",
    symbol: "Sidebar.Section · Sidebar.Field · Sidebar.Scrub",
    title: "Inspector",
    summary: "Contextual property sheet with generic Sidebar.Field rows, commit-on-release scrubs, and Multi/Mixed states.",
    goodAt: "Editing properties of selected canvas/graph/shader objects, tuning parameters, and multi-select alignment.",
    badAt: "Primary top-level navigation between unrelated screens (use sidebar/tree or sidebar/list).",
    contract: "Adapts across 0 / 1 / 2+ selected. Pair Sidebar.Field with Switch, Select, Slider (onValueCommit), or Sidebar.Scrub (onCommit) to avoid --gen churn.",
  },
  {
    id: "list",
    key: "sidebar/list",
    symbol: "Sidebar.List · Sidebar.Item",
    title: "List",
    summary: "Flat, compact searchable feed with recessed pill filter and status-dot Sidebar.Item rows.",
    goodAt: "Runs, logs, issues, drafts, or chronological streams without natural folder nesting.",
    badAt: "Deeply grouped hierarchies where collapsing sections saves scan time (use sidebar/tree).",
    contract: "Sidebar.Item automatically renders flat with optional status dot (neutral/ok/warn/error/active) and tabular meta inside Sidebar.List.",
  },
]

export const CONTENT_LAYOUTS: readonly (LayoutSpec & { readonly id: ContentId })[] = [
  {
    id: "prose",
    key: "content/prose",
    symbol: "Content.Prose",
    title: "Prose",
    summary: "Single measured column with flat 1px hairline sections and quiet metadata.",
    goodAt: "Settings, specs, docs, release notes, and detail sub-pages after drilling down from a list.",
    badAt: "Dense tabular data (use content/table), side-by-side comparisons (use content/split), or visual stages (use content/stage).",
    contract: "Single edge-to-edge scrolling @container column (max-w-4xl). Separate blocks with 1px hairlines on open bg-background — zero nested card boxes.",
  },
  {
    id: "list",
    key: "content/list",
    symbol: "Content.List",
    title: "List",
    summary: "Edge-to-edge dense hairline rows with status, tabular meta, hover actions, and drill-down.",
    goodAt: "Checks, runs, issues, queues, and single-subject feeds scanned quickly and drilled into.",
    badAt: "Multi-column structured comparisons (use content/table) or visual thumbnails (use content/grid).",
    contract: "Contains Content.Row entries separated by divide-y hairlines. Quick actions hide until hover/focus; drillable rows open sub-pages with Header.Crumb.",
  },
  {
    id: "table",
    key: "content/table",
    symbol: "Content.Table",
    title: "Table",
    summary: "Multi-column hairline table with sticky sortable headers and 420px column-priority collapse.",
    goodAt: "Benchmarks, DB rows, HTTP requests, audit matrices, and records compared across multiple typed columns.",
    badAt: "Single-title feeds without real columns (use content/list) or visual galleries (use content/grid).",
    contract: "Sticky header row, clickable column sort, tabular-nums alignment, and secondary columns (priority=\"secondary\") auto-hiding below 640px.",
  },
  {
    id: "split",
    key: "content/split",
    symbol: "Content.Split",
    title: "Split",
    summary: "Two synchronized panes side-by-side (>=720px) switching to icon Header.Segments when narrow.",
    goodAt: "Code + live preview, before/after diffs, shader source + rendered output, or paired editors.",
    badAt: "Independent multi-page navigation (use frame/split) or 3+ equal items (use content/grid).",
    contract: "Horizontal ResizablePanelGroup when wide; below threshold switches to single pane + icon Header.Segments — never stacks cramped panes vertically.",
  },
  {
    id: "stage",
    key: "content/stage",
    symbol: "Content.Stage",
    title: "Stage",
    summary: "100% full-bleed zero-padding container for interactive canvases, iframes, WebGL, and graphs.",
    goodAt: "HTML canvas documents, pan/zoom graphs, WebGL shaders, diagrams, and media viewers.",
    badAt: "Scrolling text or forms that need comfortable reading padding (use content/prose).",
    contract: "Owns every pixel of the content slot (flex-1 overflow-hidden, zero padding). Any stage-local controls float inside Toolbar.Floating.",
  },
  {
    id: "grid",
    key: "content/grid",
    symbol: "Content.Grid",
    title: "Grid",
    summary: "@container auto-fit responsive card grid for visual comparisons and variant galleries.",
    goodAt: "Shader galleries, theme/preset swatches, image comparisons, and visual variant matrices.",
    badAt: "Text-heavy records, logs, or lists of issues (use content/list or content/table).",
    contract: "Uses repeat(auto-fill, minmax(min(minItemWidth, 100%), 1fr)) inside an @container scroll region so columns collapse smoothly to 1 on narrow sidekicks.",
  },
]

export const ADVANCED_FEATURES: readonly (LayoutSpec & { readonly id: AdvancedFeatureId })[] = [
  {
    id: "sidebarTabs",
    key: "pattern/sidebar-tabs",
    symbol: "Sidebar.Tabs",
    title: "Multi-tab sidebar",
    summary: "Hairline tab strip inside a sidebar or floating panel to switch between Tree, Feed, and Inspector.",
    goodAt: "Workbenches needing outline + filterable feed + property inspector without adding a second sidebar.",
    badAt: "Simple single-purpose sidebars with only one list (extra tab strip adds visual noise).",
    contract: "Keep to 2–4 concise tabs (icon + 1-word label, optional numeric badge) directly inside Frame.Split.sidebar or Frame.Canvas.panel.",
  },
  {
    id: "fileMenu",
    key: "pattern/file-menu",
    symbol: "Header.Menu",
    title: "File & View menus",
    summary: "Compact dropdown command menus inside Header.Bar with shortcuts, checkboxes, and submenus.",
    goodAt: "Grouping infrequent document/workspace commands (Export, Reset, View options, Delete) without cluttering icon bars.",
    badAt: "Hiding the single primary frequent toggle (keep top 1–3 toggles directly clickable).",
    contract: "Place compact Header.Menu triggers in headerNav or headerTools; gate destructive items through useShell().confirm(...).",
  },
  {
    id: "nestedToolbar",
    key: "pattern/nested-toolbar",
    symbol: "Toolbar.Floating (pane-scoped)",
    title: "Nested contextual toolbar",
    summary: "Secondary floating or pane-scoped toolbar positioned inside Content.Stage or a split pane.",
    goodAt: "Canvas/viewport/lens controls tied to the content artifact without stacking a second edge-to-edge header bar.",
    badAt: "Adding another full-width chrome bar underneath Header.Bar (always float or scope inside the pane).",
    contract: "Float inside Content.Stage (bottom-center or top-right) with compact Button tip icons and Toolbar.Divider.",
  },
  {
    id: "contextMenu",
    key: "pattern/context-menu",
    symbol: "ContextMenu*",
    title: "Right-click context menus",
    summary: "Contextual right-click menu on nodes, rows, and tree items with keyboard hints and confirm-gated deletes.",
    goodAt: "Power-user object actions (Inspect, Duplicate, Copy URI, Delete) without cluttering rows with permanent buttons.",
    badAt: "Making the only way to discover an essential primary action (keep primary action visible too).",
    contract: "Wrap target items in ContextMenu + ContextMenuTrigger; wire Copy URI and useShell().confirm / notify directly.",
  },
]

export const HEADER_SPEC: LayoutSpec = {
  id: "bar",
  key: "header/bar",
  symbol: "Header.Bar · Header.Title · Header.Menu · Header.Crumb · Header.Copy",
  title: "Header Bar",
  summary: "Single h-bar: Header.Title (or drill-down Header.Crumb) + optional Header.Menu left, icon tools + 2-click copy right.",
  goodAt: "Every frame/split and frame/sheet screen — keeps navigation and page tools cleanly separated on one 32px row.",
  badAt: "Full-bleed spatial editors where top chrome should float as compact pills (use frame/canvas).",
  contract: "Left = active Header.Title (becoming Header.Crumb ONLY on sub-page drill-down). Right = compact Button tip icons, Header.Segments, and 2-click Header.Copy.",
}

export const TOOLBAR_SPEC: LayoutSpec = {
  id: "floating",
  key: "toolbar/floating",
  symbol: "Toolbar.Floating",
  title: "Floating Toolbar",
  summary: "Bottom-center floating pill of Lucide icon controls with instant non-blocking tooltips.",
  goodAt: "Canvas tools (Select/Pan, grid, fit) and contextual selection actions (Duplicate, Delete) in frame/canvas or content/stage.",
  badAt: "Long labeled forms or dozens of actions — keep to one compact pill (~4–7 icon controls) and tuck extras in a DropdownMenu.",
  contract: "Compact rounded pill (bg-popover/95, border, shadow-xs) using Button tip icons, Toolbar.Divider between groups, revealing selection actions only while selected.",
}

export const frameOf = (id: FrameId): FrameSpec => FRAMES.find((f) => f.id === id) ?? FRAMES[0]!
export const sidebarOf = (id: SidebarId) => SIDEBAR_LAYOUTS.find((s) => s.id === id) ?? SIDEBAR_LAYOUTS[0]!
export const contentOf = (id: ContentId) => CONTENT_LAYOUTS.find((c) => c.id === id) ?? CONTENT_LAYOUTS[0]!

export const SLOT_LABELS: Record<SlotId, string> = {
  sidebar: "sidebar",
  panel: "panel",
  header: "header",
  content: "content",
  stage: "stage",
  toolbar: "toolbar",
}
