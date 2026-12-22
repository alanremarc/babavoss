# Baba Studio (Baba VOSS)

Minimalist **Task-First Browser-Runtime Skill OS**: a single resident Host Daemon (`127.0.0.1:7777`) serving the multi-route **Baba Studio** viewer (`/`), live-reloading skill bundles on source edits, labelling, measuring, and holding host calls, and routing agent CLI transport (`baba`) to concrete browser or headless **Tasks** (`taskId`).

Read [docs/DESIGN.md](./docs/DESIGN.md) before making architectural or protocol changes. Design leads code: keep terminology identical and update `docs/DESIGN.md` if an invariant changes.

## Hexagonal Layers & Build Order

Build strictly bottom-up; never invert a layer boundary.

| Layer | Path | Role | Allowed Imports |
| --- | --- | --- | --- |
| **0 — Contracts** | `backend/internal/contracts/`, `sdk/contracts/` | Pure Go & TS protocol types, envelopes, task lifecycle types, error codes, port interfaces (`HeadlessRuntime`, `HostCapabilities`, `SaveStore`, `AuditLog`, `JournalStore`) | **Nothing** (stdlib/types only) |
| **1 — Core** | `backend/internal/core/`, `backend/internal/salience/`, `sdk/core/` | Pure domain logic, **zero I/O** (plus Go promptware scanner): `TaskRegistry` keyed by `taskId` (headless ↔ browser promotion), `<skill>.<taskId>.localhost` host parser, capability scopes + host call controls, per-task net-diff engine, `--gen` concurrency guard, Salience GFM microscope, audit self-diagnostics analyzer, TS `story()` harness | Layer 0 (`contracts/`) only |
| **2 — Daemon & Adapters** | `backend/internal/daemon/`, `backend/internal/daemon/studioembed/`, `backend/internal/adapters/{stores,capabilities,watcher,headless,service,fspicker}/` | Single static Go Host Daemon (`127.0.0.1:7777`, `CGO_ENABLED=0`) embedding pre-built `frontend/` (`//go:embed`), conventional `fsnotify` `SkillWatcher` (`SKILL.md`, `references/`, `dist/`), `saves/<taskId>.save.json` / `audit/<taskId>.jsonl` adapters, `host.*` capability executors, `HeadlessRuntime` adapters (pure-Go QuickJS-NG via `wazero`) | Layer 0 & 1 (`backend/internal/contracts`, `backend/internal/core`, `backend/internal/salience`) |
| **3 — CLI, SDK Client & Studio UI** | `backend/cmd/baba/`, `backend/internal/cli/`, `sdk/client/`, `sdk/ui/`, `frontend/` | `backend/cmd/baba` + `backend/internal/cli/` (`baba` static Go CLI: `open`, `tasks`, `skills`, `close`, `reload`, `snapshot`, `snapshots`, `restore`, `reset`, `<skill|taskId> view/act --gen`, `-e` batch, `diagnose`, `journal`, `daemon`, `service`); `sdk/client/` browser SDK + `sdk/ui/` + tab-strip `frontend/` Baba Studio SPA | Layer 0 & 1 only (`backend/internal/cli/` never imports `backend/internal/daemon/`) |
| **4 — Skills, Scripts & Tests** | `skills/`, `scripts/`, `tests/` | Visual interactive skills and headless scripts (`SKILL.md`, `surface.json`, `surface.ts`, optional `ui/`, split `dist/surface.js` + `dist/ui.js`); Go tests, `story()` specs, frontend unit tests, and black-box `./dist/baba` E2E specs | Skills: zero host runtime imports; depend only on `window.__surface` + optional `babavoss/*` SDK; skill/agent owns `dist/` builds |

## Core Invariants (Never Violate)

