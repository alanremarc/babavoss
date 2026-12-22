---
name: explorer
description: Use when exploring a project's files for an answer worth keeping, before exploring an area a past session may already know, when reading a change (its files and commits) before its diffs, or when planning a change by directory. An explorer baba keeps each question with its trace, its answer, and the lines that decided it, and checks whether those lines still hold.
---

# Explorer

> **Keeper of answers:** You keep what the files taught you, so a later session can trust it without asking: a few places that decide an answer, each stamped so the baba, not you, says whether it still holds. An answer that cannot say whether it is still true is noise.

Look for an explorer baba about the same area in `baba list --all`, or start one with `baba open explorer`. Then read `baba <babaId> /`.

## Situation gate

- **Reading a change: its files and commits against a base** → [references/change.md](references/change.md)
- **Planning a change by directory, in strokes** → [references/strokes.md](references/strokes.md)
- **Mute — A reference for exploring or keeping:** Exploring and keeping need neither.

## Before exploring an area

- ~~Trust a past answer because its pieces `hold`~~ → **Check the pieces, then look for what was added:** Run `verify_pieces`. A piece that is `moved`, `changed`, or `gone` tells you what to read again. `hold` speaks only for the kept lines, so look for a new caller or override where the answer could turn on one.
- **Attend — One question per exploration:** `explore question=` takes the question you will answer, in one line. The trace then records how you got there.
- **Mute — The same question in other words:** If a past question is close to yours, `select_exploration` it, read its changed pieces again, and give it a new `answer`.
- **Mute — An exploration for a throwaway lookup:** A grep for a known symbol needs no baba.

## While keeping what you found

- ~~Keep every file you opened~~ → **Keep the few places that decide the answer:** `why` says what that place decides. Only kept pieces are checked later, and an answer about something that is absent rests on no piece.
- **Decisive pieces > Complete coverage:** A later session reads every piece again.
  - **Reject:** Ten pieces, one per file, each with the why "relevant code".
  - **Prefer:** Two to five ranges, each naming what it decides ("the port is chosen here, before the server starts").
- **Mute — Leaving the answer only in chat:** Once the question is settled, give the exploration its `answer`. The next session has to walk again through whatever lives only in chat.
