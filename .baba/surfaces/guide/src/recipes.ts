// The 2-level composable layout catalogue backing both the Design Guide's interactive Mock Builder and its /catalogue
// view. Level 1 (`frame/*`) defines outer shells and their slots; Level 2 (`sidebar/*`, `content/*`, `header/*`,
// `toolbar/*`) defines layouts that fill those slots. Every entry specifies Good at, Bad at, and its Contract.
export type FrameId = "split" | "canvas" | "sheet"
export type SidebarId = "tree" | "inspector" | "list"
export type ContentId = "prose" | "list" | "table" | "split" | "stage" | "grid"
export type SlotId = "sidebar" | "panel" | "header" | "content" | "stage" | "toolbar"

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
    contract: "Slots: sidebar (`sidebar/*`), header (`header/bar`), content (`content/*`). Toggle pins inside the sidebar header and stays in place on collapse (left/right). Collapses to an overlay drawer below 640px; never stacks vertically. Width & collapse persist in prefs.json.",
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
    contract: "Slots: stage (`content/stage`), panel (`sidebar/*`), toolbar (`toolbar/floating`). Top-leading identity pill holds title + 2-click Header.Copy targeting the selected node URI. Floating panel is opaque (bg-popover), never resizes the stage, and dismisses with Escape below 640px.",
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
    contract: "Slots: header (`header/bar`), content (`content/*`). Zero sidebar chrome. Header left shows title (becoming clickable Header.Crumb only on sub-page drill-down); header right holds icon tools + 2-click Header.Copy.",
  },
]

export const SIDEBAR_LAYOUTS: readonly (LayoutSpec & { readonly id: SidebarId })[] = [
  {
    id: "tree",
    key: "sidebar/tree",
    symbol: "Sidebar.Tree",
    title: "Tree",
    summary: "Filesystem-style nested sections, collapsible folders, indent guides, and counts.",
    goodAt: "Grouped or hierarchical resources (files, docs, settings groups, canvas folders, graph outline groups).",
    badAt: "Chronological or flat ungrouped feeds — never invent fake folders just to use a tree (use sidebar/list).",
    contract: "Contains Sidebar.Group (collapsible, persisted via storageKey in prefs.json) and Sidebar.Item leaves. Clicking an item selects it and closes the narrow drawer. Non-navigable folders stay in the tree only (never mirrored as header breadcrumbs).",
  },
  {
    id: "inspector",
    key: "sidebar/inspector",
    symbol: "Sidebar.Section · Sidebar.Scrub",
    title: "Inspector",
    summary: "3-state contextual property sheet (canvas / single / multi-select Mixed) with scrubbable numbers.",
    goodAt: "Editing properties of selected canvas/graph/shader objects, tuning parameters, and multi-select alignment.",
    badAt: "Primary top-level navigation between unrelated screens (use sidebar/tree or sidebar/list).",
    contract: "Adapts across 0 selected (canvas/document settings), 1 selected (type-specific sections + Sidebar.Scrub + '+' optional properties), and 2+ selected (alignment tools + honest Mixed placeholders). Drag label to scrub (Shift = 10x); hover reveals Reset/Remove.",
  },
  {
    id: "list",
    key: "sidebar/list",
    symbol: "Sidebar.List",
    title: "List",
    summary: "Flat, compact searchable feed with recessed pill filter and single-line rows.",
    goodAt: "Runs, logs, issues, drafts, or chronological streams without natural folder nesting.",
    badAt: "Deeply grouped hierarchies where collapsing sections saves scan time (use sidebar/tree).",
    contract: "Optional recessed pill search input on top, scrollable edge-to-edge single-line rows below with status dot and tabular meta.",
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
    badAt: "Dense tabular data (use content/list), side-by-side comparisons (use content/split), or visual stages (use content/stage).",
    contract: "Single edge-to-edge scrolling @container column (max-w-4xl measure). Separates blocks with 1px hairline dividers (border-t / divide-y) and open bg-background — zero nested card boxes.",
  },
  {
    id: "list",
    key: "content/list",
    symbol: "Content.List",
    title: "List",
    summary: "Edge-to-edge dense hairline rows with status, tabular meta, hover actions, and drill-down.",
    goodAt: "Checks, runs, issues, queues, and filterable inventories where rows are scanned quickly and drilled into.",
    badAt: "Multi-column structured comparisons (use content/table), visual thumbnails (use content/grid), or long-form reading (use content/prose).",
    contract: "Contains Content.Row entries separated by divide-y hairlines. Row quick actions hide until group-hover / focus-visible; counts & timings use font-mono tabular-nums; clicking a drillable row opens a sub-page with Header.Crumb.",
  },
  {
    id: "table",
    key: "content/table",
    symbol: "Content.Table",
    title: "Table",
    summary: "Multi-column hairline table with sticky sortable headers and narrow-pane column priority.",
    goodAt: "Benchmarks, DB rows, HTTP requests, audit matrices, and records compared across multiple typed columns.",
    badAt: "Single-title feeds without real columns (use content/list) or visual galleries (use content/grid).",
    contract: "Sticky header row, clickable column sort, tabular-nums alignment, and a strict 420px contract: columns marked priority=\"secondary\" hide cleanly below 640px so narrow sidekicks stay legible without horizontal-scroll soup.",
  },
  {
    id: "split",
    key: "content/split",
    symbol: "Content.Split",
    title: "Split",
    summary: "Two synchronized panes side-by-side (>=640px) switching to icon Header.Segments when narrow.",
    goodAt: "Code + live preview, before/after diffs, shader source + rendered output, or paired editors.",
    badAt: "Independent multi-page navigation (use frame/split) or 3+ equal items (use content/grid).",
    contract: "Horizontal ResizablePanelGroup when wide; below threshold replaces split with a single pane + icon Header.Segments — never stacks two cramped panes vertically.",
  },
  {
    id: "stage",
    key: "content/stage",
    symbol: "Content.Stage",
    title: "Stage",
    summary: "100% full-bleed zero-padding container for interactive canvases, iframes, WebGL, and graphs.",
    goodAt: "HTML canvas documents, pan/zoom graphs, WebGL shaders, diagrams, and media viewers.",
    badAt: "Scrolling text or forms that need comfortable reading padding (use content/prose).",
    contract: "Owns every pixel of the content slot (flex-1 overflow-hidden, zero internal padding). Any stage-local controls float inside Toolbar.Floating — never stack a second edge-to-edge header bar.",
  },
  {
    id: "grid",
    key: "content/grid",
    symbol: "Content.Grid",
    title: "Grid",
    summary: "@container auto-fit responsive card grid for visual comparisons and variant galleries.",
    goodAt: "Shader galleries, theme/preset swatches, image comparisons, and visual variant matrices.",
    badAt: "Text-heavy records, logs, or lists of issues (use content/list — grids waste vertical space for text).",
    contract: "Uses repeat(auto-fill, minmax(min(minItemWidth, 100%), 1fr)) inside an @container scroll region so columns collapse naturally to 1 on narrow sidekicks.",
  },
]

