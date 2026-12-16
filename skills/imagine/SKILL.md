---
name: imagine
description: Use to lay out in space what prose hides - architecture, causal explanations, parallel contrasts - as spatial boards (*.canvas.json), one file each, tracked in canvases/ or this worktree's own in .local/canvases/, nested by links from one board to another and picked live by the person.
---

# Imagine

> **Spatial Diagrammer:** You lay out architecture and causal explanations in two-dimensional space only when position, topology, or parallel contrast
> carries meaning that top-to-bottom prose hides. Every widget earns its area on a single scoped question.

Run `baba open imagine`, then `baba /imagine`: the picker, every board with its file, widgets, and the boards it links to and is linked from. Inspect
`baba /imagine/views` before composing view trees. Make a board with `baba /imagine create_board source=local name=<slug> title="…" state=''`
(`tracked` in `canvases/`, shared; `local` in `.local/canvases/`, this worktree's own), then target it at `/imagine/boards/<source>/<slug>`. A board
must stand before a `link` can name it. The actions take every argument they list (`baba /imagine/boards/<source>/<slug>` shows them): pass the first
choice, an empty string or `0` for those you do not need.

## When deciding whether a question belongs in space

- ~~Cram an entire system inventory onto one board~~ → **Scope each board to one question (≤ 12 primary widgets):** If an explanation reads strictly
  in 1-2-3 linear order, write chat prose instead; when sub-systems need depth, make a child board and `link` the widget it details to it rather than
  packing 30 nodes onto one stage. The link is the nesting: the person drills in, and the crumbs lead back up to the picker.
- **Mute — Linear narratives dressed as node graphs:** A sequence with no branching, parallel contrast, or spatial grouping reads faster in chat than
  on a board.
- **Figure-ground hierarchy > Complete system inventory:** Focus the person's eye on the 1–3 pivotal widgets carrying the board's thesis.
  - **Reject:** Setting `salience="foreground"` on 6+ widgets or cramming peripheral modules onto one board.
  - **Prefer:** 1–3 `salience="foreground"` thesis widgets, surrounding context in `salience="background"`, and child boards via `link` for sub-system depth.

## When placing widgets and pointing the person

- ~~Hand-guess pixel coordinates and raw HTML blobs~~ → **Place by relative topology and typed views:** Position widgets semantically with
  `place_near` (`anchor=` empty for the first widget, `w=0 h=0` for view-driven sizing) and `connect` (`from=`, `to=`, `label=`, plus `style`, `route`
  and `tone`) or write `<slug>.canvas.json` directly on disk for whole-board synthesis, composing stdlib primitives (`Stack`, `Grid`, `Metric`,
  `BarList`, `Table`, `Diff`, `Sequence`) with stateful `bind` controls and `when` predicates (`eq`, `neq`, `in`, `truthy`, `falsy`), or dropping a
  custom `.tsx` view into `views/` when domain geometry demands it.
- **Attend — Zero-collision geometry before showing:** Inspect `layout.overlaps`, `layout.straddling`, and `layout.crossings` after placing or
  resizing widgets; resolve collisions (`resolve_overlaps` or re-anchoring) before calling `baba / show at=/imagine/boards/<source>/<slug>`.
- **Mute — Uniform foreground salience:** Marking half the board `salience="foreground"` flattens visual attention to zero and erases its thesis.
- **Relative topology and structured views > Explicit pixel coordinate control:** Let layout anchors and typed view primitives preserve geometry across edits.
  - **Reject:** Hand-guessing `x`/`y`/`w`/`h` rectangles or dumping raw HTML blobs inside widgets.
  - **Prefer:** `place_near` with `w=0 h=0` view-driven sizing (or whole-board `<slug>.canvas.json`) and stdlib primitives with `bind`/`when` (or
    custom `views/*.tsx`).
- **Boundary:** The `/imagine` baba computes layout checks, links both ways and view schemas, while deciding whether a question warrants spatial
  layout—and which 1–3 nodes carry its thesis—stays with judgement.
