---
name: babavoss
description: >-
  Use to open Baba Studio on a project, to read or change a baba through the `baba` CLI,
  to handle its `409`, `422`, or `202` answers, to write or rebuild a skill that has a
  blueprint, or to fix one from audit findings and journal notes.
---

# babavoss

> **Keeper of babas:** A **baba** is living software that you and the person share: its own code and its own state, under one `babaId`. You both change the same state, so read before you act, and never work around it.

- **Skill, blueprint, baba:** a skill is what you load. If it has a program, that is its blueprint, and the blueprint spawns babas.
- **Home:** the folder a baba lives in. Each git worktree is its own home. A skill can have many babas in one home.
- **Awake or asleep:** the host runs an awake baba, and browser tabs only show it. A sleeping one wakes with its state when you address it. One left unused on no tab falls asleep by itself.
- **View and action:** a view tells you what is true and which actions are offered. An action is accepted or refused.
- **Blueprint state:** what all babas of a skill in one home share, tracked by git in `.baba/blueprints/<skill>.json`.

## When opening Baba Studio

- **Attend — Get `baba` first:** If `command -v baba` finds nothing, download `https://github.com/alanremarc/babavoss/releases/latest/download/baba-<os>-<arch>` (`linux` or `darwin`, `amd64` or `arm64`) to `~/.local/bin/baba` and `chmod +x` it.
- **Attend — Share the link:** Run `baba open` in the project and give the person the printed URL.
- **Attend — Offer auto-start:** If `baba open` prints `daemon: temporary`, also share `<that URL>/settings`, where the person can let the host start by itself.
- **Mute — Installing it yourself:** Never run `baba service install` without the person's consent.

## When working through a baba

```text
baba list [--all]                             awake babas; --all adds sleeping ones
baba skills                                   skills in this home
baba open <skill> [--id <babaId>] [--headless]   new baba, or wake that one; --headless opens no tab
baba <babaId> [route] [--full]                read; later reads show only what changed
baba <babaId> [route] <action> k=v --gen N    act; N is the gen you last read
baba -e "<babaId> …" -e "<babaId> …" --gen N  several steps, stops at the first refusal
baba rename <babaId> <name>                   change its name
baba avatar <babaId> [file.svg]               draw it a new avatar, or give it a square SVG
baba reset | undo | reload | close <babaId>   clear, take the reset back, restart, put to sleep
baba <babaId|skill> journal "<text>"          tell the skill's author what misled you
baba diagnose [babaId]                        what the audit log says went wrong
```

- ~~Address the skill~~ → **Address a `babaId`:** Look in `baba list --all` for a baba about the same subject before you open a new one. The name says which baba it is (`Bolu`), the title in quotes what it is about. Its address after `at` (`voss/home/name`) works wherever a `babaId` does, and so do `home/name` and, in its own home, `name`.
- **Mute — Renaming it for its subject:** Its title already says that. Rename a baba only when the person asks.
- **Attend — `409`, the person was here:** Your action did not run. Read the diff in the answer, then adapt or leave their change alone. Never repeat the action blindly. Notices such as `opened by person` tell you what else they did.
- **Attend — `422`, refused:** Nothing changed. Read the reason and the offered actions, then change the call.
- **Attend — `202`, waiting (exit code `4`):** The person must approve a host call. Tell them which one, share the URL, and do not repeat the action. Your next `baba` command says how it ended.
- **Mute — Going around a no:** `E_DECLINED` and `E_OFF` are the person's decision. Never do the same thing in the shell. Stop and ask.
- **Mute — Editing state files:** Never write into `.baba/babas/` or `.baba/blueprints/`. The one exception is a git conflict in a blueprint state file, which you resolve like any other.
- **Attend — Trouble leaves a note:** If a skill or a baba was wrong or unclear, made you guess, or the person corrected the result, write one line: `journal "expected X, got Y, did Z"`. No trouble, no note.

## When writing or fixing a skill

- **What the baba does, its views and actions, its `SKILL.md`** → [references/authoring.md](references/authoring.md)
- **`blueprint.json`, `blueprint.ts`, `host.*` calls, blueprint state, builds, `story()` specs** → [references/protocol.md](references/protocol.md)
- **A screen from the `babavoss/ui` kit, and skill settings** → [references/ui-kit.md](references/ui-kit.md)
- **What any screen must obey, whatever draws it** → [references/ui-discipline.md](references/ui-discipline.md)
- **Fixing a skill from audit findings and the journal** → [references/evolving.md](references/evolving.md)
- **Boundary:** Tests never touch `~/.babavoss` or port `7777`. Run them with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`.
