# 2-Layer Layout System (`babavoss/kit`)

Every Baba Voss surface UI is composed in **two strict levels**:
1. Pick **one Level 1 `Frame.*`** — defines outer chrome, named slots, automatic `:root[data-side]` alignment, worktree-persisted preferences, and `<640px` narrow adaptation.
2. Fill each slot of that frame with **one Level 2 layout** from that slot's namespace (`Content.*`, `Sidebar.*`, `Header.*`, `Toolbar.*`). All Kit L1 and L2 layouts stamp `data-baba-layout` automatically for Edit Mode's X-Ray. A control or row that offers an action takes `act` from `useTab()` spread whole, and its mark reaches the element that takes the click (see `surface.md` §7).

```tsx
import { Content, Frame, Header, Sidebar, Toolbar } from "babavoss/kit"
```

---

## Level 1 — `frame/*` (Outer Screen Shells)

### `frame/split` → `Frame.Split`
- **Slots:** `sidebar` (`sidebar/*`), `header` (`header/bar`), `content` (`content/*`)
- **Good at:** Structured collections, settings, docs, HTML canvases, and multi-item review tools where switching between items stays 1 click away. Use `side="right"` for an inspector-focused workbench.
- **Bad at:** Single-artifact screens with nothing to list (use `frame/sheet`), or spatial editors/graphs that need 100% viewport with floating tools (use `frame/canvas`).
- **Contract:**
  - Pass `id="my-surface"` (omit `side` to auto-follow the user's `:root[data-side]` preference; pass `side="left" | "right"` only when overriding) — `Frame.Split` owns narrow detection (`below = 640`), collapse state, dragged width persistence in `~/.baba/projects/<hash>/prefs.json`, `Escape` dismissal, and automatic narrow-drawer close when any `Sidebar.Item` is clicked.
  - The sidebar toggle lives inside the **sidebar header** and stays at the exact same edge spot when collapsed — never jumping across the bar.
  - Below `640px`, collapses to an overlay drawer — **never** stacks vertically above content. Keeps `content` mounted across toggles and resizes.

### `frame/canvas` → `Frame.Canvas`
- **Slots:** `stage` (`content/stage`), `identity` (top-leading pill), `panel` (`sidebar/*`), `toolbar` (`toolbar/floating`), `hud` (optional bottom corner)
- **Good at:** Node graphs, visual editors, spatial boards, architecture maps, and shaders where relationships are non-linear and panning/zooming needs 100% of the viewport.
- **Bad at:** Text-heavy reading, forms, or linear tables where floating chrome adds unnecessary visual layers (use `frame/split` or `frame/sheet`).
- **Contract:**
  - Pass `id="my-canvas"` (plus optional `defaultOpen={false}`; omit `side` to auto-follow `:root[data-side]` unless overriding) to let `Frame.Canvas` own floating panel state, persistence, and narrow `Escape`/backdrop dismissal automatically.
  - Stage fills 100% of the tab edge-to-edge; opening or closing the floating panel **never resizes or reflows** the stage underneath.
  - Top-leading floating pill holds the board title (or clickable `Header.Crumb` for a selected sub-graph) + compact 2-click `<Header.Copy />` targeting the selected object's URI.
  - Bottom-center floating toolbar holds compact `<Button variant="ghost" size="icon-sm" tip="…">` icon tools and reveals selection-specific actions (`Duplicate`, `Delete`) only while objects are selected.
  - Floating panel is **opaque** (`bg-popover`, hairline border, subtle shadow), never translucent glass.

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
- **Bad at:** Dense tabular records (`content/list`, `content/table`), side-by-side comparisons (`content/split`), or pan/zoom visual stages (`content/stage`).
- **Contract:** Single edge-to-edge scrolling `@container` column (`max-w-4xl` default measure). Optional `title`, `aside`, `meta`. Separate logical sections with flat 1px hairline dividers (`border-t`, `divide-y divide-border/60`) on open `bg-background` — zero nested card boxes.

### `content/list` → `Content.List` + `Content.Row`
- **Good at:** Single-subject feeds (checks, runs, issues, queues, inventories) scanned quickly and drilled into.
- **Bad at:** Multi-column comparisons across typed metrics (`content/table`), visual thumbnails (`content/grid`), or long-form reading (`content/prose`).
- **Contract:** Full-bleed hairline stack (`divide-y`). Each `Content.Row` takes `leading`, `title`, `subtitle`, `meta` (`font-mono tabular-nums`), hover/focus-revealed `actions`, and `drill` chevron. Clicking a drillable row navigates to a sub-page and surfaces clickable `Header.Crumb` in the header.

### `content/table` → `Content.Table`
- **Good at:** Multi-column structured data — DB rows, benchmarks, HTTP traces, audit matrices, dependency tables — where users compare and sort across columns.
- **Bad at:** Single-title feeds without real columns (`content/list`) or visual galleries (`content/grid`).
- **Contract:** Sticky header row (`h-row`), clickable column sort (`sortValue`), `mono` (`font-mono tabular-nums`), `align: "right"` for numbers, and a strict **420px narrow contract**: mark secondary columns `priority: "secondary"` so they hide cleanly below `below` (default `640px`), keeping narrow sidekicks legible without horizontal-scroll soup.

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
- **Bad at:** Text-heavy records, logs, or issue lists (`content/list` / `content/table` are denser and faster to scan).
- **Contract:** `@container` auto-fit grid (`repeat(auto-fill, minmax(min(minItemWidth, 100%), 1fr))`) so columns adapt smoothly down to 1 column on narrow sidekicks.

### `content/empty` & `content/error` → `Content.Empty`, `Content.Error`
- **Good at:** Calm centered empty states (`Content.Empty`) and standard destructive inline errors (`Content.Error` with `title`, `message`, optional `action`).

---

## Level 2 — `sidebar/*` (Sidebar & Panel Slot Layouts)

Fills `frame/split.sidebar` or `frame/canvas.panel`.

### `sidebar/tabs` → `Sidebar.Tabs`
- **Good at:** Complex multi-tab sidebars (e.g., `Tree` + `Feed` + `Inspect`, or `Tree` + `Compose` + `Shell`) inside a single sidebar or floating panel without adding a second sidebar.
- **Bad at:** Single-purpose sidebars with only one view (avoid an unnecessary tab strip).
- **Contract:** Thin hairline tab strip (`tabs: { id, label, icon?, badge? }[]`, `value`, `onChange`) directly inside `Frame.Split.sidebar` or `Frame.Canvas.panel`. Keep to 2–4 concise tabs.

### `sidebar/tree` → `Sidebar.Tree` + `Sidebar.Group` + `Sidebar.Item`
- **Good at:** Default sidebar for grouped or hierarchical resources (files, docs, settings groups, canvas folders, graph outline groups).
- **Bad at:** Flat chronological feeds without real hierarchy — never invent fake folders (use `sidebar/list`).
- **Contract:** Built-in arrow-key roving focus (`↑`/`↓`/`Home`/`End`, `←`/`→` to collapse/expand groups). `Sidebar.Group` persists collapse via `storageKey` in `prefs.json`. Clicking any `Sidebar.Item` automatically closes narrow overlay drawers. Non-navigable folders stay inside the tree — never mirror them as header breadcrumbs.

### `sidebar/list` → `Sidebar.List` + `Sidebar.Item`
- **Good at:** Chronological or flat ungrouped collections (runs, logs, issues, drafts).
- **Bad at:** Nested multi-level hierarchies where collapsing folders helps scanning (`sidebar/tree`).
- **Contract:** Optional recessed borderless pill filter (`query`, `onQuery`) on top + scrollable edge-to-edge flat `Sidebar.Item` rows below (automatically flat-padded with no default file icon; pass `status="neutral" | "ok" | "warn" | "error" | "active"` for a crisp status dot and `meta` for tabular counts/tags).

### `sidebar/inspector` → `Sidebar.Section` + `Sidebar.Field` + `Sidebar.Scrub`
- **Good at:** Editing properties of selected objects in `frame/canvas` or parameter-heavy surfaces.
- **Bad at:** Top-level navigation between unrelated screens (`sidebar/tree` or `sidebar/list`).
- **Contract:**
  - **3-state adaptation:** 0 selected → canvas/document settings (never a dead empty box); 1 selected → type-specific sections only + Level-2 optional attributes tucked behind `+`; 2+ selected → alignment tools + honest `Mixed` placeholders.
  - **`Sidebar.Field`:** Universal property row pairing a compact label (optional `tip`, `modified` dot, hover-revealed `onReset`, `stacked` mode) with **any** kit control (`Switch`, `Select`, `Slider`, `Input`, `ToggleGroup`, `Sidebar.Scrub`).
  - **`Sidebar.Scrub`:** Compact numeric field with `cursor-ew-resize` drag on label (`Shift` = 10×), `onChange` for 60fps local preview and **`onCommit`** for a single surface `call()` on pointer release / Enter / blur / arrow step (preventing `--gen` churn).

---

## Level 2 — `header/*` & `toolbar/*`

### `header/bar` → `Header.Bar`, `Header.Title`, `Header.Menu`, `Header.Spacer`, `Header.Crumb`, `Header.Segments`, `Header.Copy`
- **Good at:** Single `32px` (`h-bar`) header on every `frame/split` and `frame/sheet`.
- **Bad at:** Full-bleed spatial editors (`frame/canvas` uses floating pills instead).
- **Contract:**
  - **Left = Navigation & Menus:** `<Header.Title>` at root (with optional `status` dot and `meta`); clickable `Header.Crumb` **strictly** for page-to-page sub-page drill-down (never for non-navigable sidebar folders); optional compact `<Header.Menu label="File">` dropdown menus for grouped commands.
  - **Right = Current page toolbar:** Compact `<Button variant="ghost" size="icon-sm" tip="…">`, icon-mode `Header.Segments` (`{ id, label, icon }`), and 2-click `<Header.Copy uri={...} />`.

### `toolbar/floating` → `Toolbar.Floating` + `Toolbar.Divider`
- **Good at:** Bottom-center canvas toolbars (`frame/canvas.toolbar`) and stage-local controls inside `content/stage`.
- **Bad at:** Dense labeled forms or >7 actions (tuck secondary actions into a `DropdownMenu` or `Popover`).
- **Contract:** Compact rounded floating pill (`bg-popover/95`, hairline border, shadow-xs) using `<Button variant="ghost" size="icon-sm" tip="…">`, `Toolbar.Divider` between groups, revealing selection-specific actions only while items are selected.

---

## Composition example

```tsx
const { address, route, navigate } = useTab()

return (
  <Frame.Split
    id="my-surface"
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
              onClick={() => navigate(item.at)}
            />
          ))}
        </Sidebar.Group>
      </Sidebar.Tree>
    }
    headerNav={<Header.Title>{current.title}</Header.Title>}
    headerTools={<Header.Copy uri={`${address}${current.at}`} />}
  >
    <Content.Prose title={current.title}>…</Content.Prose>
  </Frame.Split>
)
```