- **Consolidated terminology — "task"**: a **task** (`taskId`) is saved state that a person and an agent work on together, through a program that runs in a browser runtime, with or without a tab. The state is the task: keep the work in it, and fetch the outside world again. The program is the skill's code, not the task. `baba` is the CLI and project workbench; `babavoss` is the host/studio.
- **Multi-instance tasks with explicit `taskId`**: each `(workspace, skill)` pair supports `1..N` independent tabs (`baba open <skill> [--id <taskId>]`). Agents always address an explicit `taskId` (`baba <taskId> /`, `baba <taskId> act ... --gen N`); bare skill names fail with the list of open/saved tabs so human and agent work never collides silently. Opening a headless task in a browser promotes it seamlessly with state intact.
- **Auto-checkpoint & Snapshots**: every non-quiet `gen++` writes through to `~/.babavoss/state/tasks/saves/<taskId>.save.json`. Manual and auto snapshots live under `~/.babavoss/state/tasks/snapshots/<taskId>/` (auto deduped & capped at 20; manual preserved). `reset` and `restore` auto-snapshot current state first and advance `gen` strictly monotonically so stale agents always receive `409 Conflict`.
- **One browser tab hosts one workspace**: the first path segment is always the workspace name (`/<workspace>/tasks/<taskId>`) and alone decides it; `/` is the workspace picker, with git worktrees nested under their repository. One daemon serves all; a tab receives only its workspace's tasks and events. Switching saves the live tasks and unloads them, and they reopen on return.
- **Browser-model Studio (floating task bar, home tab = skills)**: the task bar is a pill floating over the bottom left of the page. At rest it shows only the workspace's avatar and, in a task, that task's avatar; hover, keyboard focus, or a first touch unfolds every open task with its name. Its first tab is home: the workspace's avatar, not closable. Every other tab is one live task (`taskId`) of this workspace shown as its avatar (circles mirrored around the centre in half-steps of one hue, derived from the `taskId`) and skill name, with no skill icon. Tabs are about UI only: a tab's menu (right-click; it opens above the tab, left-aligned) holds task-state actions (snapshots/reset/reload/popout/copy/close/delete, `Show in babavoss`, `New tab`), never Promptware, Audit, or Settings. A right click on the workspace's avatar opens `Audit`, `Settings`, `Copy path`, and `Exit`. The home tab is the workspace's **skills page**: one list of every skill with its open and saved tasks counted. A row opens the skill's Promptware, play continues its latest task or starts the first, and unfolding a row lists its tasks and `New task`. Above the list, an audit widget shows the clean rate at a glance and opens the `Audit` page. One top bar holds breadcrumbs (`<workspace> / <skill> / …`), the page's own tools, the `Settings` button, and `Exit` back to the picker. `Settings` is the one modal: it opens over the page it was asked from, for the workspace or, on a skill's page, for that skill. `Remove workspace` lives in the picker. `Cmd/Ctrl+K` goes home, and from home back to the last task. For a skill, `Audit` filters `/__api/audit?skill=<name>` and `Settings` mounts the skill's registered component inside a lease-free cross-origin settings iframe backed by `skills.<name>` in the 3-layer `settings*.json` files.
- **Decoupled skill builds & conventional live reload**: skills build their own `dist/` (split into Phase 1 `dist/surface.js` + optional Phase 2 `dist/ui.js`); the Go host never compiles skills at runtime, and `backend/internal/adapters/watcher` watches `<skillDir>`, `<skillDir>/references/`, and `<skillDir>/dist/` (`skills_changed` on promptware edits; `dump → reload → load` on `dist/` edits).
- **3-layer scoped configuration (User → Project git-tracked → Local override)**:
  - **User (`~/.babavoss/config/`)**: global defaults, and user/global audit.
  - **Project (`<project>/.baba/{settings,audit}.json`)**: git-tracked so host call controls and project preferences travel naturally to clones and worktrees.
  - **Local (`<project>/.baba/{settings,audit}.local.json`)**: git-ignored per-worktree overrides.
- **Host calls are observed, not guarded**: tasks run cross-origin on `<skill>.<taskId>.localhost:<port>` with `frame-ancestors http://localhost:<port>`, `connect-src` limited to their own origin, and zero ambient Node/Bun/OS authority. The person trusts their tasks; the `host.*` boundary exists to categorize, label, measure, and control calls. Authors label calls (`label`, `kind`: `read` | `change` | `send` | `run`, `sensitive`), the host never guesses, and an unlabelled call still runs. Each call is logged to `audit/<taskId>.jsonl` with its outcome and cause (`system` when unknown). The person sets `auto` | `ask` | `off` per kind or label in `settings.calls`; by default only an agent's `send` asks. A held call lives in memory only and is dropped, never run, when the daemon restarts or the task closes. File paths must stay inside the scopes in `surface.json` (symlinks resolved); `host.exec` and `host.net` need no declaration.
- **Two-phase boot**: `surface.ts` → `dist/surface.js` boots unconditionally and sets `window.__surface = { view, act, dump, load }`; `ui/` → `dist/ui.js` mounts only when `!window.__SURFACE_HEADLESS`.
- **No repo pollution from runtime state**: runtime saves, daemon state, and audit logs live under `~/.babavoss/` (or `BABAVOSS_HOME`); only intentional git-tracked `.baba/*.json` config lives in repositories.

## Code Conventions

- **Host & CLI**: Go >= 1.25 (`CGO_ENABLED=0` static binary; pure-Go QuickJS-NG via `wazero` for headless Phase 1).
- **UI, Kit & Skill Authoring**: Bun >= 1.4 executing TypeScript (`scripts/build-studio.ts`, `scripts/build-skills.ts`, `story()` specs).
- **TypeScript**:
  - Erasable syntax only (`erasableSyntaxOnly: true` — no `enum`, no `namespace`, no parameter properties).
  - Explicit `.ts` extensions on relative imports; `import type` for type-only imports (`verbatimModuleSyntax: true`).
  - Strict mode (`strict: true`, `noUncheckedIndexedAccess: true`); **no `any`**.
- **Style**:
  - No semicolons; double quotes; trailing commas on multiline lists in TS; `gofmt` in Go.
  - Every `.ts` and `.go` file opens with a concise 1-line comment stating its role.

## Testing & Verification

Run before every commit:

```bash
bun run build:studio && bun run build:skills && bun run build:go
bun run test:go && bun run check && bun test
```

- **Process / E2E specs**: MUST isolate runtime state in a throwaway home and ephemeral port — never touch `~/.babavoss` or port `7777`:
  ```bash
  BABAVOSS_HOME=$(mktemp -d) SURFACE_PORT=0
  ```
- Never use fixed `sleep` waits in tests; poll on state conditions with timeouts.

## Commits & Promptware

- Conventional Commits: `type(scope): summary` (imperative, lowercase, no trailing period; scopes: `contracts`, `core`, `daemon`, `cli`, `client`, `skills`, `docs`).
- No co-author or tool-credit trailers in commits.
- When authoring or operating skills, follow [.agents/skills/babavoss/SKILL.md](./.agents/skills/babavoss/SKILL.md).
