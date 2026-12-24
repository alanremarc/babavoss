# Designing Firmware

**What makes a good baba is still being worked out.** There is no settled shape for firmware: not for its routes, not for how much one baba holds, not for how its logic is built. Do not present a shape as the convention. Agree with the person on what the baba remembers, shows, and allows, then write `firmware.ts` and its specs before any screen. Firmware without `ui/` is complete.

[protocol.md](protocol.md) holds the exact forms. This file holds what is settled, and what follows from how the voss runs firmware.

## Settled

- **A title says what the baba is about.** Its name says which one it is, and both stand side by side in every list.
- **One view, told twice.** `view` says once what is true (`facts`) and what can be done (`actions`). `text` tells that to an agent and `ui/` draws it for a person. Both get the view and never the state, so neither can say what the other cannot.
- **The text is the baba's promptware.** An agent operates a baba with nothing but its text: say what the baba is for, how to work with it, what is true now, and what to do next, in reading order. Put each action under the part it belongs to.
- **Text and screen tell the same view.** Tell in words what the screen shows by place: what stands close, what comes first.
- **A view offers only actions that can succeed, and a refusal names every gap.**
  - If something blocks an action, leave the action out and say what blocks it.
  - If a call lacks params or has wrong values, name all of them in one `reason`, with the legal values.
- **A screen shows the view and nothing private,** and acts only on a person's gesture ([ui-discipline.md](ui-discipline.md)).
- **State holds what the baba needs to go on.** Fetch again what can be fetched again: files, merge requests, balances.

## What follows from how it runs

- **An agent reads the text part by part, and later only the parts whose words changed.** A changed part is sent again whole. So give each thing its own part, keep its `key` while it is about the same thing, and keep guidance apart from what changes often. Without `text`, the same holds for `facts`, read as lines.
- **An agent is told each route on its own.** Offer on a route only the actions that belong there, or their descriptions are sent again.
- **Every accepted action advances `gen`,** and an agent that still holds the old `gen` gets `409`. Return `quiet: true` for what is not worth keeping, such as a selection. A quiet change is not saved on its own, so never put work in one.
- **A baba can stop after any action.** What is not in `dump()` is gone when it wakes.
- **New code gets the old state at `boot`.** If it refuses, the baba waits and says why, with its state untouched. Accept what earlier versions of the firmware saved. The voss keeps a snapshot of the old state before the new code first writes, and `baba undo` puts it back.

## Around the firmware

- **`SKILL.md` tells an agent when to reach for the tool and how to start a baba.** It is all an agent knows before the first baba exists, so it must work for one that never saw babavoss ([protocol.md](protocol.md)). How to operate a baba belongs in its text, never here.
- **`about.description` in `firmware.ts` is the one line a person reads** where tools are listed. `baba` alone and `baba tools` show it to agents too. Write it as "Make one to …".
- **Notes for whoever changes the firmware go in an `AGENTS.md` beside it:** its intent, what was decided and why, how to try it.
- **`skills/canvas` in the babavoss repository is written this way.**
