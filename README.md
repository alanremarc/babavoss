# babavoss

**babavoss is one skill. It teaches your agent to write skills that carry firmware, which makes them stateful tools.**

A session with such a tool is a **baba**. A **voss**, the host program of your machine, keeps every baba, runs its firmware, and gives it one address. You use a baba on a screen, your agent uses the same one as text, and everything it does is on record.

![Without baba you describe a visual change in a long chat message; with baba you click it](site/point.svg)

![Your agent reads the carousel as text; you use the same carousel as UI](site/faces.svg)

![You edit between your agent's turns; it sees your changes on the next one](site/turns.svg)

[babavoss.org](https://babavoss.org)

A chat message is a slow way to say "move this left", and your agent cannot see what you do in a static HTML preview. In a baba you both change one state. Clicking never starts an agent turn. When you reply in chat, your agent reads what you changed and builds on it.

A skill alone is prose: your agent repeats the procedure every time, and nothing is kept between turns. Firmware moves what needs no judgement into code that keeps state, refuses what its rules do not allow, and costs nothing to repeat.

**Use it if** you work with an agent and some work does not fit a chat: diagrams, comparisons, tuning values, sorting many items, or a procedure your agent keeps doing by hand. **Skip it if** plain chat and file edits cover what you need.

## Install

You need macOS or Linux, and Claude Code, Codex, Antigravity, or another [Agent Skills](https://agentskills.io) harness. Install the `babavoss` skill with [skills.sh](https://skills.sh) (leave out `-g` for one project):

```sh
npx skills add alanremarc/babavoss -g
```

Then ask your agent to open Baba Studio on your project:

1. It downloads the `baba` binary from GitHub Releases, starts the voss, and gives you a link.
2. If the voss does not start by itself yet, your agent also gives you a link to `Settings`, where you can turn that on.
3. Studio starts empty, because babavoss brings no tools of its own. Ask your agent to make a **tool**: a skill with **firmware** in it. You install, update, and share a tool the way you do any skill. Writing one with the UI kit needs Bun 1.4+.

## How it works

- **A tool is a skill:** `SKILL.md` tells an agent when to reach for it, and `firmware.js` is its logic. The voss finds tools in the skill folders of your project and in your own.
- **The voss keeps your babas,** in its own data folder. A baba points at a folder of yours, and nothing is written into it. You can fork a baba, and put back an earlier state.
- **A baba sleeps on disk** until you or an agent need it, and goes on where it stopped.
- **The voss runs on your computer,** at `127.0.0.1:7777`. Your babas, settings, and logs live in `~/.babavoss/`.
- **Firmware reaches files, programs, and the network only through the voss,** in your name. Each call is recorded, and you choose which ones ask you first.

---

[Demo](https://babavoss.org) · [Agent manual & SDK](skills/babavoss/SKILL.md) · [Design](docs/DESIGN.md) · [Changelog](CHANGELOG.md) · Apache 2.0
