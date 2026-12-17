---
name: notes
description: Capture, organize, and export concise session notes in a headless script-only surface with capability-gated markdown export.
---

# Notes

Use **notes** when you need a lightweight, checkpointed scratchpad of decisions, observations, or action items that can be exported to `notes/*.md` in the workspace once permitted.

## When to Invoke

- Recording working decisions across steps without cluttering files prematurely.
- Exporting a clean markdown summary into `$WORKSPACE/notes/` via the capability-gated `export` handle.

## Operating Rules

1. Run `baba pages` to attach to an open `notes` `pageId`, or `baba open notes --headless` to start a new headless page.
2. Read `baba <pageId> /` before mutating to observe the current `gen` and offered `handles`.
3. Keep each note concise and single-purpose; tag notes when grouping matters.
4. Pass `--gen N` on every mutation (`add`, `remove`, `export`).
5. If `export` fails with `E_CAPABILITY_DENIED`, ask the person to approve `notes` in BabaShell (`/permissions`) rather than writing the file directly via shell.
