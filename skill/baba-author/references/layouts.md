# 2-Layer Layout System (`babavoss/kit/index.ts`)

Every Baba Voss surface UI is composed in **two strict levels**:
1. Pick **one Level 1 `Frame.*`** — defines outer chrome, named slots, `useConventions().side`, worktree-persisted preferences, and `<640px` narrow adaptation.
2. Fill each slot of that frame with **one Level 2 layout** from that slot's namespace (`Content.*`, `Sidebar.*`, `Header.*`, `Toolbar.*`).

```tsx
import { Content, Frame, Header, Sidebar, Toolbar, useSidebar } from "babavoss/kit/index.ts"
```

---

## Level 1 — `frame/*` (Outer Screen Shells)

### `frame/split` → `Frame.Split`
- **Slots:** `sidebar` (`sidebar/*`), `header` (`header/bar`), `content` (`content/*`)
- **Good at:** Structured collections, settings, docs, HTML canvases, and multi-item review tools where switching between items stays 1 click away.
- **Bad at:** Single-artifact screens with nothing to list (use `frame/sheet`), or spatial editors/graphs that need 100% viewport with floating tools (use `frame/canvas`).
- **Contract:**
  - Pair with `useSidebar(storageKey, 640)`. Dragged sidebar width and collapse state persist automatically in `<main-worktree>/.baba/.state/prefs.json` across sessions, ports, and git worktrees.
  - The sidebar toggle lives inside the **sidebar header** and stays at the exact same edge spot (left or right, honoring `useConventions().side`) when collapsed — never jumping across the bar.
  - Below `640px`, collapses to an overlay drawer (dismisses on item select via `sidebar.close()`, `Escape`, or backdrop click) — **never** stacks vertically above content.
  - Keeps the `content` slot mounted across toggles and narrow transitions so iframes, WebGL contexts, and scroll positions never reset.

### `frame/canvas` → `Frame.Canvas`
- **Slots:** `stage` (`content/stage`), `identity` (top-leading pill), `panel` (`sidebar/*`), `toolbar` (`toolbar/floating`), `hud` (optional bottom corner)
- **Good at:** Node graphs, visual editors, spatial boards, architecture maps, and shaders where relationships are non-linear and panning/zooming needs 100% of the viewport.
- **Bad at:** Text-heavy reading, forms, or linear tables where floating chrome adds unnecessary visual layers (use `frame/split` or `frame/sheet`).
- **Contract:**
  - Stage fills 100% of the tab edge-to-edge; opening or closing the floating panel **never resizes or reflows** the stage underneath.
  - Top-leading floating pill holds the board title (or clickable `Header.Crumb` for a selected sub-graph) + compact 2-click `<Header.Copy />` dynamically targeting the **selected object's URI**.
  - Bottom-center floating toolbar holds compact Lucide icon tools with instant non-blocking tooltips and reveals selection-specific actions (`Duplicate`, `Delete`) only while objects are selected.
  - Floating panel is **opaque** (`bg-popover`, hairline border, subtle shadow — never translucent glass that bleeds panning motion into peripheral vision), honors `side` (`left`/`right`), starts collapsed below `640px`, and dismisses on `Escape`/backdrop.

### `frame/sheet` → `Frame.Sheet`
- **Slots:** `header` (`header/bar`), `content` (`content/*`)
- **Good at:** Focused single-artifact inspection (spec, diff, build report, greeting/proposal) or flat list → detail sub-page drill-down.
- **Bad at:** Multi-item collections where the person jumps rapidly across items (use `frame/split`).
- **Contract:**
  - Zero sidebar chrome. Single `h-bar` header (`headerNav` left, `headerTools` right) above a full-height `content` slot (`h-full min-h-0 flex-1 overflow-hidden`).
  - Keep filters and actions inside `headerTools` — never stack a second full-width header bar underneath.

---

## Level 2 — `content/*` (Content Slot Layouts)

Fills `frame/split.content`, `frame/sheet.content`, or `frame/canvas.stage`.

### `content/prose` → `Content.Prose`
- **Good at:** Settings, documentation, specs, release notes, summaries, and detail sub-pages after drilling down from a list.
- **Bad at:** Dense tabular records (`content/list`), side-by-side comparisons (`content/split`), or pan/zoom visual stages (`content/stage`).
- **Contract:** Single edge-to-edge scrolling `@container` column (`max-w-4xl` default measure). Optional `title`, `aside`, `meta`. Separate logical sections with flat 1px hairline dividers (`border-t`, `divide-y divide-border/60`) on open `bg-background` — zero nested card boxes.

### `content/list` → `Content.List` + `Content.Row`
- **Good at:** Checks, runs, issues, queues, and filterable inventories scanned quickly and drilled into.
- **Bad at:** Visual thumbnail comparison (`content/grid`) or long-form reading (`content/prose`).
- **Contract:** Full-bleed hairline stack (`divide-y`). Each `Content.Row` takes `leading`, `title`, `subtitle`, `meta` (`font-mono tabular-nums`), hover/focus-revealed `actions`, and `drill` chevron. Clicking a drillable row navigates to a sub-page and surfaces clickable `Header.Crumb` in the header.

