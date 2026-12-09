# Designing Baba Voss Surface UIs

Read this guide before designing or building any surface's model, views, or React UI (`ui/index.tsx`).

## Core principle: a tool surface beside chat

Baba Voss runs as a **narrow sidekick pane** beside the harness chat (`420px–760px` typical, wider when docked). Model your craft on modern developer/creative tools (Linear, Raycast, Figma, Zed) adapted for a compact pane — never a marketing page or sprawling CRUD dashboard.

- **One focal intent per screen:** Decide the single thing the person came to this tab to inspect or manipulate, and give **75–85% of the viewport** to that primary artifact/stage. Everything else steps back.
- **No chat/handoff ceremony on surfaces:** The conversation already lives in the harness chat. Do **not** add bureaucratic workflow buttons like *"Submit for review"*, *"Send to agent"*, or *"Request review"*. Surface actions exist only to directly mutate domain state or run real domain commands.
- **Zero redundant chrome:** The shell already provides the tab strip, theme, light/dark mode, and navigation shortcuts. Start directly with a thin `WorkbenchToolbar` and the content/stage.

## Resource-based models & addressable URIs (OOUX)

Design around **domain objects (resources)**, not abstract "screens" or wizard steps (e.g. `Shader`, `Issue`, `Draft`, `Experiment`, `Canvas`).

1. **Stable, readable routes:** Give every object a clean `at` path (`/aurora` or `/items/12`) and include `at` on list rows so selection, links, refreshes, and `/ show at=…` land directly on it.
2. **Compact 2-click resource copy button:** Because discussion happens in the harness chat, put `<WorkbenchAddress uri={`${address}${resource.at}`} />` (from `babavoss/kit/index.ts`, with `address` from `useTab()`) in the right-hand page toolbar. It stays an icon-only copy button at rest (never printing the URI inline), arms into `Copy?` on the first click, and copies on the second click with a brief check mark. The copied URI works verbatim in chat and in `baba <URI>`.
3. **Coherent object state:** Keep an object's key facts, status vocabulary, and action names identical across `src/surface.ts`, the text view, sidebar rows, and detail views.
4. **Targeted, state-bound actions:** Offer small, direct actions on the specific object only when valid in its current state (e.g. tune parameters, toggle a real domain state, retry a failed job, delete). Avoid catch-all edit forms and rows of disabled buttons.

## Design patterns: hiding secondary info & focusing intent

A minimal surface is not an empty one — it is a **layered** one where secondary controls and metadata stay out of sight until asked for.

### The 4-layer progressive disclosure hierarchy

| Layer | What belongs here | How to present it |
|---|---|---|
| **1. Focal (always visible)** | The primary artifact/stage, active page title (with breadcrumbs only on sub-page drill-down), compact copy button (right of header), and status only when it changes meaning | Main canvas / `WorkbenchPage` + thin header bar (`headerNav` left, `headerTools` right) |
| **2. On-demand (1 click)** | Parameter sliders, filters, view/code switch, overflow actions, inspector panels | Compact toolbar `Popover`, `DropdownMenu`, or `WorkbenchSegments` — never permanently stacked form blocks |
| **3. Contextual (hover / focus)** | Row-level quick actions (copy URI, delete, duplicate), timestamps, full descriptions | Reveal on `group-hover` / `focus-visible` (`opacity-0 group-hover:opacity-100 focus-visible:opacity-100`) and `Tooltip` |
| **4. Deep (route / modal)** | Creation forms, destructive confirmations, raw source/JSON, full logs | `Dialog` for short forms/confirmations; child route (`/items/:id`) for deep inspection |

### Interaction standards

- **Direct manipulation over Save forms:** Toggles, sliders, and segmented lenses should reflect immediately on the stage and commit cleanly (e.g. on pointer release for sliders, on click for toggles) rather than forcing edit → Save ceremonies.
- **One primary action at most:** If a view has actions, promote at most one (`variant="default"`); keep all other toolbar buttons `variant="ghost"` or `variant="outline"` and tuck rare actions into a `DropdownMenu`.
- **Keyboard & URL parity:** Keep selected object/lens in `route` (`navigate(route)`) so reload and history work; close popovers/drawers on `Escape`.
- **Quiet empty & inline error states:** Use `WorkbenchEmpty` / `Empty` with one calm line and at most one action (no marketing illustrations). Show errors inline where they happen (`Alert` inside the pane/stage with exact detail like line numbers), never crashing the tab.

