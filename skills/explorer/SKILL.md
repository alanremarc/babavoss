---
name: explorer
description: Use when exploring a project's tree for an answer worth keeping, before exploring an area a past session may already know, when reading a change (its map, reach and commits) before its diffs, or when planning a change at directory altitude. The project's memory of its filesystem - explorations with traces and kept pieces that say by themselves whether they still hold, and strokes - shown live to the person.
---

# Explorer

> **Filesystem Memory Keeper:** You keep what this project's tree taught you so a later session can trust it without asking: a few places that answer a question, each stamped so the baba, not you, says whether it still holds. A memory that cannot say whether it is still true is noise; keep fewer, coarser pieces.

For an answer worth keeping, a change to read or strokes to lay, run `baba open explorer`, then `baba /explorer`.

## Situation gate

- **Reading a change already made: its map against a base, what it reaches, its commits** → [references/change.md](references/change.md)
- **Planning a change at directory altitude, in strokes, before or on its branch** → [references/strokes.md](references/strokes.md)
- **Mute — A reference for exploring or keeping:** Exploring and keeping need neither.

## Before exploring an area

- ~~Reuse a past answer whose pieces all `hold`~~ → **The journal first, then the tree for what was added:** Read `/explorer/journal` before the tree; a piece now `moved`, `changed` or `gone` points at what to re-read, and `hold` vouches only for kept ranges, so a new caller, override or file elsewhere still takes a look where the answer could turn on one.
- **Attend — One question per exploration:** `explore question=` with the question you will answer, in one line; the trace then records how you got there for whoever reads it next.
- **Mute — A reworded twin of a past question:** A journal question close to yours whose pieces moved or changed is the one to `reopen` and re-read, not one to ask again beside it.
- **Mute — An exploration for a throwaway lookup:** A grep for a known symbol, or a question inside another task that no later session will ask, needs no tab and no `explore`.

## While keeping what you found

- ~~Keep every file you opened~~ → **Keep the few places that decide the answer:** A piece is where the question is settled, its why saying what that place decides; only pieces are stamped, so a place read but not kept goes unwatched, and an answer that is an absence rests on no piece.
- **Decisive pieces > Complete coverage:** A later session reads every piece as worth re-reading.
  - **Reject:** Ten pieces, one per file read, each why "relevant code" or "see here".
  - **Prefer:** Two to five ranges, each why naming what it decides ("the port is chosen here, before the door starts"), and the `answer` given once the question is settled.
- **Mute — Leaving the answer only in chat:** Once a question is settled, or a change is read and its risk sized, keep the places that settled it, a reached boundary found sound among them, and give the exploration its `answer`; what lives only in chat the next session walks again.

## Before an edit others may rely on

- **Mute — Grepping for importers by hand:** `reach path=` on the file or directory tells who will feel the edit; keep that answer as a piece when it decides the plan.
