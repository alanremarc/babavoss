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
] as const satisfies readonly Recipe[]

export type RecipeId = (typeof RECIPES)[number]["id"]
