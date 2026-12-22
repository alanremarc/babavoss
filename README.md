# Baba VOSS

**Live UI for Agent Skills.** Give any skill a shared browser tab beside your chat — you shape things directly, and your agent picks up your changes on the next turn.

![Without baba you describe a visual change in a long chat message; with baba you click it](site/point.svg)

![Your agent reads the carousel as text; you use the same carousel as UI](site/faces.svg)

![You edit between your agent's turns; it sees your changes on the next one](site/turns.svg)

[babavoss.org](https://babavoss.org)

Instead of describing visual edits in paragraphs or tossing away static HTML previews your agent can't see you touch, Baba VOSS gives your agent a local browser tab over the same state. Clicking or dragging never triggers surprise agent turns — when you reply in chat, your agent reads exactly what you changed and builds on it. Need a new view or control? Ask in chat and your agent grows the tool without losing your work.

## Who this is for

- **Use it if** you already work in Claude Code, Codex, or Antigravity and hit tasks where linear chat is the bottleneck — diagrams, side-by-side comparisons, timelines, parameter tuning, or multi-item triage where clicking is 10× faster than explaining.
- **Skip it if** plain chat and file edits already cover everything you need.

## Install

Runs as a single static `baba` binary on macOS or Linux (no Bun or Node required to run Baba Studio or packed skills; Bun 1.4+ is only needed when authoring JS/TS skills with the default kit). Works with Claude Code, Codex, Antigravity, and any [Agent Skills](https://agentskills.io) harness.

Install user-wide via [skills.sh](https://skills.sh) (omit `-g` for a single project):

```sh
npx skills add alanremarc/babavoss -g
```

Pick **`babavoss`** (and any optional skills below) from the installer prompt. The first time your agent invokes `babavoss` in a project, it downloads a prebuilt static `baba-<os>-<arch>` binary from GitHub Releases (or builds from source if needed), opens Baba Studio on that project (`http://localhost:7777/<project>`), and—if the auto-start daemon isn't installed yet—offers a link to Settings (`http://localhost:7777/<project>/settings`) where you can install it so future runs are faster and babavoss stays on port `7777`.

Optional skills included in the same repo:
- **`explorer`** — the project's tree, what changed in it, and a journal of what was learned about it that says by itself when it no longer holds.
- **`imagine`** — spatial boards that lay out in space what prose hides, nested by links.
- **`review`** — a change read through several perspectives, each reviewer recording its own findings, scored by arithmetic nobody writes.
- **`verification`** — use cases walked live, step by step, with what was actually seen.

## Properties that matter

- **Local and git-clean:** Runs on `127.0.0.1:7777`. No cloud, no hooks; runtime saves and audit logs live under `~/.babavoss/`.
- **Reusable:** Every UI, a *baba*, lives inside a standard Agent Skill folder (`surface.json` + `surface.ts` + optional `ui/`), so a tool your agent builds once works across future sessions and repos.
- **Isolated per task on one port:** Every live or saved session is a **Task** (`taskId`) running cross-origin on `http://<skill>.<taskId>.localhost:7777/`, framed inside Baba Studio (`http://localhost:7777/<project>`). One browser tab hosts one workspace; `http://localhost:7777/` is where you pick it.
- **Auto-checkpointed:** Every state change checkpoints to `~/.babavoss/state/tasks/saves/<taskId>.save.json`, so closed tasks resume intact and headless tasks promote seamlessly to browser tabs.

---

[Demo](https://babavoss.org) · [Agent manual & SDK](skills/babavoss/SKILL.md) · [Architecture](docs/DESIGN.md) · [Changelog](CHANGELOG.md) · Apache 2.0