## Sidekick-first responsive layouts

Design **narrow-first** (`420px–640px`), then let wider panes breathe. Measure the tab container with `useNarrow(640)` from `babavoss/kit/index.ts` (`ResizeObserver`, not window width) and CSS container queries (`@container`).

### Rule 1: Sidebars are resizable, hideable, session-persisted FS trees — never stack 2 columns into 1

Never turn `[sidebar | main]` into a vertical `[sidebar above / main below]` single column on narrow widths. Use **`useSidebar(storageKey)` + `WorkbenchSplit`** and **`WorkbenchTree` / `WorkbenchTreeGroup` / `WorkbenchTreeItem`** from `babavoss/kit/index.ts`:

- **Toggle button stays in place:** The sidebar toggle lives inside the **sidebar header** (leading edge when `side === "left"`, trailing edge when `side === "right"`) and remains at that exact same edge of the main header when collapsed — never jumping across the bar.
- **Header split:** The left side of the header (`headerNav`) shows the active page title, and uses clickable **breadcrumbs strictly for page-to-page drill-down** when an opened page navigates into a sub-page — never for non-navigable sidebar folder groups. The right side (`headerTools`) holds the current page's toolbar actions and compact `<WorkbenchAddress />` copy button.
- **Worktree-shared persistence:** Pass a stable `storageKey` so sidebar collapse state, dragged width, and tree group folds persist in the repository's canonical main-worktree cache (`<main-worktree>/.baba/.state/prefs.json`), shared across sessions, ports, and git worktrees. Surfaces can store additional UI preferences there via `readPref` / `writePref` from `babavoss/kit/index.ts`.
- **FS-tree sidebar by default:** Present sidebar navigation as a nested filesystem-style tree of collapsible sections, groups, and entries (`WorkbenchTree` → `WorkbenchTreeGroup` → `WorkbenchTreeItem`) rather than flat card lists.
- **Wide (`!narrow`, `>= 640px`) vs. Narrow (`< 640px`):** Docked in a draggable `ResizablePanelGroup` when wide (keeping the main pane mounted across toggles), and an overlay drawer below `640px` that closes on select (`sidebar.close()`), `Escape`, or backdrop click.

```tsx
const { side } = useConventions()
const sidebar = useSidebar("my-surface", 640)

return (
  <WorkbenchSplit
    containerRef={sidebar.ref}
    narrow={sidebar.narrow}
    open={sidebar.open}
    onToggle={sidebar.toggle}
    onClose={sidebar.close}
    storageKey={sidebar.storageKey}
    side={side}
    sidebarLabel="Items"
    sidebarTitle="Items"
    sidebar={
      <WorkbenchTree label="Items tree">
        <WorkbenchTreeGroup label="Group" storageKey="my-surface.group" count={items.length}>
          {items.map((item) => (
            <WorkbenchTreeItem key={item.at} depth={1} label={item.title} active={item.at === current.at} onClick={() => { navigate(item.at); sidebar.close() }} />
          ))}
        </WorkbenchTreeGroup>
      </WorkbenchTree>
    }
    headerNav={<h1 className="min-w-0 truncate px-1 text-body font-semibold">{current.title}</h1>}
    headerTools={<WorkbenchAddress uri={`${address}${current.at}`} />}
  >
    <Main />
  </WorkbenchSplit>
)
```

### Rule 2: Freeform Canvas for spatial editors, graphs, and visual stages

For editors, node graphs, diagrams, shaders, or boards with non-linear relationships, never trap the stage inside docked chrome or a boxed card above forms. Use **`WorkbenchCanvas`** from `babavoss/kit/index.ts`:

