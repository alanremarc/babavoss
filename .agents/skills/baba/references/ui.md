# Designing Baba Voss Surface UIs

Read this guide before designing or building any surface's model, views, or React UI (`ui/index.tsx`).

## Core principle: a tool surface beside chat

Baba Voss runs as a **narrow sidekick pane** beside the harness chat (`420px–760px` typical, wider when docked). Model your craft on modern developer/creative tools (Linear, Raycast, Figma, Zed) adapted for a compact pane — never a marketing page or sprawling CRUD dashboard.

- **One focal intent per screen:** Decide the single thing the person came to this tab to inspect or manipulate, and give **75–85% of the viewport** to that primary artifact/stage. Everything else steps back.
- **No chat/handoff ceremony on surfaces:** The conversation already lives in the harness chat. Do **not** add bureaucratic workflow buttons like *"Submit for review"*, *"Send to agent"*, or *"Request review"*. Surface actions exist only to directly mutate domain state or run real domain commands.
- **Zero redundant chrome:** The shell already provides the tab strip, theme, light/dark mode, and navigation shortcuts. Compose every surface cleanly from the kit's 2-layer layout namespaces (`Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`).

## Resource-based models & addressable URIs (OOUX)

Design around **domain objects (resources)**, not abstract "screens" or wizard steps (e.g. `Shader`, `Issue`, `Draft`, `Experiment`, `Canvas`).

1. **Stable, readable routes:** Give every object a clean `at` path (`/aurora` or `/items/12`) and include `at` on list rows so selection, links, refreshes, and `/ show at=…` land directly on it.
2. **Compact 2-click resource copy button:** Because discussion happens in the harness chat, put `<Header.Copy uri={`${address}${resource.at}`} />` (from `babavoss/kit/index.ts`, with `address` from `useTab()`) in the right-hand page toolbar. It stays an icon-only copy button at rest (never printing the URI inline), arms into `Copy?` on the first click, and copies on the second click with a brief check mark. The copied URI works verbatim in chat and in `baba <URI>`.
3. **Coherent object state:** Keep an object's key facts, status vocabulary, and action names identical across `src/surface.ts`, the text view, sidebar rows, and detail views.
4. **Targeted, state-bound actions:** Offer small, direct actions on the specific object only when valid in its current state (e.g. tune parameters, toggle a real domain state, retry a failed job, delete). Avoid catch-all edit forms and rows of disabled buttons.

## Design patterns: hiding secondary info & focusing intent

A minimal surface is not an empty one — it is a **layered** one where secondary controls and metadata stay out of sight until asked for.

### The 4-layer progressive disclosure hierarchy

| Layer | What belongs here | How to present it |
|---|---|---|
| **1. Focal (always visible)** | The primary artifact/stage, active page title (with `Header.Crumb` only on sub-page drill-down), compact `Header.Copy` (right of header), and status only when it changes meaning | Layer 1 `Frame.*` + Layer 2 `Content.*` |
| **2. On-demand (1 click)** | Parameter sliders, filters, view/code switch, overflow actions, inspector panels | Compact toolbar `Popover`, `DropdownMenu`, `Header.Segments`, or `Sidebar.Section` — never permanently stacked form blocks |
| **3. Contextual (hover / focus)** | Row-level quick actions (copy URI, delete, duplicate), timestamps, full descriptions | Reveal on `group-hover` / `focus-visible` (`opacity-0 group-hover:opacity-100 focus-visible:opacity-100`) and `Tooltip` |
| **4. Deep (route / modal)** | Creation forms, destructive confirmations, raw source/JSON, full logs | `Dialog` for short forms/confirmations; child route (`/items/:id`) for deep inspection |

### Interaction standards

- **Direct manipulation over Save forms:** Toggles, sliders, and segmented lenses should reflect immediately on the stage and commit cleanly (e.g. on pointer release for sliders, on click for toggles) rather than forcing edit → Save ceremonies.
- **One primary action at most:** If a view has actions, promote at most one (`variant="default"`); keep all other toolbar buttons `variant="ghost"` or `variant="outline"` and tuck rare actions into a `DropdownMenu`.
- **Keyboard & URL parity:** Keep selected object/lens in `route` (`navigate(route)`) so reload and history work; close popovers/drawers on `Escape`.
- **Quiet empty & inline error states:** Use `Content.Empty` / `Empty` with one calm line and at most one action (no marketing illustrations). Show errors inline where they happen (`Alert` inside the pane/stage with exact detail like line numbers), never crashing the tab.

## 2-Layer Composable Layout System

Design **narrow-first** (`420px–640px`), then let wider panes breathe. Compose every surface in **two steps** from `babavoss/kit/index.ts`: pick **one Layer 1 `Frame.*`**, then fill each of its slots with a **Layer 2** layout from that slot's namespace.

### Layer 1 — `Frame.*` (Outer Screen Shells)

| Namespace | Component | Slots | Use when |
|---|---|---|---|
| `frame/split` | `Frame.Split` | `sidebar`, `headerNav`, `headerTools`, `children` | Collections, settings, docs (`Canvas`, `Settings`, `Guide`). Resizable/hideable sidebar; overlay drawer on `<640px` (never stacked vertically). |
| `frame/canvas` | `Frame.Canvas` | `identity`, `panel`, `toolbar`, `hud`, `children` | Spatial editors, node graphs, shaders, visual boards. 100% stage, bottom-center floating toolbar, opaque floating inspector. |
| `frame/sheet` | `Frame.Sheet` | `headerNav`, `headerTools`, `children` | Zero-sidebar single artifact review (diffs, specs, reports) or flat list → sub-page drill-down (`Template`). |

