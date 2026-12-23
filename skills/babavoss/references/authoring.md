# Designing a Blueprint

**What makes a good baba is still being worked out.** There is no settled shape for a program: not for its routes, not for how much one baba holds, not for how its logic is built. Do not present a shape as the convention. Agree with the person on what the baba remembers, shows, and allows, then write `blueprint.ts` and its specs before any screen. A blueprint without `ui/` is complete.

[protocol.md](protocol.md) holds the exact forms. This file holds what is settled, and what follows from how the voss runs a program.

## Settled

- **A title says what the baba is about.** Its name says which one it is, and both stand side by side in every list.
- **A view teaches the next call:** small facts, only actions that can succeed, and refusals that name every gap.
  - If something blocks an action, leave the action out and say in `facts` what blocks it.
  - If a call lacks params or has wrong values, name all of them in one `reason`, with the legal values.
- **A screen shows the view and nothing private,** and acts only on a person's gesture ([ui-discipline.md](ui-discipline.md)).
- **State holds what the baba needs to go on.** Fetch again what can be fetched again: files, merge requests, balances.

## What follows from how it runs

- **Agents read `facts` as lines, and later only what changed.** A fact that changed is sent again whole, so split a large one into small ones, and never return logs or file trees.
- **Every accepted action advances `gen`,** and an agent that still holds the old `gen` gets `409`. Return `quiet: true` for what is not worth keeping, such as a selection. A quiet change is not saved on its own, so never put work in one.
- **A baba can stop after any action.** What is not in `dump()` or blueprint state is gone when it wakes.
- **New code gets the old state.** If `load` refuses it, the baba keeps its old code and says so. Accept what earlier versions of the blueprint saved.
- **Blueprint state is in git.** Put something there only if the project should keep it and everybody who reads the repository may see it. Everything else belongs to the one baba.

## Its `SKILL.md`

- **Say what the view cannot:** when to make a baba, how to judge, and what to avoid. The `babavoss` skill teaches the CLI, and the live view teaches the actions.
- **Name the way in:** `baba list --all` to find a baba, `baba open <skill>` to make one, always a `<babaId>` after that.
