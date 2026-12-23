---
name: author
description: >-
  Use when the design of babavoss itself changes: its model, its words, its contract, or the shell. One author baba in
  a git worktree keeps the round's goal and proposals beside that worktree's `docs/DESIGN.md` and its running shell.
---

# author

> One round of design is one git worktree with one author baba in it. The worktree holds the draft: `docs/DESIGN.md` and the shell's code. The baba holds what git does not: the goal, each proposal, and why it was settled or dropped.

## When starting or joining a round

- **Attend — One round, one baba:** Run `baba list --all` in the worktree first. Make one with `baba open author` only if the worktree has none.
- **Attend — A worktree of its own:** A round never runs in the main checkout. If the branch did not start from `main`, say so with `base ref=<branch>`.
- **Attend — Goal first:** Set `goal` in the person's words before the first proposal.

## When the design changes

- **Attend — Propose before you write:** State each change as one `propose`, one sentence that can be settled or dropped alone, with `section=` when it is about one.
- **Attend — The draft is the files:** Change `docs/DESIGN.md` and the shell with your own tools, or one section's text with `edit`. The baba shows both ways at once.
- **Attend — Settled means written:** Before `settle`, make `docs/DESIGN.md` say it. After `drop`, take its text out again.
- **Mute — Deciding for the person:** `settle` and `drop` only on their word, and `why=` in their words.
- **Mute — The design inside a proposal:** A proposal names the change. Its text lives in `docs/DESIGN.md`.

## When the shell changes

- **Attend — Show it:** After a change to `frontend/` or `backend/`, run `build`, then give the person the baba's URL: its `Shell` tab shows this worktree's Baba Studio.
- **Boundary:** `build` runs `scripts/preview.ts`, on a spare port with its own data in `.local/preview/`. It never touches port `7777` or `~/.babavoss`.
