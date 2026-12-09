// The Design Guide's 2-layer composable layout catalogue:
//   Layer 1 (`frame/*`): outer screen shells owning chrome, slots, side preference, and <640px drawers.
//   Layer 2 (`content/*`, `sidebar/*`, `toolbar/*`): slot layouts in their own namespaces that compose inside frames.
export type Namespace = "frame" | "content" | "sidebar" | "toolbar"
export type RecipePart = { readonly name: string; readonly role: string }

export type Recipe = {
  readonly ns: Namespace
  readonly name: string
  readonly layer: 1 | 2
  readonly symbol: string
  readonly title: string
  readonly summary: string
  readonly fills?: string
  readonly usedIn: readonly string[]
  readonly parts: readonly RecipePart[]
  readonly rules: readonly string[]
}

export const NAMESPACES: readonly { id: Namespace; label: string; layer: 1 | 2 }[] = [
  { id: "frame", label: "frame", layer: 1 },
  { id: "content", label: "content", layer: 2 },
  { id: "sidebar", label: "sidebar", layer: 2 },
  { id: "toolbar", label: "toolbar", layer: 2 },
]

export const RECIPES = [
  // Layer 1: frame/*
  {
    ns: "frame",
    name: "split",
    layer: 1,
    symbol: "Frame.Split",
    title: "frame/split",
    summary: "Navigation header, resizable/hideable sidebar, and content slot. Collapses to an overlay drawer below 640px.",
    usedIn: ["Settings", "Canvas", "Guide"],
    parts: [
      { name: "sidebar", role: "Mounts sidebar/tree, sidebar/list, or sidebar/inspector. Dragged width and collapse state persist in <main-worktree>/.baba/.state/prefs.json." },
      { name: "header", role: "Left: page title (or clickable Header.Crumb strictly on sub-page drill-down). Right: icon tools + 2-click Header.Copy." },
      { name: "content", role: "Mounts any content/* layout (prose, list, split, stage, or grid) without remounting on sidebar toggle." },
    ],
    rules: [
      "Sidebar toggle lives in the sidebar header and stays at the exact same edge position on collapse, honoring left/right.",
      "Never stack sidebar above content on narrow screens — collapse to an overlay drawer dismissing on select, Escape, or backdrop.",
      "Use breadcrumbs on header left only for true page-to-page sub-page navigation, never for non-navigable sidebar folders.",
    ],
  },
  {
    ns: "frame",
    name: "canvas",
    layer: 1,
    symbol: "Frame.Canvas",
    title: "frame/canvas",
    summary: "100% full-bleed stage with top floating identity pill, bottom-center floating toolbar, and opaque floating panel.",
    usedIn: ["Graphs", "Visual editors", "Shaders"],
    parts: [
      { name: "stage", role: "100% full-bleed content/stage — toggling floating chrome never resizes or reflows the stage." },
      { name: "identity", role: "Top-leading floating pill holding board title (or sub-graph crumb) + 2-click Header.Copy targeting the active selection." },
      { name: "panel", role: "Opaque floating card (bg-popover, shadow-sm) on the person's preferred side, typically mounting sidebar/inspector + sidebar/tree." },
      { name: "toolbar", role: "Bottom-center floating icon pill with instant non-blocking tooltips and contextual selection actions." },
    ],
    rules: [
      "Keep the floating inspector opaque (bg-popover) so panning edges never bleed through into peripheral vision.",
      "Pin tools at bottom-center with Lucide icons and tooltips; keep the top line strictly for identity and panel toggle.",
      "Target the selected node/object URI in Header.Copy so exact references paste straight into chat.",
    ],
  },
  {
    ns: "frame",
    name: "sheet",
    layer: 1,
    symbol: "Frame.Sheet",
    title: "frame/sheet",
    summary: "Zero-sidebar single header and full-height content slot for focused artifacts or list-to-detail drill-down.",
    usedIn: ["Template", "Reports", "Diffs"],
    parts: [
      { name: "header", role: "Single h-bar Header.Bar: page title (or clickable Header.Crumb on drill-down) left, icon tools + Header.Copy right." },
      { name: "content", role: "Mounts content/prose, content/list, content/split, or content/grid with zero sidebar chrome." },
    ],
    rules: [
      "Choose Frame.Sheet whenever a single artifact or flat list does not justify a persistent sidebar.",
      "Keep filters and page controls inside headerTools rather than stacking a second edge-to-edge bar underneath.",
    ],
  },

  // Layer 2: content/*
  {
    ns: "content",
    name: "prose",
    layer: 2,
    symbol: "Content.Prose",
    title: "content/prose",
    fills: "frame/split.content · frame/sheet.content",
    summary: "Single measured column with flat 1px hairline sections and quiet metadata for docs, settings, specs, and details.",
    usedIn: ["Settings", "Template", "Guide Spec"],
    parts: [
      { name: "header", role: "Optional title, quiet aside, and meta line inside a single scrolling @container column." },
      { name: "sections", role: "Open bg-background separated by 1px hairline dividers (border-t / divide-y) — never card-in-card boxes." },
    ],
    rules: [
      "Prefer contrast (foreground vs. muted-foreground) and hairline dividers over heavy bordered cards.",
      "Keep measure readable (max-w-4xl default) while letting the scroll container span edge-to-edge.",
    ],
  },
  {
    ns: "content",
    name: "list",
    layer: 2,
    symbol: "Content.List",
    title: "content/list",
    fills: "frame/split.content · frame/sheet.content",
    summary: "Edge-to-edge dense hairline rows with leading status, tabular metadata, hover-revealed quick actions, and drill-down.",
    usedIn: ["Checks", "Runs", "Issues"],
    parts: [
      { name: "Content.List", role: "Full-bleed scrollable hairline stack (divide-y divide-border/60)." },
      { name: "Content.Row", role: "Leading glyph, truncated title/subtitle, hover-revealed actions, tabular meta, and optional drill chevron." },
    ],
    rules: [
      "Hide row-level quick actions until group-hover / focus-visible so lists stay calm at rest.",
      "Apply font-mono tabular-nums to counts, timings, and versions so rows stay aligned during live updates.",
    ],
  },
  {
    ns: "content",
    name: "split",
    layer: 2,
    symbol: "Content.Split",
    title: "content/split",
    fills: "frame/split.content · frame/sheet.content",
    summary: "Two synchronized panes side-by-side (>=720px) that switch cleanly to icon Header.Segments on narrow panes.",
    usedIn: ["Code + Preview", "Diffs", "Shader + Source"],
    parts: [
      { name: "primary / secondary", role: "Draggable ResizablePanelGroup when wide (>=720px)." },
      { name: "narrow switch", role: "Replaces the horizontal split with compact Header.Segments below 720px — never stacks vertically." },
    ],
    rules: [
      "Never turn a 2-column split into two tiny vertically stacked panes on a narrow sidekick.",
      "Give both panes clear Lucide icons and tooltips for the narrow segment switcher.",
    ],
  },
  {
    ns: "content",
    name: "stage",
    layer: 2,
    symbol: "Content.Stage",
    title: "content/stage",
    fills: "frame/split.content · frame/canvas.stage",
    summary: "100% full-bleed zero-padding container for interactive canvases, iframes, WebGL shaders, diagrams, and media.",
    usedIn: ["Canvas", "Graphs", "Shaders"],
    parts: [
      { name: "viewport", role: "Flex-1 overflow-hidden surface where the visual artifact owns every pixel." },
      { name: "in-stage toolbar", role: "Optional floating Toolbar.Floating pill when stage-local toggles are needed without stacking edge-to-edge bars." },
    ],
    rules: [
      "Keep zero internal padding so canvases, iframes, and pan/zoom stages run true edge-to-edge.",
      "Never stack a second full-width header bar inside Content.Stage — float stage controls in Toolbar.Floating instead.",
    ],
  },
  {
    ns: "content",
    name: "grid",
    layer: 2,
    symbol: "Content.Grid",
    title: "content/grid",
    fills: "frame/split.content · frame/sheet.content",
    summary: "@container auto-fit grid for side-by-side visual comparisons, thumbnail galleries, and variant matrices.",
    usedIn: ["Shader galleries", "Theme variants", "Visual diffs"],
    parts: [
      { name: "auto-fill track", role: "CSS grid with repeat(auto-fill, minmax(min(minItemWidth, 100%), 1fr)) adapting to container width." },
      { name: "tile", role: "Quiet flat hairline card with compact 1-line footer and hover-revealed action." },
    ],
    rules: [
      "Use Content.Grid strictly for visual items that benefit from side-by-side comparison — use Content.List for text-heavy records.",
      "Always size columns via container width rather than fixed column counts so narrow panes collapse cleanly to 1 column.",
    ],
  },

  // Layer 2: sidebar/*
  {
    ns: "sidebar",
    name: "tree",
    layer: 2,
    symbol: "Sidebar.Tree",
    title: "sidebar/tree",
    fills: "frame/split.sidebar · frame/canvas.panel",
    summary: "Filesystem-style nested sections, collapsible folders with indent guides, counts, and worktree-persisted fold state.",
    usedIn: ["Settings", "Canvas", "Guide"],
    parts: [
      { name: "Sidebar.Group", role: "Collapsible folder/section with rotating chevron, indent guide, count, and prefs.json persistence." },
      { name: "Sidebar.Item", role: "Leaf entry aligned to depth with active highlight and optional tabular meta." },
    ],
    rules: [
      "Default sidebar navigation for any grouped or hierarchical surface.",
      "Keep non-navigable folders inside the tree only — do not mirror them as fake breadcrumbs in the header.",
    ],
  },
  {
    ns: "sidebar",
    name: "inspector",
    layer: 2,
    symbol: "Sidebar.Section · Sidebar.Scrub",
    title: "sidebar/inspector",
    fills: "frame/canvas.panel · frame/split.sidebar",
    summary: "3-state contextual property sheet (canvas / single / multi-select Mixed) with scrubbable numbers and '+' optional props.",
    usedIn: ["Freeform Canvas", "Editors", "Parameter panels"],
    parts: [
      { name: "Sidebar.Section", role: "Flat hairline collapsible accordion (Level 1 disclosure) with optional '+' trigger for Level 2 attributes." },
      { name: "Sidebar.Scrub", role: "Compact numeric field: drag label to scrub (Shift = 10x), ArrowUp/Down, Mixed placeholder, hover-revealed reset." },
    ],
    rules: [
      "Adapt to 0 selected (canvas settings), 1 selected (type-specific properties only), and 2+ selected (alignment + Mixed placeholders).",
      "Tuck optional properties behind '+' and reveal Reset/Remove only on hover or focus.",
    ],
  },
  {
    ns: "sidebar",
    name: "list",
    layer: 2,
    symbol: "Sidebar.List",
    title: "sidebar/list",
    fills: "frame/split.sidebar · frame/canvas.panel",
    summary: "Compact flat searchable feed for chronological or non-hierarchical streams (runs, logs, issues, drafts).",
    usedIn: ["Runs", "Activity feeds", "Searchable collections"],
    parts: [
      { name: "filter pill", role: "Borderless recessed pill search input with instant clear button." },
      { name: "rows", role: "Single-line compact items with optional status dot and tabular meta." },
    ],
    rules: [
      "Use Sidebar.List when items have no real folder hierarchy — never invent fake groups just to use Sidebar.Tree.",
    ],
  },

  // Layer 2: toolbar/*
  {
    ns: "toolbar",
    name: "floating",
    layer: 2,
    symbol: "Toolbar.Floating",
    title: "toolbar/floating",
    fills: "frame/canvas.toolbar · content/stage",
    summary: "Compact floating pill of Lucide icon buttons and segments with instant non-blocking tooltips and contextual groups.",
    usedIn: ["Freeform Canvas", "Preview stages"],
    parts: [
      { name: "Toolbar.Floating", role: "Rounded pill (bg-popover/95, hairline border, subtle shadow) holding 1 row of icon controls." },
      { name: "Header.Segments / Header.Copy", role: "Icon-mode segments with instant tooltips and 2-click copy confirmation." },
    ],
    rules: [
      "Prefer Lucide icons with instant, pointer-events-none tooltips over text labels in floating toolbars.",
      "Separate logical groups with Toolbar.Divider and surface selection-specific actions only while items are selected.",
    ],
  },
] as const satisfies readonly Recipe[]

type KeyOf<T> = T extends { readonly ns: infer N extends string; readonly name: infer M extends string } ? `${N}/${M}` : never
export type RecipeKey = KeyOf<(typeof RECIPES)[number]>
export const keyOf = (r: Pick<Recipe, "ns" | "name">): RecipeKey => `${r.ns}/${r.name}` as RecipeKey
