# Baba VOSS

**A baba is living software that you and AI share.** It opens in a browser tab beside your chat. You click, your agent types, and both of you change the same thing.

![Without baba you describe a visual change in a long chat message; with baba you click it](site/point.svg)

![Your agent reads the carousel as text; you use the same carousel as UI](site/faces.svg)

![You edit between your agent's turns; it sees your changes on the next one](site/turns.svg)

[babavoss.org](https://babavoss.org)

A chat message is a slow way to say "move this left", and your agent cannot see what you do in a static HTML preview. A baba has one state with two sides: a screen for you, and compact text for your agent. Clicking never starts an agent turn. When you reply in chat, your agent reads what you changed and builds on it. If you need another view or control, ask for it, and your agent changes the baba without losing your work.

babavoss is what keeps babas alive: it wakes them, saves them, updates them, and connects them to you, your agents, and your computer.

## Who this is for

- **Use it if** you work in Claude Code, Codex, or Antigravity and some work does not fit a chat: diagrams, side-by-side comparisons, timelines, tuning values, or sorting many items.
- **Skip it if** plain chat and file edits already cover everything you need.

## Install

One `baba` binary for macOS or Linux runs everything. You need Bun 1.4+ only to write skills with the UI kit. It works with Claude Code, Codex, Antigravity, and any [Agent Skills](https://agentskills.io) harness.

Install user-wide via [skills.sh](https://skills.sh) (leave out `-g` for one project):

```sh
npx skills add alanremarc/babavoss -g
```

Pick **`babavoss`** and any of the skills below. The first time your agent uses `babavoss`, it downloads the binary from GitHub Releases, or builds it from source, and opens Baba Studio on your project. If the host does not start by itself yet, your agent gives you a link to `Settings`, where you can turn that on.

Skills in this repository:
- **`explorer`**: a map of your project and of a change in it, with answers that say by themselves when they no longer hold.
- **`imagine`**: boards that lay out in space what prose hides, linked to each other.
- **`review`**: a change read by several reviewers, one perspective each, with a score computed from their findings.
- **`verification`**: use cases walked live, step by step, with what was actually seen.

## How it works

- **A skill brings a blueprint, and the blueprint spawns babas.** Each baba has its own code and state, and a name that says what it is about. Close it, and it sleeps on disk until you or an agent need it again.
- **Babas live in your project,** in `.baba/babas/`, which git ignores. A git worktree is a home of its own.
- **What the project should keep goes into git.** A skill can share state between all its babas in `.baba/blueprints/<skill>.json`, so it is reviewed, merged, and cloned like code.
- **Everything stays on your computer.** The host listens on `127.0.0.1:7777`. Your settings and audit logs live in `~/.babavoss/`.
- **Every baba has its own browser origin** and reaches your computer only through the host. Each call is labelled and recorded, and you choose which ones ask you first.

---

[Demo](https://babavoss.org) · [Agent manual & SDK](skills/babavoss/SKILL.md) · [Architecture](docs/DESIGN.md) · [Changelog](CHANGELOG.md) · Apache 2.0
