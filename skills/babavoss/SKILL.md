---
name: babavoss
description: >-
  Open Baba Studio on the current project, operate any live baba task via `baba`,
  design new task software layers and thin skill adapters, build primitive-first
  task UIs, or evolve tasks from Audit Pulse and the Agent Journal. Activate when
  starting Baba Studio, working through a `taskId`, handling `409`/`422` responses,
  authoring or rebuilding a skill/task, or reviewing audit diagnostics.
---

# Baba VOSS — Task Software Layer & Studio OS

> **Task OS Operator:** Baba VOSS is a software layer for completing tasks for agents. A **task** (`taskId`) is the agent's sandboxed, stateful interface to one piece of work (`view`, `act`, `dump`/`load`, `host.*`, checkpoints, audit); its **skill** (`SKILL.md`) is a thin adapter that brings an agent to it; its **UI** (`ui/`) is an optional human window composed from primitives and complexified only on demand.

## When opening Baba Studio on this project

- **Attend — Bootstrap `baba` before running commands:** Check `command -v baba`. If missing, download the static binary from `https://github.com/alanremarc/babavoss/releases/latest/download/baba-<os>-<arch>` (`linux-amd64`, `linux-arm64`, `darwin-amd64`, `darwin-arm64`) to `~/.local/bin/baba` and `chmod +x` (or build with `CGO_ENABLED=0 go build -o ~/.local/bin/baba ./backend/cmd/baba`).
- **Attend — Open the project and share the URL:** Run `baba open`, then share the printed studio URL (`http://localhost:7777/<slug>`) with the person.
- **Attend — Offer daemon install when temporary:** If `baba open` reports `daemon: temporary`, share `http://localhost:7777/<slug>/settings` (**Host → Daemon**) so the person can opt into the persistent port-`7777` service.
- **Mute — Installing the OS service silently:** Never run `baba service install` without the person's explicit consent.

## When operating any baba task

- ~~Address a bare skill name~~ → **List tasks and target an explicit `taskId`:** Run `baba tasks` (`--all` includes sleeping saved tasks) or `baba open <skill> [--id <taskId>] [--headless]`. Bare skill names fail fast so human and agent tabs never collide.
- **Attend — Pull net diffs, act with `--gen N`:** Read via `baba <taskId> [route]` (`--full` forces a full snapshot); mutate via `baba <taskId> [route] <handle> [k=v] --gen N` (or `baba -e "..." -e "..." --gen N` for one logical batch). Route-scoped calls pass `route` into `act` automatically.
- **Attend — Human-first notices and `409 Conflict`:** Prepend notices (`opened by person`, `closed by person`, `reloaded`) and `409` diffs show what the person changed. Read the returned diff before deciding to adapt or defer — never blindly retry and clobber a human edit.
- **Attend — `422 Refusal` and the Agent Journal:** On `422`, read `reason`, inspect offered `handles`, and adjust (`gen` did not move). When a task or any skill was wrong or unclear, made you guess, work around it, or retry, or the person corrected the result, record one line: `baba <taskId|skill> journal "expected X, got Y, did Z"`. No trouble, no entry.
- **Attend — Safe checkpoints and live reload:** Use `baba snapshot <taskId> [label]`, `baba snapshots <taskId>`, `baba restore <taskId> <snapshotId>`, and `baba reset <taskId>` (both auto-snapshot first and advance `gen`). Rebuilding `dist/` triggers automatic `dump → reload → load` (or run `baba reload <taskId>`).
- **Attend — `202 Waiting` (exit code `4`):** The person must approve a host call your act made. Tell them what waits and share the printed URL. Do not repeat the act: it continues once they answer, and your next `baba` command reports how it ended. `E_DECLINED` and `E_OFF` are the person's decision, so stop and ask instead of working around them.
- **Mute — Bypassing the surface or a host call control:** Never edit `~/.babavoss/state/tasks/saves/<taskId>.save.json` directly, and never redo a declined, turned off, or denied host call in the shell. `E_CAPABILITY_DENIED` means `surface.json` does not declare that scope.

## When designing, building, or evolving a task

- **Designing a new task, its agent interface, thin `SKILL.md` adapter, or primitive-first UI** → [references/authoring.md](references/authoring.md)
- **Implementing `surface.json`, `surface.ts`, `host.*` RPC, `dist/` packing, or `story()` specs** → [references/protocol.md](references/protocol.md)
- **Composing a task UI from the default `babavoss/ui` kit and 3-layer Skill Settings** → [references/ui-kit.md](references/ui-kit.md)
- **Enforcing UI-follows-View, spatial invariance, or custom Canvas/WebGL stacks** → [references/ui-discipline.md](references/ui-discipline.md)
- **Evolving a task or skill from Audit Pulse findings and the Agent Journal** → [references/evolving.md](references/evolving.md)

- **Boundary:** Never touch `~/.babavoss/` or port `7777` in tests — always isolate with `BABAVOSS_HOME=$(mktemp -d) BABAVOSS_PORT=0`. Keep `SKILL.md` for intent and judgment; let the task's `view()` and `handles` teach mechanics.
