# babavoss

A **baba** is living software that a person and AI share: one unit of code and that code's state. A **voss** is the program that keeps babas alive on one machine. It (`127.0.0.1:7777`) runs them, shows them in **Baba Studio**, and gives agents the same babas through the `baba` CLI.

Read [docs/DESIGN.md](./docs/DESIGN.md) before you change architecture, protocol, or file layout. §0 holds the model and its words. Design leads code: use its words, and update it when an invariant changes.

**Plain words only.** *Baba* and *voss* are the only words of our own. The code and older docs still say `host` or `daemon` for the voss; `host.*` stays the name programs call. Never bring back `task`, `page`, `surface`, `handle`, `workspace`, or `project` for a baba, blueprint, action, or home. They live on only in the `legacy` files and in the readers of old files.

## Layers

Build bottom-up. Never import from a higher layer.

| Layer | Path | Role | May import |
| --- | --- | --- | --- |
| **0 Contracts** | `backend/internal/contracts/`, `sdk/contracts/` | Wire and file types, error codes, port interfaces | nothing |
| **1 Core** | `backend/internal/core/`, `backend/internal/salience/`, `sdk/core/` | Pure rules without I/O (`salience` also scans promptware files), `story()` | 0 |
| **2 Host** | `backend/internal/adapters/*/`, `backend/internal/daemon/` | Files, host calls, runtimes, watcher, server, embedded Studio | 0, 1 |
| **3 Clients** | `backend/cmd/baba/`, `backend/internal/cli/`, `sdk/client/`, `sdk/ui/`, `frontend/` | CLI, browser SDK, UI kit, Studio | 0, 1 (`cli/` never imports `daemon/`) |
| **4 Skills & tests** | `skills/`, `scripts/`, `tests/` | Bundled skills, builds, specs | skills see only `window.__baba*` and `babavoss/*` |

## Invariants

- **A baba is whole:** it lives in a home with its own code and state, in `<home>/.baba/babas/<babaId>/`. A git worktree is its own home.
- **Only the host runs a baba.** A browser tab shows it: it asks for views and sends actions, and never runs the program or keeps its state.
- **A baba follows its blueprint safely:** if new code does not start or does not accept the state, the baba keeps its old code and state, and says so.
- **Agents address a baba by its `babaId` or its address** (`name`, `home/name`, `voss/home/name`), never by a bare skill name. A skill can have many babas in one home.
- **Every change is saved before it is acknowledged,** and `gen` only grows, through `reset` and `undo` too. An action with an old `gen` gets `409` and the diff, and never runs.
- **State holds the work, not the outside world.** Fetch files, merge requests, and balances again.
- **Blueprint state** is what the project keeps, in `<home>/.baba/blueprints/<skill>.json`. It is tracked by git, written only by the host, versioned by content (`E_STALE`), and never written over while it is broken.
- **Host calls are observed, not guarded:** authors label them, the host never guesses, and the person sets `auto`, `ask`, or `off`. An unlabelled call still runs. By default only an agent's `send` asks. A held call is dropped, never run, when the host restarts or the baba closes.
- **A baba reaches nothing but the host:** it has its own origin, connects only to itself, and has no Node, Bun, or OS access.
- **The program runs without its screen:** `dist/blueprint.js` never imports `ui/`, and `ui/` reaches the program only through `useBaba`.
- **The host never compiles a skill.** It serves, hashes, and watches `dist/`.
- **Studio is one HUD of two sheets and four menus:** the voss and a home each have a sheet that lists what is inside. The voss, a home, a skill, and a baba each have one face, the same wherever they show, and one menu with their address and everything that can be done to them. Studio exists to open the screens of running babas, and reports friction, never a score. The first path segment alone decides the home, and `/` is the voss's own sheet.
- **Settings merge in three layers:** the person's (`~/.babavoss/config/`), the home's (`.baba/settings.json`, tracked), and local (`.baba/settings.local.json`, ignored).
- **The data folder (`~/.babavoss`, `--data`, `BABAVOSS_DATA`) holds what belongs to no home:** the person's settings, the list of homes, audit logs, journals, and the daemon's files.
- **Old names keep working:** older CLI flags, environment variables, saved files, built bundles, and SDK exports still read. When you rename an SDK export, add the old name to that entry's `legacy.ts`.

## Code

- **Go** >= 1.25, `CGO_ENABLED=0`. **Bun** >= 1.4 runs all TypeScript.
- **TypeScript:** erasable syntax only, `.ts` extensions on relative imports, `import type` for types, no `any`, no semicolons, double quotes. SDK sources must also compile under a consumer's own `tsconfig`, so never rely on `sdk/env.d.ts` in them.
- Every `.ts` and `.go` file opens with one comment line that states its role.
- Skills follow [skills/babavoss/SKILL.md](./skills/babavoss/SKILL.md).

## Checks

Before every commit:

```bash
bun run build:studio && bun run build:skills && bun run build:go
bun run test:go && bun run check && bun test
```

- **Never touch `~/.babavoss` or port `7777`:** a live Studio runs there. Start any process with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`.
- Never wait a fixed time in a test. Poll for the state with a timeout.

## Commits

- `type(scope): summary`, imperative and lowercase. Scopes: `contracts`, `core`, `daemon`, `cli`, `client`, `skills`, `docs`.
- No co-author or tool-credit trailers.
