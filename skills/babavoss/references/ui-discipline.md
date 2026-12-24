# What Every Screen Must Obey

Read this whenever you build or review a skill's `ui/`. Draw it with whatever fits: React, Svelte, Tailwind, SVG, Canvas, Three.js, WebGL, WASM, or plain DOM. These rules hold for all of them.

---

### Rule 1 — Show the View, Nothing Private
Draw only what `view(route)` returned. If the person can see something about the work, an agent must be able to read it in the text.

### Rule 2 — Offer What the View Offers
Every control stands for one action in `view.actions`. If the action is not offered, disable or hide the control. Never change anything around `act()`.

### Rule 3 — Act Only on a Gesture
Call `act()` when the person clicks, types and leaves a field, presses a key, or drops something. Never call it from a mount effect, a render loop, a timer, or a subscriber: those writes advance the gen behind everybody's back and turn an agent's next action into a `409`. Send one action when a drag ends, not one for each move.

### Rule 4 — Keep No Copy of the State
The state lives in the program. The screen keeps only what is about the screen: hover, an open menu, the camera, words not saved yet. Never keep the work in component state or a store.

- **Others change the session while the person types.** Keep their unsaved words when a new view arrives, and drop them when they save or press Escape.
- **Answers can arrive out of order.** Never replace a view with one of a lower gen.

### Rule 5 — Know What the Frame Forbids
A screen runs in `<iframe sandbox="allow-scripts">`, with an origin of its own that no page shares. What fails there, fails without a message:

- **No submit events.** Handle a click on the button and Enter in the field, never `onSubmit`.
- **No `alert`, `confirm`, `prompt`, popups, or downloads.** Ask inside the page, for example with a button that turns into "Remove all 5 cards".
- **No `localStorage`, `sessionStorage`, or cookies.** Reading them throws. What must last belongs in the session.
- **No host calls.** If the screen needs one, add an action to the program that makes it.
- **No network it can count on.** Bundle scripts, styles, icons, and fonts, and link them relatively. Load the script with `defer` instead of `type="module"`, which needs the server to allow other origins.
- **Light and dark come from the browser.** Set `color-scheme: light dark`, and use `light-dark()` or `prefers-color-scheme`.
- **The HUD's bar floats at the bottom left.** Keep controls out of that corner.

### Rule 6 — Nothing Jumps
What appears on a condition must never move its neighbours. Reserve its space, or draw it out of the flow.

- **Chips or icon buttons beside text**
  - *Naive:* Mount `{flag && <Chip className="h-5" />}` beside a 16px line, which swells the row and wraps it.
  - *Leap:* Lock the row with `min-h-5`, `flex-nowrap`, and `min-w-0 truncate`, so a chip adds `0px` to its height.
- **Weight, border, or marker toggles on siblings**
  - *Naive:* Flip `font-medium` and `font-normal`, mount `border-l-2`, or leave an invisible gap inside a row for a dot that may come.
  - *Leap:* Stack an invisible bold copy in an `inline-grid`, float counts and dots with `absolute` inside existing padding, and show toggles by a tint.
- **Sections that depend on a mode, above shared controls**
  - *Naive:* Put the section that comes and goes on top, so each switch moves everything below.
  - *Leap:* Pin what is always there to the top, and append the rest.
- **Scrollbars and live numbers**
  - *Naive:* Let a scrollbar pop in, or `95%` become `100%`, and shift what stands beside it.
  - *Leap:* Put `scrollbar-gutter: stable` on the main scroll area, and `tabular-nums` with a `min-width` on live numbers.
- **Check:** Toggle every tab, filter, and hover while you watch the siblings that should not change. A move of `1px` is a bug.

### Rule 7 — Read First, Edit on Demand
Agents fill a session through the CLI. People open it to see what is true, to judge, and to change one thing.

- **Fields that are always open**
  - *Naive:* Fill the sidebar with inputs for new items, and put an input and buttons on every row.
  - *Leap:* Put adding behind one `+`, and show the fields of the one item that is picked.
- **Boxes in boxes**
  - *Naive:* Wrap prose and lists in stacked bordered cards with piles of badges, and print the gen in the header.
  - *Leap:* Draw on the background with hairlines between sections. Keep cards for floating panels and things on a canvas, and collapse counts into one line (`4 pass · 2 pending`).

---

## Also

- Show the `reason` of a `422` next to the control that caused it, and keep what the person typed so they can mend it.
- Let an agent's change appear while the person watches, without moving their camera, scroll, or focus.
- When an agent works on a route, the person should reach the same one in one click.
