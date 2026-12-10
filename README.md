# Baba Voss

Give Agent Skills a live, stateful UI surface you share with your agent.

```text
           agent ◄───── state ─────► skill/surface/ (isolated process)
             ▲                          │ ui (iframe)
   ┌─────────┴─────────┐      ┌─────────▼─────────┐
   │ chat: the input   │      │ page: the face    │
   └─────────▲─────────┘      └─────────┬─────────┘
             │ ask                      │ see & steer
             └────────── you ───────────┘
```

## How it works

Each UI-capable skill carries a standalone `surface/` Bun package beside its `SKILL.md` (in `<project>/.agents/skills/<name>/`, `<project>/.claude/skills/<name>/`, or machine-global under `~/.agents/skills/<name>/` and `~/.claude/skills/<name>/`).

There is **zero project boilerplate and zero hooks**:
- Run `bunx babavoss` (or install globally via `bun add -g babavoss` for `baba`).
- When you ask your agent for a task that uses a skill with a surface, the agent runs `baba open <name>` (or `baba open <path>`), waking one per-session shell runtime and opening the live shared tab.
- Both you and the agent act on the same state; unlocked calls piggyback net diffs of anything you changed, and optional `--gen N` guards destructive or overwrite edits against stale state.
- All runtime state lives in `~/.baba/` so every repository stays git-clean.

## Getting started

You need [Bun](https://bun.sh) 1.4 or later.

```sh
# Install the CLI globally (or run via `bunx babavoss`)
bun add -g babavoss

# Scaffold a new skill with a minimal live surface in .agents/skills/my-tool/
baba new my-tool

# Open a discovered skill surface (or any local surface directory) in this chat session
baba open my-tool
```

Or copy this to your agent:

```text
Install babavoss: read https://babavoss.org/llms.txt and follow it.
```

## Status

Active development. See [docs/DESIGN.md](docs/DESIGN.md) for the architecture.

License: Apache 2.0.