### Layer 2 — Slot Layouts (Namespaced per Area)

- **`Content.*`** *(fills `Frame.Split`, `Frame.Sheet`, or `Frame.Canvas`)*:
  - `Content.Prose` — Single measured column with flat hairline sections & key-value rows.
  - `Content.List` + `Content.Row` — Edge-to-edge dense hairline rows with hover-revealed actions, tabular meta, and drill chevron.
  - `Content.Split` — Dual-pane horizontal `ResizablePanelGroup` (`>=720px`) that switches to icon `Header.Segments` when narrow — never stacks vertically.
  - `Content.Stage` — 100% full-bleed zero-padding container for canvases, iframes, WebGL, and graphs.
  - `Content.Grid` — `@container` auto-fit gallery strictly for side-by-side visual comparisons/variants.
  - `Content.Empty` — Quiet centered empty state.
- **`Sidebar.*`** *(fills `Frame.Split.sidebar` or `Frame.Canvas.panel`)*:
  - `Sidebar.Tree` + `Sidebar.Group` + `Sidebar.Item` — Default FS-tree navigation with collapsible folders, indent guides, counts, and worktree-persisted fold state.
  - `Sidebar.Section` + `Sidebar.Scrub` — Inspector building blocks: collapsible hairline accordions (`+` for Level-2 optional props) and drag-to-scrub numeric fields (`Shift` = 10×, `↑`/`↓`, `Mixed` placeholder, hover-revealed reset).
  - `Sidebar.List` — Flat searchable feed when items have no folder hierarchy (runs, logs, issues).
- **`Header.*` & `Toolbar.*`**:
  - `Header.Bar`, `Header.Spacer`, `Header.Crumb` (clickable breadcrumbs strictly for sub-page drill-down — never for sidebar folders), `Header.Segments` (pass `icon` for compact icon toggles with instant non-blocking tooltips), `Header.Copy` (2-click icon-only URI copy).
  - `Toolbar.Floating`, `Toolbar.Divider` — Compact floating icon pill for `Frame.Canvas` or stage-local controls (never stack a second edge-to-edge bar).

### Frame & Inspector Rules

- **Pinned sidebar toggle & worktree persistence:** With `useSidebar(storageKey)` + `Frame.Split`, the sidebar toggle lives in the sidebar header and stays at the exact same left/right edge on collapse; collapse state, dragged width, and tree folds persist in `<main-worktree>/.baba/.state/prefs.json` (extra surface prefs via `readPref` / `writePref`).
- **3-state contextual inspector (`Frame.Canvas`):** Adapt to **0 selected** (canvas/grid settings — never a dead empty box), **1 selected** (type-specific sections only + `Sidebar.Scrub` + `+` optional props), and **2+ selected** (alignment tools + honest `Mixed` placeholders). Keep the floating panel opaque (`bg-popover`), pin tools at `bottom-center`, and reveal selection actions (`Duplicate`, `Delete`) only while items are selected.

```tsx
const { side } = useConventions()
const sidebar = useSidebar("my-surface", 640)

return (
  <Frame.Split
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
      <Sidebar.Tree label="Items tree">
        <Sidebar.Group label="Group" storageKey="my-surface.group" count={items.length}>
          {items.map((item) => (
            <Sidebar.Item key={item.at} depth={1} label={item.title} active={item.at === current.at} onClick={() => { navigate(item.at); sidebar.close() }} />
          ))}
        </Sidebar.Group>
      </Sidebar.Tree>
    }
    headerNav={<h1 className="min-w-0 truncate px-1 text-body font-semibold">{current.title}</h1>}
    headerTools={<Header.Copy uri={`${address}${current.at}`} />}
  >
    <Content.Prose title={current.title}>…</Content.Prose>
  </Frame.Split>
)
```

Always keep `h-full min-h-0 flex-1 overflow-hidden` on any custom root so only the intended pane scrolls (zero double vertical scrollbars).

## Visual craft: minimal shadcn + Tailwind

### 1. shadcn primitives + Tailwind first
Solve every UI control with `babavoss/kit/index.ts` (bundled shadcn primitives: `Button`, `Input`, `Textarea`, `Badge`, `Toggle`, `ToggleGroup`, `Popover`, `Dialog`, `Tooltip`, `DropdownMenu`, `Alert`, `Empty`, `ResizablePanelGroup`, plus the 2-layer namespaces `Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`, `useSidebar`, `useNarrow`, `readPref`, `writePref`) + Tailwind utility classes. Do not hand-roll custom dropdowns, modals, or bespoke stylesheets when kit primitives + Tailwind handle it cleanly.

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
- **Compact chrome, Lucide icons with tooltips:** Keep toolbars and rows tight (`h-bar`, `h-row`, `gap-1.5`–`gap-2`, `min-w-0 truncate`). Prefer crisp `lucide-react` icon buttons and icon-mode `Header.Segments` (`{ id, label, icon }`) paired with `Tooltip` over verbose text buttons, giving visual breathing room to the primary artifact instead.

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
