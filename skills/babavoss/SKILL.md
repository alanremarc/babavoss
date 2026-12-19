---
name: babavoss
description: Open Baba Studio on the current project, operate live tasks via `baba`, and author sandboxed browser-runtime skills (visual tasks and headless scripts). Use when starting or opening Baba Studio, reading/acting on a live taskId, handling human-opened tabs or `409`/`422` responses, or designing, implementing, live-reloading, packing, and testing a skill.
---

# Baba VOSS — Project Studio, Tasks & Skill Authoring

A **baba** is a sandboxed single-subject web app running inside a multi-instance **Task** tab (`taskId`, e.g. `review-a1b2c3d4` or explicit `--id`) at `http://<skill>.<taskId>.localhost:7777/`, framed inside the browser-model **Baba Studio** viewer (`http://localhost:7777/`: one header tab per live task, and the home tab listing workspaces and skills with each skill's Promptware, Audit and Settings). Visual skills and headless scripts obey the **same contract**: `surface.json` (optional `"settings": true`) + `surface.ts` (`window.__surface`), audit-first `host.*` RPC with opt-in human guardrails, auto-checkpointed `saves/<taskId>.save.json`, and per-tab snapshots under `snapshots/<taskId>/`.

## First Move — Open Baba Studio on This Project

When this skill is invoked (before operating tasks or answering about the workspace):

1. **Bootstrap the `baba` binary once if missing:** check `command -v baba`. If missing, download the prebuilt static Go binary from `https://github.com/alanremarc/babavoss/releases/latest/download/baba-<os>-<arch>` (e.g. `linux-amd64`, `linux-arm64`, `darwin-amd64`, `darwin-arm64`) to `~/.local/bin/baba` and `chmod +x` (no Bun or Node required to run Baba Studio or packed skills; or build from source with `CGO_ENABLED=0 go build -o ~/.local/bin/baba ./backend/cmd/baba`).
2. **Open Baba Studio on the current project:**
   ```sh
   baba open
   ```
   This registers the project directory, starts a temporary session server if no daemon is running yet, and prints the project studio URL (`http://localhost:7777/w/<slug>/`) and daemon status.
3. **Share the project link** (`http://localhost:7777/w/<slug>/`) with the person (or open it in the browser if requested).
4. **If the output reports `daemon: temporary` (auto-start daemon not installed):** additionally offer the Settings link (`http://localhost:7777/settings`) where the person can install the auto-start daemon under **Host → Daemon**, explaining that installing it will make the next run faster and keep babavoss always reachable on port `7777`. Never run `baba service install` without the person's consent.

## Situation Gates — Read Only What Fits

| When you are… | Read |
| --- | --- |
| Opening Baba Studio or operating an existing task via `baba` | Stay here — **Operating Loop** below |
| Designing a new skill, choosing script-only vs. visual, or auditing `SKILL.md` quality | [references/authoring.md](./references/authoring.md) |
| Writing `surface.json`, `surface.ts`, `host.*` calls, `dist/` packing, or `story()` tests | [references/protocol.md](./references/protocol.md) |
| Building a UI with the default Baba VOSS kit (Tailwind v4, shadcn, 2-layer layouts, OKLCH tokens) | [references/ui-kit.md](./references/ui-kit.md) |
| Enforcing UI-follows-View, spatial invariance (zero layout jumps), or using a custom vendor UI stack (Three.js, Canvas, Svelte) | [references/ui-discipline.md](./references/ui-discipline.md) |

---

## Operating Loop (`baba`)

1. **List existing tabs, then open or address an explicit `taskId`**
   - `baba open` — opens/registers the current project in Baba Studio and checks daemon status.
   - `baba tasks` (or `baba tasks --all` to include sleeping saved tabs) — lists every tab with `taskId`, skill, title, runtime (`browser` | `headless` | `closed`), and `gen`.
   - `baba open <skill> [--id <taskId>] [--headless]` — creates a new independent tab (or resumes `--id` if it already exists).
   - `baba <taskId> /` — returns the full view on first read and a **pull-based per-route net diff** thereafter (`--full` forces full snapshot). Bare skill names are rejected with the list of available tabs.
2. **Respect human-first notices**
   - When the person opens, closes, or reloads a task in Baba Studio, your next `baba` response opens with `notice: opened by person: <skill> (<taskId>)` (or `closed by person` / `reloaded`).
3. **Act with optimistic concurrency (`--gen N`)**
   - Only call handles explicitly offered in the latest `view`.
   - Always pass `--gen N` from your last read:
     ```bash
     baba <taskId> act <handle> --gen <N> '<json-payload>'
     ```
   - Batch sequential steps with `-e "<taskId> ..."` when they belong to one logical move; the batch advances `gen` per step and stops on the first `409` or `422`.
4. **Per-tab snapshots & clean reset**
   - `baba snapshot <taskId> [label...]` — saves a manual snapshot (never pruned by auto cap).
   - `baba snapshots <taskId>` — lists manual and auto snapshots newest-first.
   - `baba restore <taskId> <snapshotId>` / `baba reset <taskId>` — auto-snapshots current state first and advances `gen` monotonically so stale callers receive `409 Conflict`.
5. **Live-reload after editing a skill:**
   - Skill compilation is owned by the skill/project (build split `dist/surface.js` + optional `dist/ui.js` using the project's configured bundler, or `bun run build:skills` inside the babavoss repo).
   - Baba Studio watches conventional paths (`<skill>/`, `<skill>/references/`, and `<skill>/dist/`), refreshes the microscope on promptware edits, and automatically runs `dump → reload → load` on `dist/` edits (or trigger explicitly with `baba reload <taskId>`).
6. **Handle status codes cleanly**
   - **`409 Conflict`**: the human (or another caller) advanced `gen` since your read. Read the returned diff — **never blindly retry** and clobber the person's edit.
   - **`422 Refusal`**: a domain rule rejected the action (`gen` did not change). Read `reason`, inspect `facts` and offered `handles`, and adjust your approach.
   - **Journal**: if a skill misled you (unclear handle, missing fact, wrong promptware), record it in one line with `baba <taskId> journal "<what you expected, what happened>"`. Before improving a skill, read `baba <skill> journal`.
   - **`E_CAPABILITY_DENIED`**: the skill lacks a granted `host.*` capability (or its bundle hash changed). Baba Studio surfaces a live pending approval card on `/permissions` — never work around it in the shell behind the surface's back.

## Non-Negotiable Rules

- **Never bypass the surface**: read and mutate through `baba <taskId>`, not by editing `~/.surface/saves/<taskId>.save.json` directly.
- **Never silently install the OS daemon**: start the temporary server via `baba open` / `baba daemon start` and let the person install the auto-start service from Settings (`http://localhost:7777/settings`) or confirm `baba service install`.
- **Never touch `~/.surface/` or port `7777` in tests**: isolate trials with `SURFACE_HOME=$(mktemp -d) SURFACE_PORT=0`.
- **Keep `SKILL.md` for intent, `view()` for mechanics**: teach *when* and *why* in `SKILL.md`; let offered `handles` teach *how*.
