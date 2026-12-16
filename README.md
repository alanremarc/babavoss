# Baba Voss

**Live UI for Agent Skills.** Give any skill a shared browser tab beside your chat — you shape things directly, and your agent picks up your changes on the next turn.

![Without baba you describe a visual change in a long chat message; with baba you click it](site/point.svg)

![Your agent reads the carousel as text; you use the same carousel as UI](site/faces.svg)

![You edit between your agent's turns; it sees your changes on the next one](site/turns.svg)

[babavoss.org](https://babavoss.org)

Instead of describing visual edits in paragraphs or tossing away static HTML previews your agent can't see you touch, Baba Voss gives your agent a local browser tab over the same state. Clicking or dragging never triggers surprise agent turns — when you reply in chat, your agent reads exactly what you changed and builds on it. Need a new view or control? Ask in chat and your agent grows the tool without losing your work.

## Who this is for

- **Use it if** you already work in Claude Code, Codex, or Antigravity and hit tasks where linear chat is the bottleneck — diagrams, side-by-side comparisons, timelines, parameter tuning, or multi-item triage where clicking is 10× faster than explaining.
- **Skip it if** plain chat and file edits already cover everything you need.

## Install

Requires [Bun](https://bun.sh) 1.4+ on macOS or Linux. Works with Claude Code, Codex, Antigravity, and any [Agent Skills](https://agentskills.io) harness.

Paste this to your agent:

```text
Install babavoss: read https://babavoss.org/llms.txt and follow it.
```

<details>
<summary>Or run the two commands yourself</summary>

```sh
bun add -g github:alanremarc/babavoss
baba skill
```

</details>

Optional skills you can ask your agent to add on demand:
- **`explorer`** — the project's tree, what changed in it, and a journal of what was learned about it that says by itself when it no longer holds.
- **`imagine`** — where the session heads, in your own words, and spatial boards that picture it.
- **`review`** — a change read through several perspectives, each reviewer recording its own findings, scored by arithmetic nobody writes.
- **`verification`** — use cases walked live, step by step, with what was actually seen.

## Properties that matter

- **Local and git-clean:** Runs on `127.0.0.1`. No cloud, no repo config files, no hooks; temporary state lives under `~/.baba/`.
- **Reusable:** Every UI, a *baba*, lives inside a standard Agent Skill folder, so a tool your agent builds once works across future sessions and repos.
- **An address per session:** Every session has its own, `http://127.0.0.1:<port>/`, kept for its life, and `http://127.0.0.1:8677/` lists them all. Run `baba service` once to keep them up from login on.
- **Sleeps automatically:** Pauses when you close the tab and wakes with your state intact the next time you ask, or open its address.

---

[Demo](https://babavoss.org) · [Agent manual & SDK](skill/SKILL.md) · [Architecture](docs/DESIGN.md) · [Changelog](CHANGELOG.md) · Apache 2.0
