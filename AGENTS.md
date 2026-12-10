# Baba Voss

A TypeScript framework that gives Agent Skills live, stateful UI surfaces. A surface is a tool an agent works with for a person: what is true now and what can be done now, read and acted on through `baba`, and a live browser tab where the person watches and steers over the same state. Each UI-capable skill bundles a standalone `surface/` Bun package beside its `SKILL.md`. `babavoss` is one package with two halves: the evergreen **Host** (`bin/baba.ts` + per-session shell runtime) and the **SDK** (`core`, `kit`, `shell/ui`). The person can open any discovered skill surface via the `+` launcher (shown as unacknowledged until the agent runs `baba open <name>`), and skills require the agent to run `baba open <name>` to open and acknowledge the shared surface; all runtime state lives under `~/.baba/` so repositories stay git-clean.

## Rules

- Read docs/DESIGN.md before a change. Design leads code: use its vocabulary and name any divergence.
- A change to docs/DESIGN.md needs proposed wording and a reason, then the person's approval, before it is written.
- Before each commit run `bun check && bun run spec`: the types, and the fast specs, a second or two. Before a pull request, and whenever a change touches what starts a process, the command or an install, run `bun run spec:whole`, every spec; CI runs it, and a pull request is merged only once its check is green. There is no other tool: no linter, no formatter. `bun install` is for dependencies only.
- Commit messages follow Conventional Commits: `type(scope): summary`, the summary in the imperative, lower case, with no full stop. Types are feat, fix, docs, refactor, test and chore; a breaking change takes `!` before the colon. The scope is optional and names the part changed: core, shell, kit, bin, skill. A commit or pull request carries no line crediting an agent or a tool: no Co-Authored-By, no "generated with".
- Every file and concept earns its keep.

## Canvas

Use the `canvas` skill to show diagrams and explanations as spatial boards (`*.canvas.json`). Put shared boards in `canvases/` and worktree-only boards in `.local/canvases/`.

- Enter `orchestration-mode` only when the person explicitly invokes it. Its skill covers worker worktrees, reports, and integration. The repository's checks and pull request rules still apply.

## Layout

```text
package.json                the package babavoss, exporting its SDK entries and `baba`/`babavoss` bin
bin/baba.ts                 the evergreen CLI: open <name-or-path>, new NAME [--global], start, and board commands (/, --gen, wait, sleep, restart, -e)
framework/core/             core layers: surface/ (model, view, action, serveSurface, story), runtime/ (door, gen CAS, supervisor, wake, text), manifest.ts (skill discovery), bv/ (standalone client)
framework/shell/            the session shell (zero built-in surfaces):
                            src/ (surface.ts tab host, external.ts supervisor bridge, hosting.ts shared Bun+Tailwind bundler, keep.ts, prefs.ts, scaffold.ts, conventions.ts)
                            ui/ (shell.tsx, rail.tsx top tab strip, home.tsx waiting desktop, iframe-tab.tsx, surface-app.tsx, bridge.ts, notifications, confirm modal)
                            settings/ (compact Appearance & Preferences modal backed by ~/.baba/settings.json)
                            scripts/ (open.ts session entrypoint, build.ts UI bundler CLI)
framework/kit/              2-layer layout namespaces (Frame, Sidebar, Content, Header, Toolbar), shadcn primitives, usePref, createStore, and theme tokens; imports no shell
skill/                      the `baba` skill (SKILL.md for operating surfaces + references/{author,layouts,primitives,surface}.md on demand)
CHANGELOG.md                what each release changed
spec/{core,shell,kit,bin}/  fast (*.spec.ts) and process-spawning (*.whole.spec.ts) specs mirroring the code
spec/surfaces.spec.ts       runs .agents/skills/*/surface fast specs alongside the framework's
spec/border.spec.ts         enforces that skill surfaces import only babavoss's exported SDK entries
docs/DESIGN.md              the design
site/                       babavoss.org static site (index.html, llms.txt)
.agents/skills/             project-local skills in this repo: baba, canvas, files, orchestration-mode
.claude/skills/             Claude Code mirrors/symlinks of the project-local skills
.codex/config.toml          shell sandbox with loopback open so CLI commands reach the local runtime
```

## Code

- Bun runs the TypeScript source: keep syntax erasable and import with `.ts` extensions.
- A skill surface imports the framework only through its package entries: `babavoss/core/index.ts` for source and specs, `babavoss/kit/index.ts` and `babavoss/shell/ui/index.tsx` for UI, and `babavoss/shell/ui/styles.css` for styles. A file not exported does not resolve.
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

- Specs mirror the code: spec/core/, spec/shell/, spec/kit/, spec/bin/.
- Two tiers, told by a file's name. `NAME.spec.ts` is fast (in-process, no spawned runtimes/installs, runs in ~1-2s). `NAME.whole.spec.ts` starts real processes or runs the CLI. `bun test` / `bun run spec` runs fast specs; `bun run spec:whole` runs all.
- A spec never waits out real time or fills a real bound; waits use `poll`, never fixed sleeps.
- A surface's rules are stories, with `story()` from the framework: actors see, call and are told; the model is never read directly.

## Skills

- `skill/SKILL.md` covers operating existing skill surfaces; `skill/references/author.md` covers UI-first authoring (minimal viable UI for humans, full surface handles for agents).
- A skill's `SKILL.md` teaches domain intent and points to `baba open <name>`; the surface's views teach its mechanics.
