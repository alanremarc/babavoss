# UI Discipline — UI Follows View

Use this guide whenever building or reviewing a skill's optional `ui/` directory.

---

## 1. Vendor Freedom, Protocol Discipline

Because every skill runs in its own browser origin at `http://<skill>.<pageId>.localhost:7777/` root `/`, **`ui/` is completely stack-agnostic**:

- **Default choice:** Use the embedded **`babavoss/ui` + `babavoss/styles.css`** kit (Tailwind v4, shadcn/Radix primitives, 2-layer `Frame.*` layouts, live OKLCH theme tokens — see [ui-kit.md](./ui-kit.md)).
- **Vendor freedom:** Or use Three.js, PixiJS, HTML5 Canvas, SVG, WebGL/WebGPU, Svelte, Solid, WASM, or vanilla DOM — whatever fits the domain best. Custom canvases can also compose inside `Frame.Canvas`.

Freedom of rendering stack comes with **five strict architectural rules**.

---

## 2. The Five Rules of UI-Follows-View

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

---

## 3. Headless Guard & Bundle Hygiene

- Always lazy-load or guard `ui/` behind `if (!window.__SURFACE_HEADLESS)` so Lightpanda and Worker headless runs never pay UI parse/init cost or fail on missing WebGL/canvas APIs.
- Keep route switching synchronized with the current route (`view(route)`) so when the agent navigates or inspects a route, the person can jump straight to the same route.
- Show clear, non-destructive feedback on `422` refusals (render `reason` inline) and live re-renders when the agent advances `gen` while the person is watching.
