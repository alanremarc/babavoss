---
name: canvas
description: Show the person a declarative spatial board in Baba Voss — composing positioned widgets whose contents are nested React view trees (built-in standard library + custom canvases/views/*.tsx) driven by reactive board/widget state, with auto-sizing, relative placement, nested drill-down links, and layout diagnostics.
---

# Canvas

Canvas is a Baba Voss skill surface that renders **declarative spatial boards (`*.canvas.json` v2)** where every positioned widget mounts a composable React component tree — either from the built-in standard library or from project-local custom React views (`canvases/views/*.tsx` & `.local/canvases/views/*.tsx`).

## Where boards & custom views live

- **Tracked (shared in Git):** `canvases/<slug>.canvas.json` and `canvases/views/<Name>.tsx`
- **Local (worktree-only, ignored by Git):** `.local/canvases/<slug>.canvas.json` and `.local/canvases/views/<Name>.tsx`

## Core mental model

1. **Spatial wall:** Positions widgets (`id`, `x, y, w, h, z`, `chrome: "sheet" | "note" | "bare" | "frame"`, `title`, `tag`, `salience`, `tone`, `link`) and directional `edges`.
2. **Declarative component tree (`view`):** Each widget renders a JSON `ViewNode` hierarchy (`{ type, props, children, when }`).
3. **Reactive state → props:** Boards (`board.state`) and widgets (`widget.state`) hold plain JSON state.
   - Read into any prop: `{ "$": "mode" }` (widget state, falling back to board state) or `{ "$board": "selectedCommit" }` (explicit board scope).
   - Conditional visibility: `when: { state: "mode", eq: "before" }` (`eq`, `neq`, `in`, `truthy`, `falsy`).
   - Interactive controls write state via `bind: "mode"` or `bind: "board.selectedCommit"` (e.g. `Segmented`, `Tabs`, `Toggle`, `Select`, `Table` `bindRow`, `Button` `set`/`value`).
4. **Custom React views:** Drop any React `.tsx` component in `canvases/views/MyView.tsx` or `.local/canvases/views/MyView.tsx` (importing `react`, `lucide-react`, or `babavoss/kit/index.ts`), then reference `"type": "custom/MyView"` inside any widget tree and pass reactive props from state. Edits hot-reload automatically.

## Standard Library (introspect live at `/views`)

Run `baba /canvas/views` to see the exact prop schema for every built-in view and every discovered `custom/*` view:

- **Layout:** `Stack`, `Grid`, `Split`, `Scroll`, `Tabs`
- **Text & Diagram:** `Heading`, `Text`, `Markdown`, `Badge`, `Callout`, `Divider`, `Topic`, `Pill`
- **Data & Evidence:** `Metric`, `KeyValue`, `Table` (sortable; supports `bindRow` for cross-widget selection), `BarList`, `Diff`, `Code`, `Sequence`, `Contrast`
- **Interactive Controls:** `Segmented`, `Toggle`, `Select`, `Button`
- **Media / Escape Hatch:** `Image`, `Html`

## Operating Canvas via `baba`

1. **Always open/acknowledge first:**
   - `baba open canvas` — required before reading or editing Canvas; opens the tab (or acknowledges it if the person already opened it) and prints `agent: <Name>` (your session's Northern name — briefly introduce yourself by it on first use so the person can match this chat to their Baba Voss window)
   - `baba /canvas` — list boards & custom views
   - `baba /canvas/views` — list all stdlib & `custom/*` views with prop schemas
2. Create or compose a board:
   - `baba /canvas create_board source=local name=my-board title="My Board"` (pass `--gen <N>` before the path when guarding overwrites/deletes)
   - **Zero-math placement + auto-sizing:** Use `place_near` with `anchor`, `relation=right|left|below|above|inside`, `align=start|center|end`, `gap=40`, and `w=0 h=0` (auto-sized from `view`!).
   - Pass a declarative `view` JSON tree (or `markdown` shorthand for quick sticky notes/cards), plus optional `state` JSON.
   - Update a widget's tree/props without moving it via `set_view`; patch reactive state via `set_state`.
   - Wrap related widgets snugly with `fit_frame members=a,b,c`.
   - Link a widget to a deeper board via `link id=<id> target=/boards/local/<other>` (adds header breadcrumbs).
   - Connect flow with `connect from=<a> to=<b> label="..." style=solid|dashed|branch route=curve|ortho`.
3. For large boards, you may also write `<name>.canvas.json` directly on disk (Canvas watches both directories live and validates layout & unknown view types automatically).
4. Point the person directly at the board: `baba show /canvas/boards/local/<slug>`.

## Composition principles

- **One question per wall:** Keep each board scannable (≤ 12 primary widgets); drill deeper via `link`.
- **Salience hierarchy:** Reserve `salience="foreground"` for the 1–3 pivotal widgets; use `salience="background"` for supporting context.
- **Prefer stdlib + custom `.tsx` over raw HTML:** Compose `Stack`/`Grid`/`Metric`/`BarList`/`Table`/`Diff`/`Sequence` for structured exhibits, and drop a `.tsx` file in `views/` whenever custom visual logic helps comprehension.
- **Clean geometry:** Check `layout.overlaps`, `layout.straddling`, and `layout.crossings` in the board view; run `resolve_overlaps` if anything collides.