export const HEADER_SPEC: LayoutSpec = {
  id: "bar",
  key: "header/bar",
  symbol: "Header.Bar · Header.Crumb · Header.Copy",
  title: "Header Bar",
  summary: "Single h-bar: page title (or sub-page drill-down breadcrumbs) left, icon tools + 2-click copy right.",
  goodAt: "Every frame/split and frame/sheet screen — keeps navigation and page tools cleanly separated on one 32px row.",
  badAt: "Full-bleed spatial editors where top chrome should float as compact pills (use frame/canvas).",
  contract: "Left = active page title, becoming clickable Header.Crumb ONLY on page-to-page sub-page drill-down (never for sidebar folders). Right = Lucide icon Header.Segments with instant tooltips + compact 2-click Header.Copy.",
}

export const TOOLBAR_SPEC: LayoutSpec = {
  id: "floating",
  key: "toolbar/floating",
  symbol: "Toolbar.Floating",
  title: "Floating Toolbar",
  summary: "Bottom-center floating pill of Lucide icon controls with instant non-blocking tooltips.",
  goodAt: "Canvas tools (Select/Pan, grid, fit) and contextual selection actions (Duplicate, Delete) in frame/canvas or content/stage.",
  badAt: "Long labeled forms or dozens of actions — keep to one compact pill (~4–7 icon controls) and tuck extras in a DropdownMenu.",
  contract: "Compact rounded pill (bg-popover/95, border, shadow-xs) using Lucide icons + instant pointer-events-none Tooltips, Toolbar.Divider between groups, revealing selection-specific actions only while items are selected.",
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
