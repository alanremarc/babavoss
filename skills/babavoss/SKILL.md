---
name: babavoss
description: >-
  Use to make a stateful tool for a person and their agents: a skill that carries firmware,
  so a session with it keeps its state, accepts or refuses each change, and can show a screen.
  Also use to get the `baba` command, to open Baba Studio, to handle a baba's `409`, `422`,
  or `202` answers, and to fix a tool from audit findings and journal notes.
---

# babavoss

> **A tool is a skill with firmware in it.** A **baba** is one session with a tool: the **voss**, the host program of this machine, keeps its state and runs its firmware. You and the person change the same state, so read before you act, and never work around it.

- **Tool:** `<skill>/SKILL.md` tells an agent when to reach for it, and `<skill>/firmware.js` is its logic. The voss finds tools in the skill folders of a project and of the person.
- **Baba:** many babas can come from one tool, and each keeps its own state in the voss. Nothing is written into the project.
- **Folder:** where a baba's files and programs are looked for. Each git worktree is a folder of its own.
- **Asleep, awake, shown:** a baba sleeps on disk, runs in the voss, or runs while a browser tab shows it. Any read or action wakes it with its state.

## When `baba` is missing, or the person wants to see

- **Attend — Get `baba`:** If `command -v baba` finds nothing, download `https://github.com/alanremarc/babavoss/releases/latest/download/baba-<os>-<arch>` (`linux` or `darwin`, `amd64` or `arm64`) to `~/.local/bin/baba` and `chmod +x` it.
- **Attend — Share the link:** Run `baba open` in the project. It opens the browser and prints the URL, so give the person that too.
- **Attend — Offer auto-start:** If the `voss:` line of `baba open` says `temporary`, also share `http://localhost:<port>/-/settings`, where the person can let the voss start by itself.
- **Mute — Installing it yourself:** Never run `baba service install` without the person's consent.

## When making or fixing a tool

- **Attend — Agree first on what it remembers, shows, and allows.** Then write `firmware.ts` and its specs before any screen. A tool without a screen is complete.
- **Attend — Its `SKILL.md` must work alone:** for an agent that never saw this skill. The form is in [references/protocol.md](references/protocol.md).
- **What is settled about a good baba: one view told as text and as a screen, what belongs in its state** → [references/authoring.md](references/authoring.md)
- **The files of a tool, its `SKILL.md`, `firmware.ts` with `about`, `form` and `boot`, `text`, `host.*` calls, builds, `story()` specs** → [references/protocol.md](references/protocol.md)
- **A screen from the `babavoss/ui` kit, and tool settings** → [references/ui-kit.md](references/ui-kit.md)
- **What any screen must obey, whatever draws it** → [references/ui-discipline.md](references/ui-discipline.md)
- **Fixing a tool from audit findings and the journal** → [references/evolving.md](references/evolving.md)
- **Boundary:** Tests never touch `~/.babavoss` or port `7777`. Run them with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`.

## When working through a baba

```text
baba                                          where you are, which babas run, and what can start here
baba list [--all]                             babas marked [awake] or [shown]; --all adds [asleep]
baba tools                                    tools in this folder, and when to make a baba from each
baba new <tool or file>                       start a baba from a tool, or from a firmware file; prints its URL
baba fork <babaId> [gen]                      start a baba from the state of that one, or from its snapshot of that gen
baba give <babaId> <file>                     hand that baba another firmware file
baba open [babaId]                            show Baba Studio, or that baba, to the person in the browser
baba <babaId> [route] [--full]                read; later reads show only what changed
baba <babaId> [route] <action> k=v --gen N    act; N is the gen you last read
baba -e "<babaId> …" -e "<babaId> …" --gen N  several steps, stops at the first refusal
baba rename <babaId> <name>                   change its name
baba avatar <babaId> [file.svg]               draw it a new avatar, or give it a square SVG
baba reset | reload | close <babaId>          clear, restart, put to sleep
baba snapshots <babaId>                       states kept before a reset, an undo, or new firmware's first write
baba undo <babaId> [gen]                      put back the newest snapshot, or the one of that gen
baba <babaId|tool> journal "<text>"           tell the tool's author what misled you
baba diagnose [babaId]                        what the audit log says went wrong
```

- **Attend — A baba explains itself:** `baba` alone says where you are and what runs. A baba's first read says what it is for and how to work with it, and each later read only what changed. Follow that text. Working on a baba needs no skill, this one included.
- ~~Address the tool~~ → **Address a `babaId`:** A bare tool name is refused. Look in `baba list --all` for a baba about the same subject before you make a new one. The name says which baba it is (`Bolu`), the title in quotes what it is about. Its address after `at` (`voss/name`) works wherever a `babaId` does, and so does `name` alone, from any folder.
- **Mute — Renaming it for its subject:** Its title already says that. Rename a baba only when the person asks.
- **Attend — `409`, the person was here:** Your action did not run. Read the diff in the answer, then adapt or leave their change alone. Never repeat the action blindly. Notices such as `opened by person` tell you what else they did.
- **Attend — `422`, refused:** Nothing changed. Read the reason and the offered actions, then change the call.
- **Attend — `202`, waiting (exit code `4`):** The person must approve a host call. Tell them which one, share the URL, and do not repeat the action. Your next `baba` command says how it ended.
- **Mute — Going around a no:** `E_DECLINED` and `E_OFF` are the person's decision. Never do the same thing in the shell. Stop and ask.
- **Mute — Editing state files:** Never write into the voss's data folder.
- **Attend — Trouble leaves a note:** If a tool or a baba was wrong or unclear, made you guess, or the person corrected the result, write one line: `journal "expected X, got Y, did Z"`. No trouble, no note.