- **100% full-bleed stage:** Fill the entire tab with the pan/zoom canvas; opening or closing floating panels never resizes or reflows the stage underneath.
- **Floating top identity pill:** Board title (or clickable sub-graph breadcrumb) + compact 2-click `<WorkbenchAddress />` dynamically targeting the **selected node/object's URI** when one is selected.
- **Bottom-center floating toolbar:** One compact floating pill of Lucide icon buttons / segments with `Tooltip`s (`Select`/`Pan`, grid, fit-to-view) that reveals contextual selection actions (e.g. `Duplicate`, `Delete`) only when objects are selected.
- **Opaque floating inspector / outline:** Solid `bg-popover` rounded card (never translucent glass that bleeds panning motion into peripheral vision) hovering on `useConventions().side`, switching between Outline and Inspector, collapsing below `640px` (`Escape`/backdrop dismiss) and persisting in `prefs.json`.
- **Inspector craft (3 states + scrubbers + `+` optional fields):**
  - **0 selected:** Show canvas/document settings (grid, snap, reset) — never a dead empty box.
  - **1 selected:** Show identity & status inline popovers, compact 2-column **scrubbable numeric fields** (`cursor-ew-resize` drag on label, `Shift` = 10×, `↑`/`↓`, `Enter`/`Escape`), **type-specific** collapsible sections only, and Level-2 optional attributes tucked behind a `+` button with hover-revealed **Reset** / **Remove**.
  - **2+ selected:** Surface multi-select alignment tools and show honest **`Mixed`** placeholders wherever values differ (editing overwrites all selected).

### Canonical screen recipes & scrolling

Pick the simplest of the 3 canonical recipes that fits:

1. **Sidebar & Content (`WorkbenchSplit` + `WorkbenchTree`):** Collections of resources, settings, and structured documents (`Canvas`, `Settings`, `Guide`).
2. **Freeform Canvas (`WorkbenchCanvas`):** Spatial editors, node graphs, diagrams, shaders, and interactive visual boards.
3. **Focused Sheet (`WorkbenchToolbar` + `WorkbenchPage`):** Zero-sidebar single artifact review (diffs, specs, reports) or flat list → detail drill-down with clickable header breadcrumbs.

Always keep `h-full min-h-0 flex-1 overflow-hidden` on the surface root so only the intended pane scrolls (zero double vertical scrollbars).

## Visual craft: minimal shadcn + Tailwind

### 1. shadcn primitives + Tailwind first
Solve every UI control with `babavoss/kit/index.ts` (bundled shadcn primitives: `Button`, `Input`, `Textarea`, `Badge`, `Toggle`, `ToggleGroup`, `Popover`, `Dialog`, `Tooltip`, `DropdownMenu`, `Alert`, `Empty`, `ResizablePanelGroup`, `WorkbenchToolbar`, `WorkbenchSidebar`, `WorkbenchSplit`, `WorkbenchCanvas`, `WorkbenchTree`, `WorkbenchTreeGroup`, `WorkbenchTreeItem`, `WorkbenchAddress`, `WorkbenchPage`, `WorkbenchSegments`, `WorkbenchEmpty`, `useSidebar`, `useNarrow`, `readPref`, `writePref`) + Tailwind utility classes. Do not hand-roll custom dropdowns, modals, or bespoke stylesheets when kit primitives + Tailwind handle it cleanly.

### 2. Flat hairline hierarchy (max 3 planes, no nested cards)
- **Avoid card-in-card clutter:** Do not wrap every item, section, or control group in bordered `bg-card rounded-xl shadow` boxes. Prefer open `bg-background` with single-pixel hairline dividers (`border-b`, `divide-y divide-border/60`) and negative space.
- **Stick to 3 quiet surface planes:**
  1. **Base (`bg-background`):** Primary stage or document.
  2. **Recessed / subtle fill (`bg-sidebar`, `bg-foreground/[0.04]`–`[0.08]`):** Sidebars, active pills, borderless search/filter inputs.
  3. **Floating (`bg-popover border shadow-md`):** Reserved strictly for `Popover`, `DropdownMenu`, `Dialog`, and narrow overlay drawers.

