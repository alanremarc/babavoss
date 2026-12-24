---
name: canvas
description: >-
  Use when changing, trying, or debugging the canvas blueprint in `skills/canvas`.
  Working on a canvas needs no skill: its own text says how.
---

# The canvas blueprint

> A canvas is where a person and an agent think in space about one question. It is also the first blueprint written as one view told twice, so a change here should keep that shape plain.

## Intent

- **One canvas, one question.** A second question is a second baba.
- **Cards and links only.** No frames, colours, or card types until a canvas in use has shown the need.
- **Place carries meaning.** Cards that stand close are a group. Nobody names or stores a group: it follows from where the cards stand.
- **The person's layout is theirs.** The text tells an agent not to tidy it.

## Shape

| File | Holds | May read |
| --- | --- | --- |
| `blueprint.ts` | state, `view`, `act`, where a card lands, which cards form a group | the state |
| `facts.ts` | the type of the view's facts, and the card width | nothing |
| `text.ts` | the view told for an agent | a view |
| `ui/` | the view drawn for a person | a view |

- **Decide in `blueprint.ts` whatever both tellings must agree on,** and put it in `facts`: a card's height, the groups, the reading order. If `text.ts` and `ui/` each work it out, they will differ.
- **A card's height follows from its text** (`heightOf`). `ui/board.tsx` draws that height and clips. Change the type size there and the constants here together, then look at a card with six lines of text.
- **`groups` is derived in every view.** `CLOSE` decides what stands close, `GAP` how far apart the program puts cards of one group, and `GAP` must stay below `CLOSE`.
- **A card's id is never used twice,** so what somebody said about `c3` stays true.

## When changing it

- **Attend — The text is the interface for agents.** Its exact words are pinned in `blueprint.spec.ts`. Read a changed snapshot as an agent would before you accept it.
- **Attend — Parts and keys.** A part is sent again whenever its words change. Keep guidance (`how`) apart from what changes, and keep a group's key while its first card stays.
- **Attend — Every offered action has a place in the text.** A spec fails if one lands under "You can also:".
- **Mute — Guidance in this file.** How to work on a canvas belongs in `text.ts`, where every agent reads it.

## Trying it

```bash
bun test ./skills/canvas tests/e2e/text.spec.ts
bun run build:skills
```

For the screen, start a voss that is not the live one (`BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`), copy `skills/canvas` into a scratch folder, and `baba open canvas` there.
