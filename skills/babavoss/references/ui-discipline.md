# What Every Screen Must Obey

Read this whenever you build or review a skill's `ui/`. Draw it with whatever fits: the [`babavoss/ui` kit](./ui-kit.md) by default, or Three.js, PixiJS, Canvas, SVG, WebGL, Svelte, WASM, or plain DOM. Every baba has its own origin, so any library works. These seven rules hold for all of them.

---

### Rule 1 — Show `facts`, Nothing Private
Draw only what `view(route)` returned. If the person can see something about the work, the agent must be able to read it in `facts`.

### Rule 2 — Offer What the View Offers
Every control stands for one action in `view(route).actions`. If the action is not offered, disable or hide the control. Never change anything around `act()`.

### Rule 3 — Act Only on a Gesture
Call `act()` when the person clicks, submits, presses a key, or drops something. Never call it from a mount effect, a render loop, a timer, or a view listener: those writes advance `gen` behind everybody's back and turn the agent's next action into a `409`.

### Rule 4 — Keep No Copy of the State
The state lives in `blueprint.ts`. The screen may keep what is only about the screen: hover, an open menu, camera position, a draft that is not submitted yet. Never keep a copy of the work in React state, a store, or `localStorage`.

### Rule 5 — The Host Runs It, Not Your Tab
No tab runs a baba: the host does, and every tab shows that one run. Read and act only through `useBaba` or the bridge. Keep in the tab only what belongs to that one screen, such as scroll or half-typed text. What an agent should know belongs in the state.

### Rule 6 — Spatial Invariance (Zero Layout Jumps)
Conditional state must never alter intrinsic box geometry; reserve the envelope or render out-of-flow.

- **Conditional inline chips or icon buttons beside text**
  - *Naive:* Mount `{flag && <Chip className="h-5" />}` or a `size-5` reset button beside `16px` (`text-body`) text, swelling line height and wrapping onto a second line.
  - *Leap:* Lock the parent row track with `min-h-5` + `flex-nowrap` + `min-w-0 truncate` (or cap inline chips at `h-4`) so mounting/unmounting adornments adds `0px` to row height.
- **Weight, border, or indicator toggles on flow siblings**
  - *Naive:* Flip `active ? "font-medium" : "font-normal"`, mount `border-l-2`, or reserve an invisible inline gap for a conditional badge/dot inside a horizontal sequence (`A › B › C`), causing either sibling jumps or asymmetric holes that overshoot underlines.
  - *Leap:* Reserve space vertically (`min-h-5`) or at a trailing edge — never as an invisible hole inside an inline chain. For horizontal tabs/chains, stack an `inline-grid` `invisible` `aria-hidden` `font-medium` ghost copy for bold-on-active, float conditional counts/dots out-of-flow (`absolute` top-right superscript inside existing padding) or render the zero-state quietly, and use fixed padding + tint fills (`bg-primary/12`) for toggles.
- **Mode- or layer-specific sections above shared controls**
  - *Naive:* Put a context-only section (e.g., `Home`) above shared sections (`Appearance`, `Interface`) so switching tabs shifts everything below.
  - *Leap:* Order invariant-first: pin shared anchors at the top and append context-specific blocks below.
- **Scrollbars or dynamic readouts resizing containers**
  - *Naive:* Let an `8px` scrollbar pop in/out or proportional digits (`95%` → `100%`) shift centered columns and neighboring controls.
  - *Leap:* Put `stable-gutter` (`scrollbar-gutter: stable`) on primary scroll sheets and `tabular-nums` + `min-w-[Xch]` on live readouts.
- **Verification Wince:** Toggle every tab, filter, override, and hover state while watching unchanged siblings — any `1px` movement in an unrelated element fails the layout contract.

### Rule 7 — Read-First, Act-on-Demand (No CRUD Form Walls)
Agents fill a baba through the CLI. People open it to see what is true, to judge, and to change one thing.

- **Permanent creation & per-row edit forms**
  - *Naive:* Fill the sidebar with always-open creation forms and render an `<Input>` + action buttons inside every checklist or finding row.
  - *Leap:* Put creation behind a quiet `+` trigger (or popover/dialog) and disclose edit/sign/record inputs only on the single selected item.
- **Box-in-box cards & pill chrome**
  - *Naive:* Wrap prose, code excerpts, and checklists in stacked `rounded-xl border bg-card` containers with `Badge` pill piles and internal counters (`gen N`) in primary headers.
  - *Leap:* Render sheets directly on `bg-background` (`max-w-2xl`, `stable-gutter`) separated by `border-border-subtle` hairlines and `2px` status gutters (`bg-success`/`bg-warning`/`bg-destructive`). Reserve `bg-card` for floating panels and spatial canvas nodes; collapse status counts into one tabular mono readout (`4 pass · 2 pending`).

---

## Also

- Mount only if `!window.__BABA_HEADLESS`, so a baba without a tab never loads the screen.
- Follow the route: when the agent works on a route, the person should reach the same one in one click.
- Show the `reason` of a `422` next to the control that caused it, and let changes by the agent appear while the person watches.
