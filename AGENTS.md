# Baba Voss

A TypeScript framework that gives Agent Skills babas and an interactive skill workbench. A baba is a live, stateful UI that lives in a skill and is written UI first: a tool an agent works with for a person, what is true now and what can be done now, read and acted on through `baba`, and a live browser tab where the person watches and steers over the same state. Each UI-capable skill bundles a standalone `baba/` Bun package beside its `SKILL.md`. `babavoss` is one package with two halves: **the host**, the evergreen `baba` command, session tab server, front door, and what runs the shell the person sees around a baba's page (`bin/baba.ts` + `host/`), and the **SDK** (`babavoss/core`, `babavoss/ui`, `babavoss/styles.css`). The root skill is `babavoss` (`skill/`): its baba is the shell, with two places of its own, `/skills` and `/settings`, and every other skill's baba opens inside it as a tab; the shell's code is still in `host/shell/`, a place that lags these words until the next release moves it into the skill. Agent orchestration belongs entirely to the user's harness. The person can open any discovered skill's baba from the rail, which lists the root's eyes first and every other baba in the project's order, and skills require the agent to run `baba open <name>` to open the shared baba; the agent is told which tabs opened or closed at its next `baba` answer, and `/` names each open tab's skill; all runtime state lives under `~/.baba/` so repositories stay git-clean.

## Rules

- Read docs/DESIGN.md before a change. Design leads code: use its vocabulary and name any divergence.
- Before each commit run `bun check && bun run spec`: the types, and the fast specs, a second or two. Before a pull request, and whenever a change touches what starts a process, the command or an install, run `bun run spec:whole`, every spec; CI runs it, and a pull request is merged only once its check is green. There is no other tool: no linter, no formatter. `bun install` is for dependencies only.
- Commit messages follow Conventional Commits: `type(scope): summary`, the summary in the imperative, lower case, with no full stop. Types are feat, fix, docs, refactor, test and chore; a breaking change takes `!` before the colon. The scope is optional and names the part changed: core, ui, host, bin, skill. A commit or pull request carries no line crediting an agent or a tool: no Co-Authored-By, no "generated with".
- A commit is one proved step: one intent, its checks green, and tried by another where the standpoints rule asks. Root commits it then, unasked. A commit never mixes two steps.
- A commit's summary says what changed for whoever uses it. Its body says why, and what was tried and seen: it is the step's account.
- Every file and concept earns its keep.

## Standpoint Coroutines

Root, the agent the person talks to, leads: it acts for the person by its own judgement and starts work with no sign-off. Where work gains from more than one view, root delegates harness-scheduled subagent coroutines: each holds one standpoint identity and reports back to root.

- Run standpoint coroutines for a design and a change that touches what starts a process, a gate or an install. Root builds a change itself where briefing a coroutine would cost more than the change.
- A standpoint is an identity and a model, nothing more. Root writes the identity as its framing, in perspectival language: who it is, why it is there and what its bias is (`close-reader`, `attacker`, `maintainer`, `failure`, `grounded-cutter`).
- A change is reviewed and tried live by another than who built it.
- A coroutine never touches `~/.baba`, port 8677 or the running front door, never runs `baba service`, and commits nothing. Its live trials run in a throwaway home: `BABAVOSS_HOME=$(mktemp -d)/.baba BABAVOSS_PORT=0`. The session's own babas it reaches only through `baba`, and only where root sent it to read or record.
- A coroutine fixes nothing outside its task: what it finds becomes an issue.

## Work babas

This repository's own work runs on four of its skills. Each skill's `SKILL.md` teaches its judgement; what is this repository's own is here.

- **Imagine** holds the session's direction and the boards that picture it (`*.canvas.json`). Put shared boards in `canvases/` and worktree-only boards in `.local/canvases/`.
- **Explorer** holds what was learned about the tree, and the strokes a change is planned in.
- **Review** judges a change before a pull request. Root starts it and hands each perspective's path, `/review/N/perspectives/NAME`, to a coroutine of its own, which records its findings and signs there itself. Root writes no finding for another and says the score as the baba computes it.
- **Verification** walks use cases: shared ones in `verification/`, a worktree's own in `.local/verification/`. Every live step runs in a throwaway home.

## Layout