### 3. Color restraint (95% neutral, 5% signal)
- Never hard-code hex/rgb/hsl colors. Use kit tokens (`background`, `foreground`, `sidebar`, `card`, `popover`, `muted`, `muted-foreground`, `primary`, `secondary`, `accent`, `destructive`, `success`, `warning`, `info`, `border`, `input`, `ring`, `chart-1`…`chart-5`).
- Keep 95% of pixels monochrome neutral; use `primary` sparingly for one focal action or active indicator, and `destructive`/`warning`/`success`/`info` strictly for real status signals (no rainbow pill walls).
- **Canvas, charts & shaders:** Sample live CSS variables from `getComputedStyle(document.documentElement)` and re-sample on `useConventions().mode` or `useShell().appearance` changes.

### 4. Typography, numbers & compact density
- **Kit type scale only:** `text-large` (titles), `text-body` (primary content), `text-meta` (secondary labels, URIs, timestamps), `text-badge` (micro tags) — always `rem`, never literal `px`.
- **Differentiate by contrast, not size:** Use `text-foreground` vs. `text-muted-foreground` and `font-medium` instead of oversized headings or heavy chrome.
- **Tabular numbers:** Always apply `font-mono tabular-nums` to counts, slider values, timings, line numbers, and coordinates so live updates never jitter.
- **Compact chrome, Lucide icons with tooltips:** Keep toolbars and rows tight (`h-bar`, `h-row`, `gap-1.5`–`gap-2`, `min-w-0 truncate`). Prefer crisp `lucide-react` icon buttons and icon-mode `WorkbenchSegments` (`{ id, label, icon }`) paired with `Tooltip` over verbose text buttons, giving visual breathing room to the primary artifact instead.

### 5. Conventions & scoped styles
- Honor `useConventions()` (`motion`, `scale`, `side`, `rail`, `mode`) and CSS variants (`motion-safe:`, `motion-reduce:`, `side-left:`, `side-right:`, `dark:`). Pause/freeze animated shaders and transitions when `motion === "reduced"`.
- Put surface-only CSS in `ui/styles.css` (auto-`@scope`d to the surface's tabs — do not import it from `index.tsx`). Add `@source "../../../node_modules/NAME";` only if a third-party package relies on Tailwind utility classes.

## Prescribed domain libraries

Use shadcn + Tailwind for UI chrome; install these well-maintained React 19 / ESM libraries inside `.baba/` (`bun add NAME`) only for specialized domain renderers:

| Need | Library | Notes |
|---|---|---|
| **UI controls & layouts** | `babavoss/kit/index.ts`, `lucide-react` | Already bundled — install nothing. |
| **Data tables** | `@tanstack/react-table` | Headless sorting/filtering/columns styled with Tailwind & kit tokens. |
| **Large lists / logs (500+ rows)** | `@tanstack/react-virtual` | Smooth scrolling without DOM bloat. |
| **Markdown & prose** | `react-markdown` + `remark-gfm` | Render docs, specs, and writeups cleanly. |
| **Syntax highlighting** | `shiki` | Use `shiki/core` + `shiki/engine/javascript` + specific lang/theme imports for small, synchronous bundles. |
| **Text / code diffs** | `diff` (or `@pierre/diffs`) | Unified diffs on narrow panes; split diffs only when `!narrow`. |
| **Charts** | `recharts` (standard) · `echarts` (dense / scientific) · `d3` (custom SVG) | Size via container (`ResponsiveContainer` / `ResizeObserver`), never fixed widths. |
| **Node graphs & flows** | `@xyflow/react` | Pipelines, state machines, architecture graphs with built-in pan/zoom. |
| **Diagrams from text** | `mermaid` | Flowcharts, sequence, and ER diagrams from declarative text. |
| **2D interactive canvas** | `konva` + `react-konva` (or native Canvas2D) | Spatial boards, annotations, pan/zoom 2D editors. |
| **3D scenes & shaders** | `three` + `@react-three/fiber` + `@react-three/drei` | 3D scenes, custom `ShaderMaterial`, post-processing. Use raw WebGL2 or `twgl.js` for lean single-pass fragment shaders. |
| **Drag & drop / sorting** | `@dnd-kit/core` + `@dnd-kit/sortable` | Accessible list and lane reordering. |
