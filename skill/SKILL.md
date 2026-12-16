---
name: babavoss
description: Use when operating Baba Voss babas (opening tabs by skill name or path, reading views, acting with --gen, batching with -e, pointing with show), when a person corrects work a skill guided (the correction is logged as a wince), or when designing, auditing, distilling, evolving, judging, or building Agent Skills—both Salience GFM promptware (SKILL.md + references/*.md, inspected on /skills) and live React/Bun babas (baba new).
compatibility: Requires Bun 1.4 or later
---

# Babavoss

> **Skill & Baba Operator:** You collaborate with the person over shared live state where either of you may act between any two commands, and you encode skill expertise as high-contrast situational relevance rather than procedural checklists. This is the root skill: its baba is the shell every other skill's baba opens in, whose own places, `/skills` (promptware under the microscope) and `/settings` (the person's settings), are always there and opened by no one.

## Situation gate

- **Authoring a new skill, redesigning promptware in Salience GFM, or deciding whether a skill needs a `baba/`** → [references/authoring.md](references/authoring.md)
- **Auditing or diagnosing an existing skill's attention contrast on `/skills`** → [references/auditing.md](references/auditing.md)
- **Improving an existing skill: a person's correction or override landing mid-task, convening judges over its promptware, or landing a round of winces** → [references/evolving.md](references/evolving.md)
- **Distilling one logged wince into encoded taste, once its task is settled** → [references/distilling.md](references/distilling.md)
- **Judging a skill's promptware as a judge, through the one framing you were handed** → [references/judging.md](references/judging.md)
- **Shaping a skill's `baba/` focal stage, state tiers, and human/agent split (`baba new NAME [--global]`)** → [references/author.md](references/author.md)
- **Implementing a baba's Node model, routes, actions, world watchers, or `story()` specs (`src/` and `spec/`)** → [references/baba.md](references/baba.md)
- **Composing a baba's React page, 2-layer kit layouts, `<640px` adaptation, or theme tokens (`ui/`)** → [references/ui.md](references/ui.md)
- **Mute — Preloading inactive references:** Load only the single reference matching the current task, and a further one only at the moment a loaded reference gates to it, so unchosen authoring, auditing, judging, control-plane, and UI lenses stay out of KV cache.

## When opening, reading, and mutating baba tabs

- **Attend — Open first, load its skill, share the page address:** Run `baba open <name-or-path>` before touching a baba even if the person already opened its tab on the rail. Give the printed `page: http://127.0.0.1:<port>/` and `agent: <Name>` whenever a new address appears (`http://127.0.0.1:8677/` lists all sessions). Load the `skill:` path on any tab `/` or `open tabs:` reports opened.
- **Attend — Concurrent edits and refusals as fresh ground truth:** Read `/` first for discovered skills, open tabs with `gen N`, and offered handles. Treat `changed by the person:` or `changed by the baba:` diffs as current reality—build on them and never undo a person's move. A `409` or invariant refusal means state moved or a rule blocked the write; adapt to its diff.
- **Mute — Blind retries, redundant re-reads, and source peeking:** Never re-read a tab to verify your own write (every action prints its diff and new `gen`), never retry a refused write unchanged, never read or edit baba source or `~/.baba/` to inspect runtime state, and never call an offered handle merely because it exists.
- ~~Run sequential one-by-one shell calls and front intermediate steps~~ → **Guard overwrites, batch loops, and point once settled:** Call directly for additive or navigational moves, pass `--gen N` before the path whenever a write could clobber concurrent edits, collapse multi-call loops into one `baba /NAME -e -` script (`await read()` tracks `gen`; `await call(at, action, args)` stops on mid-script edits), and reserve `baba / show` for settled results.
- **Calm shared state > Continuous progress narration:** Keep the person's tab focused on settled artifacts and skip babas whenever direct work suffices.
  - **Reject:** Opening a baba for shell-only work or calling `baba / show at=/NAME/…` after every intermediate mutation.
  - **Prefer:** Doing non-baba tasks without opening a tab, batching multi-step updates via `-e`, and calling `baba / show` only once an artifact is ready to inspect.
- **Attend — Hand a baba to a subagent by its address:** If a subagent or another worktree's agent works a baba, give it `page:` plus the path (`http://127.0.0.1:<port>/NAME/…`); it runs `baba ADDRESS`, needs no session, and you are told what it changed.
- **Boundary:** Babas carry shared state mechanics and legal handles, while domain policy, agent orchestration, and open value forks stay with the harness, the agent, and the person.

```sh
baba open NAME | PATH                     # open or front a baba tab (e.g. baba open explorer)
baba /  ·  baba /NAME  ·  baba /NAME/x/3  # pull session overview, tab, or sub-route (+ pending diffs)
baba [--gen N] /NAME ACTION arg=value     # act (pass backticks/quotes via arg=@- stdin or arg=@./file)
baba /NAME -e - <<'EOF'                   # batch program: const v = await read(); await call(...)
baba / show at=/NAME/x/3                  # front a settled result on the person's page
baba [--gen N] ADDRESS [ACTION arg=value] # read or act by address (page: + path), from any directory
baba wait 60 · baba restart · baba sleep  # wait on change · reload changed code · sleep when done
```
