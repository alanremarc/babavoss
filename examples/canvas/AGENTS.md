# The canvas program

> A canvas is where a person and their agents think in space about one question. It is also the example of one view told twice, so a change here should keep that shape plain.

## Intent

- **One canvas, one question.** A second question is a second session.
- **Cards and links only.** No colours or card types until a canvas in use has shown the need.
- **Place carries meaning.** Cards that stand close are a group. Nobody names or stores a group.
- **The person's layout is theirs.** The text tells an agent not to tidy it.

## Shape

| File | Holds | May read |
| --- | --- | --- |
| `program.ts` | state, `view`, `act`, where a card lands, which cards form a group | the state |
| `facts.ts` | the type of the view's facts, the card width, the grid | nothing |
| `text.ts` | the view told for an agent | a view |
| `ui/` | the view drawn for a person | a view, through `window.__babavossScreen` |

- **Decide in `program.ts` whatever the text and the screen must agree on,** and put it in `facts`: a card's height, the groups, the reading order.
- **A card's height follows from its text** (`heightOf`). `ui/board.tsx` draws that height and clips. Change the type size there and the constants here together, then look at a card with six lines of text.
- **`GAP` must stay below `CLOSE`,** or a card put near another does not join its group.
- **A card's id is never used twice,** so what somebody said about `c3` stays true.
- **When the state changes shape, add `canvas/2` to `schemas`** and migrate `canvas/1` in `boot`.

## When changing it

- **Attend — The text is the interface for agents.** Its exact words are pinned in `program.spec.ts`. Read a changed snapshot as an agent would before you accept it.
- **Attend — Parts and keys.** A part is sent again whenever its words change. Keep guidance (`how`) apart from what changes, and keep a group's key while its first card stays.
- **Mute — Guidance in `SKILL.md`.** How to work on a canvas belongs in `text.ts`, where every agent reads it.
