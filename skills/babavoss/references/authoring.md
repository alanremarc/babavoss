# Designing a Skill

[protocol.md](protocol.md) holds the exact contract. This file holds the order of work, and what makes a program good.

## The order of work

1. **Agree with the person** on what a session remembers, shows, and allows. One session is about one subject.
2. **Get the types:** `babavoss types > babavoss.d.ts` in the skill's directory. Run it again after `babavoss update`.
3. **Write `program.ts` and `program.spec.ts` together.** A program is a state machine without I/O of its own, so a spec calls it directly: no daemon, no browser.
4. **Read its text as a stranger would.** Could an agent that sees only this do the work?
5. **Add `ui/` only if the person needs to see or touch it.** Any stack will do ([ui-discipline.md](ui-discipline.md)).
6. **Build into `$BABAVOSS_DIST/<skill>/`,** then try it in a daemon of its own:

```bash
export BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0
export BABAVOSS_DIST=$BABAVOSS_DATA/dist
bun run build && babavoss new counter
```

Track source and `SKILL.md` in git, never a build.

## One view, told twice

- **`view(route)` says once what is true (`facts`) and what can be done (`actions`).** `text(view)` tells that to an agent, and the screen draws it for a person. Both get the view and never the state, so neither can say what the other cannot.
- **Decide in the program what both must agree on:** order, groups, sizes, totals. If the text and the screen each work it out, they will differ.
- **Tell in words what the screen shows by place:** what stands close, what comes first.
- **The text is the promptware of a session.** Say what it is for, how to work in it, what is true now, and what to do next, in reading order. Put each action under the part it belongs to.

## Offer and refuse

- **Offer only what can succeed now.** If something blocks an action, leave the action out and say in a fact what blocks it.
- **Name every gap in one refusal.** Check all params before you answer, and say the legal values.
  - *Naive:* `title is missing`, then `side is wrong`, then `no such card`: three turns.
  - *Leap:* `add: title= is missing; side=up is not one of right, below, left, above; near=c9 is no card (c1, c2)`.
- **Name params that do not exist.** `titel=` is a gap, never something to ignore.
- **Check first, change after.** A refusal must leave the state as it was. The surest way is to make the next state as a new value and to assign it last.
- **Say in `summary` what changed,** ids included: `added c4 right of c1`.

## Text that is cheap to read again

- **An agent that passes `--since` gets only the parts whose words changed,** and a changed part comes whole. So make a part of each thing, and keep guidance apart from what changes often.
- **Keep a part's `key` while it is about the same thing.** A key made from an index shifts when something is removed; a key made from an id does not.
- **Never use an id twice.** Notes and links that name `c3` must stay about that one.
- **Shorten on the overview, tell all of it on a route of its own:** `/card/c3`. Offer on a route only the actions that belong there.

## State

- **Keep what the session needs to go on, and nothing that can be read again:** files, merge requests, balances.
- **A session can go idle after any action.** What `dump()` leaves out is gone when it wakes.
- **Every accepted action advances the gen** and makes the next `--gen` of everybody else a `409`. So what is not worth saving, such as a selection or a hover, stays in the screen.
- **Adopt saved state only after checking all of it.** If something is wrong, throw one error that names everything. The state stays as it was, and the session shows the message.
- **When the shape changes, add a schema and keep the old one listed.** `boot` brings the older shape into the new one, and the daemon keeps a snapshot before the new program first writes.

## Around the program

- **`SKILL.md` says when to reach for the skill and how to start a session.** It must work for an agent that never saw Babavoss. How to work in a session belongs in the program's text, where every agent reads it.
- **`about.description` is the one line a person reads** where skills are listed.
- **For whoever changes the program, keep an `AGENTS.md` beside it:** the intent, what was decided, and why.
- **A whole example:** [examples/canvas](https://github.com/alanremarc/babavoss/tree/main/examples/canvas), with program, text, spec, and screen.
