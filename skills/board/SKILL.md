---
name: board
description: Spatial visual task board rendered on HTML5 Canvas with live agent/human collaboration and zero framework lock-in.
---

# Board

Use **board** when laying out work items spatially across `todo`, `doing`, and `done` columns so a person can watch, drag, or re-prioritize cards live alongside the agent.

## When to Invoke

- Tracking multi-step work visually where column status and spatial grouping aid human judgment.
- When the person opens a `board` page in BabaShell (`http://localhost:7777/`) to steer priorities live.

## Operating Rules

1. Run `baba pages` to attach to an open `board` `pageId`, or `baba open board [--headless]` to start a new page.
2. Read `baba <pageId> /` to inspect current cards, active column filter, `gen`, and offered `handles`.
3. Pass `--gen N` on every mutation (`add_card`, `move_card`, `delete_card`); handle `409 Conflict` by reading the human's edit before acting again.
4. Use `focus_column` (`quiet: true`) to filter views without churning checkpoints.
