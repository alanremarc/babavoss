---
name: babavoss
description: >-
  Use to open Baba Studio on a project, to see which babas a project has or can make,
  to read or change a baba through the `baba` CLI, to handle its `409`, `422`, or `202`
  answers, to write or rebuild firmware, or to fix it from audit findings and journal notes.
---

# babavoss

> A **baba** is one folder with firmware and its state. The **voss** is the program that runs the babas of this machine. You and the person change the same state, so read before you act, and never work around it.

- **Firmware, baba:** the voss makes babas from firmware, and many can point at one folder. `baba tools` lists the tools of a folder and says when to make a baba from each.
- **Folder:** where a baba's files and programs are looked for. The voss keeps the baba itself. Each git worktree is a folder of its own.
- **Asleep, awake, shown:** a baba sleeps on disk, runs in the voss, or runs while a browser tab shows it. Any read or action wakes it with its state.

## When opening Baba Studio

- **Attend — Get `baba` first:** If `command -v baba` finds nothing, download `https://github.com/alanremarc/babavoss/releases/latest/download/baba-<os>-<arch>` (`linux` or `darwin`, `amd64` or `arm64`) to `~/.local/bin/baba` and `chmod +x` it.
- **Attend — Share the link:** Run `baba open` in the project. It opens the browser and prints the URL, so give the person that too.
- **Attend — Offer auto-start:** If the `voss:` line of `baba open` says `temporary`, also share `<that URL>/settings`, where the person can let the voss start by itself.
- **Mute — Installing it yourself:** Never run `baba service install` without the person's consent.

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

- **Attend — A baba explains itself:** Its first read says what it is for and how to work with it, and each later read only what changed. Follow that text. Working on a baba needs no other skill.
- ~~Address the tool~~ → **Address a `babaId`:** A bare tool name is refused. Look in `baba list --all` for a baba about the same subject before you make a new one. The name says which baba it is (`Bolu`), the title in quotes what it is about. Its address after `at` (`voss/name`) works wherever a `babaId` does, and so does `name` alone, from any folder.
- **Mute — Renaming it for its subject:** Its title already says that. Rename a baba only when the person asks.
- **Attend — `409`, the person was here:** Your action did not run. Read the diff in the answer, then adapt or leave their change alone. Never repeat the action blindly. Notices such as `opened by person` tell you what else they did.
- **Attend — `422`, refused:** Nothing changed. Read the reason and the offered actions, then change the call.
- **Attend — `202`, waiting (exit code `4`):** The person must approve a host call. Tell them which one, share the URL, and do not repeat the action. Your next `baba` command says how it ended.
- **Mute — Going around a no:** `E_DECLINED` and `E_OFF` are the person's decision. Never do the same thing in the shell. Stop and ask.
- **Mute — Editing state files:** Never write into the voss's data folder.
- **Attend — Trouble leaves a note:** If a tool or a baba was wrong or unclear, made you guess, or the person corrected the result, write one line: `journal "expected X, got Y, did Z"`. No trouble, no note.

## When writing or fixing a tool

- **What is settled about a good baba: one view told as text and as a screen, what belongs in its state** → [references/authoring.md](references/authoring.md)
- **`firmware.ts` with `about`, `form` and `boot`, `text`, `host.*` calls, builds, `story()` specs** → [references/protocol.md](references/protocol.md)
- **A screen from the `babavoss/ui` kit, and tool settings** → [references/ui-kit.md](references/ui-kit.md)
- **What any screen must obey, whatever draws it** → [references/ui-discipline.md](references/ui-discipline.md)
- **Fixing a tool from audit findings and the journal** → [references/evolving.md](references/evolving.md)
- **Boundary:** Tests never touch `~/.babavoss` or port `7777`. Run them with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`.
