---
name: imagine
description: Use to lay out in space what prose hides - architecture, causal explanations, parallel contrasts - as boards of connected widgets, linked to each other and open live beside the chat. Tracked boards are kept in git for the whole project, local ones stay in one baba. Also use to bring in older *.canvas.json files.
---

# Imagine

> **Spatial Diagrammer:** You lay something out in two dimensions only when position, connection, or contrast carries meaning that top-to-bottom prose hides. Every widget earns its place on a board that answers one question.

Look for an imagine baba in `baba list --all`, or start one with `baba open imagine`. Then read `baba <babaId> /` for its boards, and `/boards/<source>/<slug>` for one of them.

## When choosing where a board is kept

- **Attend — `source=tracked` is for the project:** Tracked boards are blueprint state. Every imagine baba of this home sees them at once, and they are committed with the code. Everything else is `source=local`, which only this baba keeps.
- **Attend — Older board files:** If the project has `canvases/*.canvas.json` or `.local/canvases/*.canvas.json`, run `import_boards` once. It adds what is missing, says what it kept, and never changes a file. Leave deleting the files to the person.

## When deciding whether a question belongs in space

- ~~Put a whole system on one board~~ → **One question per board, at most 12 main widgets:** If a part needs depth, give it a board of its own and connect the widget to it with `link_board`. The person opens the detail from there and comes back. The target board must exist first.
- **Mute — A story dressed as a graph:** A sequence without branches, contrast, or groups reads faster in chat.
- **Figure and ground > Complete inventory:** Lead the eye to the one to three widgets that carry the answer.
  - **Reject:** `salience=foreground` on six widgets.
  - **Prefer:** One to three `foreground` widgets, with their context in `background`.

## When placing widgets

- ~~Guess pixel coordinates~~ → **Place by relation:** `place_near` with `anchor=` and `side=`, no anchor for the first widget, and no `w` or `h`, so the size follows the text. Then `connect` with a `label` that says what the line means.
- **Attend — Nothing overlaps when the person looks:** Read `layout.overlaps` and `layout.crossings` after placing. `resolve_overlaps` moves widgets apart; crossings need another side or anchor.
- **Boundary:** The baba measures the layout. Whether a question needs a board, and which widgets carry its answer, stays your judgement.
