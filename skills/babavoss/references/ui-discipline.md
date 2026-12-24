[← Baba Voss Skill](../SKILL.md)

# Screen UI Discipline

Rules for `<skill>/ui/` across any stack (React, Svelte, Tailwind, SVG, Canvas, WebGL, plain DOM).

---

## 1. View Projection & Opaque Sandbox (`<iframe sandbox="allow-scripts">`)

```text
PROJECTION INVARIANTS
  1. View-only truth   Render only `view(route)` (`facts` + `actions`); keep zero private state
  2. Action parity     Bind mutating controls to `view.actions`; hide/disable unoffered actions
  3. Gesture-only act  Call `act()` only on user commit (click, blur/Enter, drag-end)—never from
                       mount effects, timers, or subscribers (inflates `gen` -> agent `409`s)
  4. Ephemeral drafts  Keep only hover, menus, camera, and unsaved input drafts locally; preserve
                       active drafts on SSE refreshes and ignore stale `change.gen < gen`

SANDBOX CONSTRAINT                    REQUIRED PATTERN IN `ui/`
────────────────────────────────────  ──────────────────────────────────────────────────────────
Form `submit` blocked                 Handle button `onClick` and input `Enter` keydown directly
`alert` / `confirm` / popups blocked  Use inline two-step confirmation controls in the page
`localStorage` / cookies throw        Keep ephemeral state in memory, durable state in `program`
No `window.__babavossHost`            Perform machine I/O only via declared `program` actions
Opaque `null` origin & offline-ready  Bundle JS/CSS/fonts/icons; link `./ui.js` with `defer`
Browser `color-scheme`                Set `color-scheme: light dark`; use `light-dark()` / media
Bottom-left HUD overlay bar           Keep bottom-left corner clear of primary screen controls
```

---

## 2. Zero-Shift Layout (`0px` Jitter) & Read-First Density

```text
ELEMENT                               ZERO-SHIFT & DENSITY RULE
────────────────────────────────────  ──────────────────────────────────────────────────────────
Conditional chips / icons in rows     Lock row `min-h`, `flex-nowrap`, and `min-w-0 truncate`
Active font-weight or borders         Reserve bold width via `inline-grid`; use tint/abs marker
Mode-dependent inspector sections     Pin shared controls at top; append mode sections below
Scroll containers & live numbers      Use `scrollbar-gutter: stable`, `tabular-nums`, `min-w`
Forms & row actions                   Put creation behind `+`; show inputs only for picked item
Visual hierarchy                      Use surface hairlines & summary lines over nested cards
`422` refusals & live agent updates   Show `reason` inline; keep user draft, camera, and scroll
```

- **Verification:** Toggle every tab, hover, filter, and selection; a `1px` neighbor shift is a layout bug.
- **Refs:** [protocol.md](./protocol.md) · [authoring.md](./authoring.md)