### `content/split` → `Content.Split`
- **Good at:** Synchronized dual panes — code + live preview, before/after diffs, shader source + rendered output.
- **Bad at:** Independent multi-page navigation (`frame/split`) or 3+ equal items (`content/grid`).
- **Contract:** Horizontal `ResizablePanelGroup` when container width `>= below` (default `720px`). Below `below`, automatically switches to a single pane with `Header.Segments` (`primaryIcon` / `secondaryIcon`) — **never** stacks two cramped panes vertically.

### `content/stage` → `Content.Stage`
- **Good at:** HTML iframes, pan/zoom node graphs, WebGL shaders, interactive 2D/3D canvases, diagrams, and media previews.
- **Bad at:** Scrolling prose or forms needing comfortable reading margins (`content/prose`).
- **Contract:** Zero internal padding, `flex-1 overflow-hidden`, owns 100% of the content slot. Stage-local toggles float inside `Toolbar.Floating` — never stack a second edge-to-edge header bar.

### `content/grid` → `Content.Grid`
- **Good at:** Side-by-side visual comparisons — shader galleries, image/theme variants, visual diffs.
- **Bad at:** Text-heavy records, logs, or issue lists (`content/list` is denser and faster to scan).
- **Contract:** `@container` auto-fit grid (`repeat(auto-fill, minmax(min(minItemWidth, 100%), 1fr))`) so columns adapt smoothly from multi-column down to 1 column on narrow sidekicks.

### `content/empty` → `Content.Empty`
- **Good at:** Calm centered empty states inside any content slot.
- **Contract:** One quiet sentence (and at most one direct action) — zero marketing illustrations.

---

## Level 2 — `sidebar/*` (Sidebar & Panel Slot Layouts)

Fills `frame/split.sidebar` or `frame/canvas.panel`.

### `sidebar/tree` → `Sidebar.Tree` + `Sidebar.Group` + `Sidebar.Item`
- **Good at:** Default sidebar for grouped or hierarchical resources (files, docs, settings groups, canvas folders, graph outline groups).
- **Bad at:** Flat chronological feeds without real hierarchy — never invent fake folders (use `sidebar/list`).
- **Contract:** Nested collapsible folders (`Sidebar.Group` with `depth`, `count`, indent guides, and `storageKey` persisted in `prefs.json`) and leaf entries (`Sidebar.Item`). Clicking an entry selects it and calls `sidebar.close()` to dismiss narrow drawers. Non-navigable folders stay inside the tree — never mirror them as header breadcrumbs.

### `sidebar/inspector` → `Sidebar.Section` + `Sidebar.Scrub`
- **Good at:** Editing properties of selected objects in `frame/canvas` or parameter-heavy surfaces.
- **Bad at:** Top-level navigation between unrelated screens (`sidebar/tree` or `sidebar/list`).
- **Contract:**
  - **3-state adaptation:** 0 selected → canvas/document settings (never a dead empty box); 1 selected → type-specific sections only + inline `DropdownMenu` pickers + Level-2 optional attributes tucked behind `+`; 2+ selected → alignment tools + honest `Mixed` placeholders (editing overwrites all selected).
  - **`Sidebar.Scrub`:** Compact numeric field with `cursor-ew-resize` drag on label (`Shift` = 10×), click-to-type (`Enter` commit, `Escape` revert, `↑`/`↓` steps), `font-mono tabular-nums`, trailing unit, and hover-revealed reset when `modified`.

### `sidebar/list` → `Sidebar.List`
- **Good at:** Chronological or flat ungrouped collections (runs, logs, issues, drafts).
- **Bad at:** Nested multi-level hierarchies where collapsing folders helps scanning (`sidebar/tree`).
- **Contract:** Optional recessed borderless pill filter (`query`, `onQuery`) on top + scrollable edge-to-edge single-line rows below with status dot and tabular meta.

---

## Level 2 — `header/*` & `toolbar/*`

### `header/bar` → `Header.Bar`, `Header.Spacer`, `Header.Crumb`, `Header.Segments`, `Header.Copy`
- **Good at:** Single `32px` (`h-bar`) header on every `frame/split` and `frame/sheet`.
- **Bad at:** Full-bleed spatial editors (`frame/canvas` uses floating pills instead).
- **Contract:**
  - **Left = Navigation:** Current page title at root; clickable `Header.Crumb` **strictly** for page-to-page sub-page drill-down (never for non-navigable sidebar folders).
  - **Right = Current page toolbar:** Compact Lucide icon buttons and icon-mode `Header.Segments` (`{ id, label, icon }` with instant non-blocking tooltips) + 2-click `<Header.Copy uri={...} />` (icon-only at rest, arms `Copy?` on first click, copies on second click).

### `toolbar/floating` → `Toolbar.Floating` + `Toolbar.Divider`
- **Good at:** Bottom-center canvas toolbars (`frame/canvas.toolbar`) and stage-local controls inside `content/stage`.
- **Bad at:** Dense labeled forms or >7 actions (tuck secondary actions into a `DropdownMenu` or `Popover`).
- **Contract:** Compact rounded floating pill (`bg-popover/95`, hairline border, shadow-xs) using Lucide icons + instant `pointer-events-none` tooltips, `Toolbar.Divider` between groups, revealing selection-specific actions only while items are selected.

---

## Composition example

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
            <Sidebar.Item
              key={item.at}
              depth={1}
              label={item.title}
              active={item.at === current.at}
              onClick={() => {
                navigate(item.at)
                sidebar.close()
              }}
            />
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
