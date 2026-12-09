// The Design Guide's screen recipes: canonical layout patterns for Baba Voss surfaces, rather than a catalogue of
// individual UI primitives. Each recipe defines its anatomy, rules, and where it is used in the shell or repo.
export type RecipePart = { readonly name: string; readonly role: string }

export type Recipe = {
  readonly id: string
  readonly group: string
  readonly title: string
  readonly summary: string
  readonly usedIn: readonly string[]
  readonly parts: readonly RecipePart[]
  readonly rules: readonly string[]
}

export const RECIPES = [
  {
    id: "sidebar-content",
    group: "Layouts",
    title: "Sidebar & Content",
    summary: "Navigation header, resizable FS-tree sidebar, and a focused content area.",
    usedIn: ["Canvas", "Settings", "Guide"],
    parts: [
      {
        name: "Header — Navigation (left)",
        role: "Current page title. Shows clickable breadcrumbs only when drilling from a page into a sub-page (never for non-navigable sidebar folders). When side is left and the sidebar is collapsed, the sidebar toggle pins at this leading edge.",
      },
      {
        name: "Header — Page toolbar (right)",
        role: "Controls for the active view (lens switches, compact actions, and the 2-click copy button). When side is right and the sidebar is collapsed, the sidebar toggle pins at this trailing edge.",
      },
      {
        name: "Sidebar",
        role: "Resizable, hideable FS-tree of nested sections, groups, and entries. Collapse state, dragged width, and tree folds persist in the canonical main-worktree prefs cache. Collapses to an overlay drawer below 640px.",
      },
      {
        name: "Content area",
        role: "The primary artifact, document, or stage (75–85% of the viewport), with its own scroll region and flat hairline hierarchy.",
      },
    ],
    rules: [
      "Place the sidebar toggle in the sidebar header and keep it at the exact same edge position on collapse, respecting left/right.",
      "Persist sidebar collapse state, dragged width, and tree group folds in the main worktree's .baba/.state/prefs.json.",
      "Keep the header split clean: page title (and real page-to-page breadcrumbs when inside a sub-page) on the left, current page toolbar on the right.",
      "Use a compact icon-only copy button that requires a second click (Copy?) rather than printing the URI inline.",
      "Below 640px, collapse the sidebar to an overlay drawer (dismissing on select, Escape, or backdrop click) — never stack 2 columns vertically.",
    ],
  },
  {
    id: "freeform-canvas",
    group: "Layouts",
    title: "Freeform Canvas",
    summary: "Full-bleed interactive stage with a bottom-center floating toolbar and a collapsible floating sidebar/inspector.",
    usedIn: ["Graphs", "Visual editors", "Shaders"],
    parts: [
      {
        name: "Full-bleed stage",
        role: "100% of the tab is dedicated to the interactive pan/zoom canvas. Opening or closing floating chrome never resizes or reflows the stage underneath.",
      },
      {
        name: "Floating identity pill (top-leading)",
        role: "Board title (or clickable breadcrumb when focused into a sub-graph) paired with the compact 2-click copy button, dynamically targeting the selected object's URI when one is selected.",
      },
      {
        name: "Floating toolbar (bottom-center)",
        role: "Compact Lucide icon controls with tooltips (Select/Pan, grid, fit-to-view) that surface contextual selection actions (Duplicate, Delete) only when objects are selected.",
      },
      {
        name: "Floating inspector / outline",
        role: "Opaque rounded card on the person's preferred side (left or right) that adapts across 3 selection states: Canvas properties (0 selected), type-specific + scrubbable fields + '+' optional properties (1 selected), and alignment tools + honest Mixed placeholders (2+ selected).",
      },
      {
        name: "Viewport HUD (bottom corner)",
        role: "Optional quiet monospace zoom/reset readout positioned in the bottom corner opposite the floating sidebar.",
      },
    ],
    rules: [
      "Give 100% of the viewport to the stage — use WorkbenchCanvas rather than docking edge-to-edge headers or sidebars.",
      "Keep the floating inspector opaque (bg-popover, hairline border, subtle shadow) so panning content never bleeds through and distracts peripheral vision.",
      "Adapt the inspector to 3 selection states: canvas settings (0 selected), type-specific fields (1 selected), and alignment + honest Mixed placeholders (2+ selected) — never a dead empty box.",
      "Use compact 2-column scrubbable numeric fields (drag label with Shift = 10x, ArrowUp/ArrowDown, Enter/Escape) and tuck optional attributes behind a '+' menu with hover-revealed Reset/Remove.",
      "Pin the floating tool palette at bottom-center with Lucide icon buttons and tooltips, surfacing selection-specific actions only while items are selected.",
      "Target the selected node or object's addressable URI in the 2-click copy button so the person can paste exact graph references into chat.",
    ],
  },
  {
    id: "focused-sheet",
    group: "Layouts",
    title: "Focused Sheet",
    summary: "Zero-sidebar single header and content area for inspecting one artifact or drilling from a list into a detail sub-page.",
    usedIn: ["Template", "Diffs", "Reports"],
    parts: [
      {
        name: "Header — Title / Drill-down breadcrumbs (left)",
        role: "Shows the current page title at root, and becomes clickable breadcrumbs (Parent / Item) when drilling down into a sub-page.",
      },
      {
        name: "Header — Page toolbar (right)",
        role: "Compact Lucide icon filters or view toggles paired with the 2-click copy button targeting the active route.",
      },
      {
        name: "Content sheet",
        role: "One clean scrolling WorkbenchPage (or full-height table/diff) separated by flat 1px hairline dividers with zero sidebar chrome.",
      },
    ],
    rules: [
      "Reach for Focused Sheet whenever a single artifact or flat list does not justify a persistent sidebar tree.",
      "Keep all page-level filters and actions on the right of the single header bar; never stack secondary full-width bars underneath.",
      "Use real clickable breadcrumbs only on page-to-page drill-down, updating the 2-click copy button to the drilled item's URI.",
    ],
  },
] as const satisfies readonly Recipe[]

export type RecipeId = (typeof RECIPES)[number]["id"]
