---
name: babavoss
description: >-
  Use to work in a Babavoss session, or to make a skill whose sessions keep state: a program that
  accepts or refuses each change, read by agents as text and by a person on a screen. Also use to
  install the `babavoss` command, open the HUD, answer a `409` or `422`, and improve a skill from
  its audit and journal. Not for work that plain chat and file edits cover.
---

# babavoss

> A **session** is state that you, other agents, and the person all change. The `babavoss` daemon keeps it in SQLite, and the skill's **program** decides what is true and what can be done. So read before you act, and never work around it.

- **Skill:** a directory with a `SKILL.md` and the source of a program. Many sessions can come from one skill.
- **Program:** the built `program.js`. It turns state into a view, and accepts or refuses each action.
- **Screen:** optional. It draws the same view for the person in the browser, inside the **HUD**.
- **Gen:** counts the changes a session has accepted. Every read tells you the current one.
- **Status:** `idle` (saved, not running), `active`, or `error`. Any read or action wakes an idle session.

## When `babavoss` is missing, or the person wants to see

- **Attend — Install it:** If `command -v babavoss` finds nothing, run `curl -fsSL https://babavoss.org/install.sh | sh`. It installs the binary to `~/.local/bin` and makes the daemon start at login: tell the person so.
- **Attend — Nobody there to agree to a login service:** Run `curl -fsSL https://babavoss.org/install.sh | sh -s -- --no-service`. The daemon then starts with the first command. Share `http://localhost:7777/-/settings`, where the person can turn on the start at login.
- **Attend — Share the link:** `babavoss open <name>` opens the browser and prints the URL. Pass the URL on to the person too.

## When working in a session

```text
babavoss                                       where you are: the daemon, sessions, and skills of this workdir
babavoss list [--all]                          sessions in this workdir; --all lists every workdir
babavoss skills                                skills that can start a session
babavoss new <skill>                           start a session; prints its name and URL
babavoss open [name]                           show the HUD, or that session, in the browser

babavoss <name> [route]                        read the whole view, with its gen
babavoss <name> [route] --since N              read only what changed since gen N
babavoss <name> [route] <action> k=v --gen N   act, if the session is still at gen N
babavoss -e "<name> …" -e "<name> …" --gen N   several actions in order; stops at the first refusal
babavoss wait <name> --since N                 return once the session moves past gen N or a watched file changes its view

babavoss rename <name> <new-name>              change its name
babavoss fork <name> [gen]                     start a session from its state, or from its snapshot of that gen
babavoss snapshots <name>                      saved states: before a reset, an undo, or a new program's first write
babavoss undo <name> [gen]                     put back the newest snapshot, or the one of that gen
babavoss reset <name>                          start over from the program's first state; keeps a snapshot
babavoss reload | close <name>                 restart its program, or let it go idle
babavoss rm <name>                             delete it, with its snapshots
babavoss export <name> > file.json             write it as JSON
babavoss import file.json                      make a session from that JSON

babavoss <name|skill> journal "<text>"         leave a note for whoever maintains the skill
babavoss audit                                 what was read, done, refused, and called on this machine
babavoss types                                 print babavoss.d.ts, for writing a program
babavoss update                                replace the binary with the newest release
```

A session on another host takes its URL as the name: `babavoss https://<host>/<name>`, or `--host <url>`.

- **Attend — The text is the manual:** The first read of a session says what it is for and how to work in it. Follow that. No skill is needed to work in a session, this one included.
- ~~Name the skill~~ → **Name the session:** `babavoss canvas` is refused when `canvas` is a skill. Look in `babavoss list --all` for a session about the same subject before you start another.
- **Attend — Carry the gen yourself:** The daemon does not remember what you have read. Pass the gen of your last read as `--since` when you read again, and as `--gen` when you act. If that gen is too old to compare, you get the whole view.
- **Attend — `409` (exit code `3`), somebody was here:** Your action did not run. Read the diff in the answer and decide again: is the action still right, and is it still yours to do? Then act with the new gen, or leave their change alone. Never resend it blindly.
- **Attend — `422` (exit code `2`), refused:** Nothing changed. The reason names every gap, so mend them all in one call.
- **Attend — Status `error`:** The saved state is untouched. Read the message: the program is missing, or it does not know the state's schema. Never `reset` or `rm` a session to get past it unless the person asks.
- **Mute — Another way in:** Never write to `~/.babavoss/state/babavoss.db`. If a host call fails with `E_NOT_DECLARED` or `E_OFF`, never do the same thing in the shell. Say what is blocked.
- **Mute — Tidying up:** Rename, reset, or delete a session only when the person asks.
- **Attend — Trouble leaves a note:** If a session misled you, made you guess, or the person corrected the result, write one line: `journal "expected X, got Y, did Z"`. No trouble, no note.

## When making or changing a skill

- **Attend — Agree first on what a session remembers, shows, and allows.** Then write `program.ts` and its spec, before any screen. A skill without a screen is complete.
- **Attend — There is nothing to depend on:** `babavoss types > babavoss.d.ts` holds the whole contract. Use any stack, and build into `$BABAVOSS_DIST/<skill>/` (`~/.babavoss/dist/<skill>/`). The daemon never compiles.
- **How to go about it, and what a good program is** → [references/authoring.md](references/authoring.md)
- **The exact contract: files, `SKILL.md`, `program.ts`, host calls, screen, build, spec** → [references/protocol.md](references/protocol.md)
- **What every screen must obey** → [references/ui-discipline.md](references/ui-discipline.md)
- **Improving a skill from its audit and journal** → [references/evolving.md](references/evolving.md)
- **Boundary:** Try a skill out in a daemon of its own, never on `~/.babavoss` or port `7777`: `export BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`.
