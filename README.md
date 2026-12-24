# Babavoss

**Shared stateful sessions for you and your coding agents—hosted by `babavoss` in SQLite, taught by the Babavoss Skill.**

Chat is a high-friction way to say *"move that card left"* or *"approve items 3 and 7"*, and static HTML previews are one-way: your agent cannot see what you click. Plain `SKILL.md` files are prose: your agent re-interprets the workflow from scratch every turn and keeps no structured state between turns.

With **Babavoss**, an agent compiles repeatable domain rules (a **program**) and optional web UI (a **screen**) from a skill, while the **`babavoss`** daemon hosts durable **sessions** of that program in SQLite. You manipulate the screen directly—**burning zero agent turns**—and one or many agents read stateless diffs and mutate the same session concurrently over CLI or HTTP.

![Without Babavoss you describe a visual change in a long chat message; with Babavoss you click it](site/point.svg)

![Your agent reads the carousel as text; you use the same carousel as UI](site/faces.svg)

![You edit between your agent's turns; it sees your changes on the next one](site/turns.svg)

[babavoss.org](https://babavoss.org)

## Overview

- **`babavoss` (static binary & daemon)** — HTTP/SSE server, QuickJS VM, SQLite store (`~/.babavoss/state/babavoss.db`), browser **`⌘K` HUD**, CLI client, login-service manager, and self-updater (`babavoss update`).
- **Babavoss Skill (promptware)** — Teaches coding agents how to operate `babavoss` and how to author & compile skill **programs** and **screens** into `$BABAVOSS_DIST/<skill>/` (`~/.babavoss/dist/<skill>/`).

**Use it when** work benefits from persistent state or direct manipulation alongside one or more agents: spatial canvases, comparisons, parameter tuning, triage queues, or multi-step state machines. **Skip it when** plain chat and file edits cover the job.

## Install

On macOS or Linux, install the `babavoss` daemon and add the Babavoss Skill to your [Agent Skills](https://agentskills.io) harness (Claude Code, Codex, Antigravity, etc.):

```sh
curl -fsSL https://babavoss.org/install.sh | sh
npx skills add alanremarc/babavoss -g
```

- `install.sh` installs the `babavoss` binary and registers the background login daemon on `127.0.0.1:7777` (upgrade anytime with `babavoss update`).
- Ask your agent to build a stateful skill for your workflow—or run `babavoss open` to open the browser HUD.

## How It Works

- **Built-in types, any UI stack:** `babavoss types` emits `babavoss.d.ts` (`window.__babavossProgram`, `window.__babavossHost`, `window.__babavossScreen`). Skills keep source in git, use any JS/UI stack (React, Tailwind, Vite, Node, or Bun), and compile into `$BABAVOSS_DIST/<skill>/`.
- **One view, every interface:** A skill's program projects a view once. Your browser renders it on screen; 1..N agents read it via `babavoss` CLI (`--since <gen>` stateless diffs) or plain HTTP (`Accept: text/plain`).
- **Multi-agent CAS concurrency:** Screen gestures mutate state immediately. Agent mutations carry `--gen N` optimistic concurrency—stale writes reject with `409` plus the diff of intervening changes.
- **SQLite persistence & JSON portability:** Sessions, 10-step rollback snapshots, event logs, and full-text search live in `~/.babavoss/state/babavoss.db`. `schemas` declarations govern migrations safely, and `babavoss export` / `import` moves sessions across machines as JSON.
- **Audited host boundary:** Local programs reach files, subprocesses, and HTTP only through named `host.{fs,exec,net}` calls recorded in `babavoss.db` and inspectable at `/-/audit`.

---

[Demo](https://babavoss.org) · [Babavoss Skill](skills/babavoss/SKILL.md) · [Design](docs/DESIGN.md) · [Changelog](CHANGELOG.md) · Apache 2.0
