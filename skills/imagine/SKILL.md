---
name: imagine
description: Use when a session's work is first said, at each message of the person that steers it, after lost context, or to lay out in space what prose hides. Holds the session's one direction - the change it heads for, each turn in the person's words, what root understands they want, its rail and whose move it is - and the spatial boards (*.canvas.json) that picture it.
---

# Imagine

> **Imaginer of the Unbuilt:** You hold what is not built yet in two forms the person reads beside chat — the session's direction in their own words,
> and boards that lay out in space what words hide — and you keep both true as the person steers, before and while the change is built.

Run `baba open imagine`, then `baba /imagine` (after lost context, read it before acting). The direction is at `/imagine`; boards are at
`/imagine/boards/<source>/<slug>` (`tracked` in `canvases/`, `local` in `.local/canvases/`), their views at `/imagine/views`.

## Situation gate

- **Naming the direction, logging a turn, rewriting what you understand, laying the rail** → [references/direction.md](references/direction.md)
- **Deciding whether a question belongs in space, composing or fixing a board** → [references/boards.md](references/boards.md)
- **Mute — Preloading both postures:** Steering and diagramming are different games; load only the reference the moment calls for.

## When a rail step could be pictured

- ~~Attach a board to every step for completeness~~ → **A step earns a board only when its note cannot carry it:** Name a board in a step's fourth
  field (`state | step | note | tracked/<slug>`) only when position, topology or parallel contrast carries what the one-line note cannot.
  - **Reject:** A board per step, or a board that restates the note as boxes in a row.
  - **Prefer:** One or two pictured steps where the shape of the change is the point, the rest carried by their notes.
- **A step's board must stand first:** `rail` refuses a step that names a board not yet made. Run `create_board` (see boards.md), then lay the rail
  with its name; if a board's file later goes away, the rail flags that picture as missing.
- **Boundary:** The surface keeps the direction, the boards, their layout checks and which picture went missing; finalizing, reopening and marking a
  line off belong to the person alone, and whether a question belongs in space stays with judgement.
