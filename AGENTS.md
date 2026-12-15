# Baba Voss

A TypeScript framework that gives Agent Skills live, stateful UI surfaces. A surface is a tool an agent works with for a person: what is true now and what can be done now, read and acted on through `baba`, and a live browser tab where the person watches and steers over the same state. Each UI-capable skill bundles a standalone `surface/` Bun package beside its `SKILL.md`. `babavoss` is one package with two halves: **Tribe**, the evergreen shell (`bin/baba.ts` + `framework/tribe/`), and the **SDK** (`babavoss/core`, `babavoss/kit`, `babavoss/ui`, `babavoss/styles.css`). The person can open any discovered skill surface from the rail, which lists every one in the project's order, and skills require the agent to run `baba open <name>` to open the shared surface; each agent is told which tabs opened or closed at its next `baba` answer, and `/` names each open tab's skill; all runtime state lives under `~/.baba/` so repositories stay git-clean.

## Rules

- Read docs/DESIGN.md before a change. Design leads code: use its vocabulary and name any divergence.
- Before each commit run `bun check && bun run spec`: the types, and the fast specs, a second or two. Before a pull request, and whenever a change touches what starts a process, the command or an install, run `bun run spec:whole`, every spec; CI runs it, and a pull request is merged only once its check is green. There is no other tool: no linter, no formatter. `bun install` is for dependencies only.
- Commit messages follow Conventional Commits: `type(scope): summary`, the summary in the imperative, lower case, with no full stop. Types are feat, fix, docs, refactor, test and chore; a breaking change takes `!` before the colon. The scope is optional and names the part changed: core, tribe, kit, ui, bin, skill. A commit or pull request carries no line crediting an agent or a tool: no Co-Authored-By, no "generated with".
- A commit is one proved step: one intent, its checks green, and tried by another where the members rule asks. Root commits it then, unasked. A commit never mixes two steps.
- A commit's summary says what changed for whoever uses it. Its body says why, and what was tried and seen: it is the step's account.
- Every file and concept earns its keep.

## Members

Root, the agent the person talks to, leads: it acts for the person by its own judgement and starts work with no sign-off. Where work gains from more than one view, root seats members with the `tribe` skill: each holds one identity and works on the session's surfaces.

- Seat members for a design and a change that touches what starts a process, a gate or an install. Root builds a change itself where briefing a member would cost more than the change.
- A member is an identity and a model, nothing more. Root writes the identity as its framing, in perspectival language: who the member is, why it is there and what its bias is. Its name says the same in a word or two, so the person and every other member read it at once. Identities that have worked here: the person served (five chats open, sees only the page), the agent served (sees only what `baba` answers), the attacker (another site or process on this machine), the failure (a crash, a full disk, two starts at once), the maintainer (two years on, with only DESIGN.md), the grounded cutter (what exists already, and what can go).
- A change is reviewed and tried live by another than who built it.
- A member never touches `~/.baba`, port 8677 or the running front door, never runs `baba service`, and commits nothing. Its live trials run in a throwaway home: `BABAVOSS_HOME=$(mktemp -d)/.baba BABAVOSS_PORT=0`.
- A member fixes nothing outside its task: what it finds becomes an issue.

## Canvas

Use the `canvas` skill to show diagrams and explanations as spatial boards (`*.canvas.json`). Put shared boards in `canvases/` and worktree-only boards in `.local/canvases/`.

## Layout

