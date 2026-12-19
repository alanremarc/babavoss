# UI Discipline — UI Follows View

Use this guide whenever building or reviewing a skill's optional `ui/` directory.

---

## 1. Vendor Freedom, Protocol Discipline

Because every skill runs in its own browser origin at `http://<skill>.<pageId>.localhost:7777/` root `/`, **`ui/` is completely stack-agnostic**:

- **Default choice:** Use the embedded **`babavoss/ui` + `babavoss/styles.css`** kit (Tailwind v4, shadcn/Radix primitives, 2-layer `Frame.*` layouts, live OKLCH theme tokens — see [ui-kit.md](./ui-kit.md)).
- **Vendor freedom:** Or use Three.js, PixiJS, HTML5 Canvas, SVG, WebGL/WebGPU, Svelte, Solid, WASM, or vanilla DOM — whatever fits the domain best. Custom canvases can also compose inside `Frame.Canvas`.

Freedom of rendering stack comes with **seven strict architectural rules**.

---

## 2. The Seven Rules of UI-Follows-View

### Rule 1 — Render `facts`, Never Private Model State
- The UI renders exclusively from the `ViewSnapshot` returned by `view(route)` (and live updates pushed by the leader/daemon).
- If the person can see a piece of domain truth on screen, the agent MUST be able to see the same truth in `view(route).facts`. Hidden domain data creates a split-brain between human and agent.

### Rule 2 — Gate Controls on Offered `handles`
- Every interactive control (button, form submit, drag-drop target, context menu item) maps directly to a named handle in `view(route).handles`.
- If a handle is absent from `view(route).handles`, disable or hide its control — never invent UI-only mutations that bypass `act()`.

### Rule 3 — Gesture-Only Writes
- Call `act(handle, payload)` **only** in response to an explicit user gesture (click, submit, keypress, confirmed drag).
- **Never** fire `act()` inside mount effects, render loops, timers, resize observers, or `view()` listeners. Mount-time writes corrupt `gen`, race with the agent (`409` storms), and break deterministic `save.json` replay.

### Rule 4 — Zero Shadow Domain State
- Domain state lives in one place: `surface.ts`, serialized by `dump()` / `load()`.
- Ephemeral UI-only state (hover highlight, open dropdown, canvas camera pan/zoom, in-progress text draft before submit) may stay local to the UI component — **never** mirror or diverge durable domain entities in React state, Redux, or `localStorage`.

### Rule 5 — Leader & Follower Parity
- Under the **Single Active Leader Lease**, a second browser tab on the same `(session, skill)` connects as a **follower** (unless it steals the lease).
- Route UI reads through the surface view subscription and UI writes through the active `act()` dispatcher (which forwards transparently to the leader when this tab is a follower). Never assume the local tab is the only viewer or writer.

### Rule 6 — Spatial Invariance (Zero Layout Jumps)
Conditional state must never alter intrinsic box geometry; reserve the envelope or render out-of-flow.

- **Conditional inline chips or icon buttons beside text**
  - *Naive:* Mount `{flag && <Chip className="h-5" />}` or a `size-5` reset button beside `16px` (`text-body`) text, swelling line height and wrapping onto a second line.
  - *Leap:* Lock the parent row track with `min-h-5` + `flex-nowrap` + `min-w-0 truncate` (or cap inline chips at `h-4`) so mounting/unmounting adornments adds `0px` to row height.
- **Weight, border, or indicator toggles on flow siblings**
  - *Naive:* Flip `active ? "font-medium" : "font-normal"`, mount `border-l-2`, or reserve an invisible inline gap for a conditional badge/dot inside a horizontal sequence (`A › B › C`), causing either sibling jumps or asymmetric holes that overshoot underlines.
  - *Leap:* Reserve space vertically (`min-h-5`) or at a trailing edge — never as an invisible hole inside an inline chain. For horizontal tabs/chains, stack an `inline-grid` `invisible` `aria-hidden` `font-medium` ghost copy for bold-on-active, float conditional counts/dots out-of-flow (`absolute` top-right superscript inside existing padding) or render the zero-state quietly, and use fixed padding + tint fills (`bg-primary/12`) for toggles.
- **Mode- or layer-specific sections above shared controls**
  - *Naive:* Put a context-only section (e.g., `Workspace`) above shared sections (`Appearance`, `Interface`) so switching tabs shifts everything below.
  - *Leap:* Order invariant-first: pin shared anchors at the top and append context-specific blocks below.
- **Scrollbars or dynamic readouts resizing containers**
  - *Naive:* Let an `8px` scrollbar pop in/out or proportional digits (`95%` → `100%`) shift centered columns and neighboring controls.
  - *Leap:* Put `stable-gutter` (`scrollbar-gutter: stable`) on primary scroll sheets and `tabular-nums` + `min-w-[Xch]` on live readouts.
- **Verification Wince:** Toggle every tab, filter, override, and hover state while watching unchanged siblings — any `1px` movement in an unrelated element fails the layout contract.

### Rule 7 — Read-First, Act-on-Demand (No CRUD Form Walls)
Agents populate skills through CLI calls; humans open pages to scan truth, judge quality, and intervene surgically.

- **Permanent creation & per-row edit forms**
  - *Naive:* Fill the sidebar with always-open creation forms and render an `<Input>` + action buttons inside every checklist or finding row.
  - *Leap:* Put creation behind a quiet `+` trigger (or popover/dialog) and disclose edit/sign/record inputs only on the single selected item.
- **Box-in-box cards & pill chrome**
  - *Naive:* Wrap prose, code excerpts, and checklists in stacked `rounded-xl border bg-card` containers with `Badge` pill piles and internal CAS counters (`gen N`) in primary headers.
  - *Leap:* Render sheets directly on `bg-background` (`max-w-2xl`, `stable-gutter`) separated by `border-border-subtle` hairlines and `2px` status gutters (`bg-success`/`bg-warning`/`bg-destructive`). Reserve `bg-card` for floating panels and spatial canvas nodes; collapse status counts into one tabular mono readout (`4 pass · 2 pending`).

---

## 3. Headless Guard & Bundle Hygiene

- Always lazy-load or guard `ui/` behind `if (!window.__SURFACE_HEADLESS)` so Lightpanda and Worker headless runs never pay UI parse/init cost or fail on missing WebGL/canvas APIs.
- Keep route switching synchronized with the current route (`view(route)`) so when the agent navigates or inspects a route, the person can jump straight to the same route.
- Show clear, non-destructive feedback on `422` refusals (render `reason` inline) and live re-renders when the agent advances `gen` while the person is watching.