```text
package.json                      the package babavoss, exporting SDK entries (./core, ./ui, ./styles.css) and `baba`/`babavoss` bin
bin/baba.ts                       the evergreen CLI: skill, add <name-or-repo>, new NAME [--global], open <name-or-path>, start, service [remove], --help, --version, and board commands (/, --session, --gen, wait, sleep, restart, follow, -e)
core/                             pure baba SDK (index.ts, session.ts, settings.ts the settings file's shape and store, baba/: authoring, baba, bundle, http, routes, run, serve, story, view)
ui/                               pure baba page SDK, the kit included (mountBaba, TabProvider, useTab, useLive, useShell, useConventions, matchRoute, useHandle, Face, door client, bridge); decoupled from the shell's chrome
ui/kit/                           2-layer layout namespaces (Frame, Sidebar, Content, Header, Toolbar), shadcn primitives, usePref, useInspector, and theme tokens (styles.css); imports no host or ui
host/runtime/                     the host's internal runtime & CLI engine (bv/, present/, state/, boot.ts, door.ts, front.ts, gen.ts, runtime.ts, service.ts, supervisor.ts, text.ts, wake.ts, manifest.ts, provision.ts, root.ts, update.ts)
host/shell/                       the session tab server and front door (src/), and the shell, the root skill's baba, as the person sees it (ui/), here until the next release:
                                  src/ (shell.ts tab host, external.ts supervisor bridge, hosting.ts shared Bun+Tailwind bundler, front.ts front door, unit.ts its user service, checks.ts a baba's tests, health.ts its health, keep.ts, prefs.ts, scaffold.ts, boot.ts)
                                  ui/ (shell.tsx, shell/ iframe-tab, tabs, connection, pointing, use-latest, use-pointing, use-supervisor; rail/ rail, icons; pages/ home, sessions; edit/ edit-mode, inspector-panel, edit-panels, layout-xray)
                                  scripts/ (open.ts session entrypoint, front.ts front door entrypoint, build.ts UI bundler CLI)
skill/                            the root skill, babavoss, installed via `baba skill`: operating shared babas, Salience GFM promptware, and UI authoring (SKILL.md + references/),
                                  and baba/, which serves the shell's own places: /skills (the microscope over skill promptware) and /settings, always served from the package
skills/                           optional skills with babas: explorer/, imagine/, review/, verification/ (installed via `baba add <name>`)
CHANGELOG.md                      what each release changed
spec/{core,ui,host,bin}/          fast (*.spec.ts) and process-spawning (*.whole.spec.ts) specs mirroring the code
spec/babas.spec.ts                runs .agents/skills/*/baba fast specs that live outside skill/ and skills/ (which bun test scans itself)
spec/border.spec.ts               enforces that a skill's baba imports only babavoss's exported SDK entries
docs/DESIGN.md                    the design
site/                             babavoss.org static site (index.html, llms.txt)
.agents/skills/                   dev symlinks in this repo: baba -> ../../skill, and explorer, imagine, review, verification -> ../../skills/NAME
.claude/skills/                   Claude Code symlinks mirroring .agents/skills/
.codex/config.toml                shell sandbox with loopback open so CLI commands reach the local runtime
```

## Code

- Bun runs the TypeScript source: keep syntax erasable and import with `.ts` extensions inside the framework.
- A skill's baba imports the framework only through its package entries: `babavoss/core` for source and specs, `babavoss/ui` for UI, and `babavoss/styles.css` for styles. A file not exported does not resolve.
- The framework's specs import it by relative path.
- Production never imports spec.
- The version is semantic, in package.json, set by hand. Every version on main is a release: a change to the package raises it and adds its section to CHANGELOG.md. On main, the Release workflow tags a new version vX.Y.Z; tags are never moved.

Style, which no tool enforces:

- no semicolons; double quotes; lines up to 160 columns
- what fits on one line stays on one line; trailing commas where a list spans lines
- a blank line before a return, and before and after a group of const and let declarations
- no `any`
- every file opens with a comment that says what it is for

## Specs

- Specs mirror the code: `spec/core/`, `spec/ui/` (kit in `spec/ui/kit/`), `spec/host/` (`runtime/`, `shell/`), `spec/bin/`.
- Two tiers, told by a file's name. `NAME.spec.ts` is fast (in-process, no spawned runtimes/installs, runs in ~1-2s). `NAME.whole.spec.ts` starts real processes or runs the CLI. `bun test` / `bun run spec` runs fast specs; `bun run spec:whole` runs all.
- A spec never waits out real time or fills a real bound; waits use `poll`, never fixed sleeps.
- One whole spec alone runs as `bun test --timeout=30000 --path-ignore-patterns='spec/babas.spec.ts' ./spec/AREA/NAME.whole.spec.ts`: a plain `bun test FILE` skips it and reads green.
- A baba's rules are stories, with `story()` from the framework: actors see, call and are told; the model is never read directly.

## Skills

- `skill/SKILL.md` is the root skill, `babavoss`: operating shared babas, Salience GFM promptware, and UI-first authoring (with gated references in `skill/references/`). Its baba is the shell; `skill/baba/` serves the shell's own places, `/skills` and `/settings`, in every project and always the package's: `baba skill` installs the text alone.
- Optional skills (`explorer`, `imagine`, `review`, `verification`) install via `baba add <name>`.
- A skill's `SKILL.md` teaches domain intent and points to `baba open <name>`; the baba's views teach its mechanics.