```text
package.json                      the package babavoss, exporting SDK entries (./core, ./kit, ./ui, ./styles.css) and `baba`/`babavoss` bin
bin/baba.ts                       the evergreen CLI: skill, add <name-or-repo>, new NAME [--global], open <name-or-path>, join <session-name> <member-name>, start, service [remove], --help, --version, and board commands (/, --gen, --as, wait, sleep, restart, follow, -e)
framework/core/                   pure Surface SDK (index.ts, session.ts, surface/: authoring, bundle, http, routes, run, serve, story, surface, view)
framework/runtime/                internal Tribe runtime & CLI engine (bv/, present/, state/, boot.ts, door.ts, front.ts, gen.ts, runtime.ts, service.ts, supervisor.ts, text.ts, wake.ts, manifest.ts, provision.ts, root.ts, update.ts)
framework/kit/                    2-layer layout namespaces (Frame, Sidebar, Content, Header, Toolbar), shadcn primitives, usePref, useInspector, and theme tokens (styles.css); imports no host or ui
framework/ui/                     pure Surface Page SDK (mountSurface, TabProvider, useTab, useLive, useShell, useConventions, matchRoute, Face, door client, bridge); decoupled from Tribe's chrome
framework/tribe/                   Tribe: the session tab server & shell (zero built-in surfaces), and the machine's front door:
                                  src/ (surface.ts tab host, members.ts a session's members and their mail, promptware.ts a skill's text for Edit Mode, decisions.ts the decisions put to the person, external.ts supervisor bridge, hosting.ts shared Bun+Tailwind bundler, front.ts front door, unit.ts its user service, checks.ts, keep.ts, prefs.ts, scaffold.ts, boot.ts)
                                  ui/ (shell.tsx, rail.tsx side rail of surfaces & members' faces, members.tsx a page for each member, presence.ts who acts on each tab, sessions.tsx front door's sessions page, home.tsx waiting page, iframe-tab.tsx, edit-mode.tsx, edit-panels.tsx, promptware.tsx, layout-xray.ts, icons.tsx)
                                  settings/ (the settings page at /settings, Appearance & Preferences backed by ~/.baba/settings.json)
                                  scripts/ (open.ts session entrypoint, front.ts front door entrypoint, build.ts UI bundler CLI)
skill/                            the bundled `tribe` skill installed via `baba skill`: surfaces, and root and members (SKILL.md + references/{root,author,layouts,primitives,surface}.md)
skills/                           optional on-demand skills installed via `baba add <name>`: canvas/, files/
CHANGELOG.md                      what each release changed
spec/{core,kit,ui,tribe,bin}/      fast (*.spec.ts) and process-spawning (*.whole.spec.ts) specs mirroring the code
spec/surfaces.spec.ts             runs skills/*/surface fast specs alongside the framework's
spec/border.spec.ts               enforces that skill surfaces import only babavoss's exported SDK entries
docs/DESIGN.md                    the design
site/                             babavoss.org static site (index.html, llms.txt)
.agents/skills/                   dev symlinks in this repo: tribe -> ../../skill, canvas -> ../../skills/canvas, files -> ../../skills/files
.claude/skills/                   Claude Code symlinks mirroring .agents/skills/
.codex/config.toml                shell sandbox with loopback open so CLI commands reach the local runtime
```

## Code

- Bun runs the TypeScript source: keep syntax erasable and import with `.ts` extensions inside the framework.
- A skill surface imports the framework only through its package entries: `babavoss/core` for source and specs, `babavoss/kit` and `babavoss/ui` for UI, and `babavoss/styles.css` for styles. A file not exported does not resolve.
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

- Specs mirror the code: `spec/core/`, `spec/kit/`, `spec/ui/`, `spec/tribe/`, `spec/bin/`.
- Two tiers, told by a file's name. `NAME.spec.ts` is fast (in-process, no spawned runtimes/installs, runs in ~1-2s). `NAME.whole.spec.ts` starts real processes or runs the CLI. `bun test` / `bun run spec` runs fast specs; `bun run spec:whole` runs all.
- A spec never waits out real time or fills a real bound; waits use `poll`, never fixed sleeps.
- A surface's rules are stories, with `story()` from the framework: actors see, call and are told; the model is never read directly.

## Skills

- `skill/SKILL.md` covers operating existing skill surfaces; `skill/references/author.md` covers UI-first authoring (minimal viable UI for humans, full surface handles for agents).
- A skill's `SKILL.md` teaches domain intent and points to `baba open <name>`; the surface's views teach its mechanics.
