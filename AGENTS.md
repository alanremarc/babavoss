# Baba Studio (Baba VOSS)

Minimalist **Page-First Browser-Runtime Skill OS**: a single resident Host Daemon (`127.0.0.1:7777`) serving the multi-route **Baba Studio** viewer (`/`), live-reloading skill bundles on source edits, enforcing human-only permissions and audit logging, and routing agent CLI transport (`baba`) to concrete browser or headless **Pages** (`pageId`).

Read [docs/DESIGN.md](./docs/DESIGN.md) before making architectural or protocol changes. Design leads code: keep terminology identical and update `docs/DESIGN.md` if an invariant changes.

## Hexagonal Layers & Build Order

Build strictly bottom-up; never invert a layer boundary.

| Layer | Path | Role | Allowed Imports |
| --- | --- | --- | --- |
| **0 — Contracts** | `src/contracts/` | Pure TypeScript types, protocol envelopes, page lifecycle types, error codes, port interfaces (`HeadlessRuntime`, `HostCapabilities`, `SaveStore`, `AuditLog`, `PermissionStore`) | **Nothing** (stdlib/types only) |
| **1 — Core** | `src/core/` | Pure domain logic, **zero I/O**: `PageRegistry` keyed by `pageId` (headless ↔ browser promotion), `<skill>.<pageId>.localhost` host parser, capability policy + `bundleSha256` verifier, per-page net-diff engine, `--gen` concurrency guard, audit self-diagnostics analyzer, `story()` harness | `src/contracts/` only |
| **2 — Daemon** | `src/daemon/` | Baba Studio Host (`127.0.0.1:7777`), multi-route studio SPA (`studio.ts`), `SkillWatcher` live code reload (`dump → rebuild → reload → load`), `saves/<pageId>.save.json` / `permissions.json` / `audit/<pageId>.jsonl` adapters, `host.*` capability executors, `HeadlessRuntime` adapters (Lightpanda CDP + isolated Worker fallback) | `src/contracts/`, `src/core/` |
| **3 — CLI & Client** | `src/cli/`, `src/client/` | `src/cli/surf.ts` (`baba` / `surf`) thin CLI adapter (`pages`, `skills`, `open`, `close`, `reload`, `<pageId> view/act --gen`, `-e` batch, `pack`, `permit`, `revoke`, `diagnose`); `src/client/` optional browser helper SDK (`window.__surface`, `host.*` WS RPC, follower bridge) | `src/contracts/`, `src/core/` (never `src/daemon/` internals) |
| **4 — Skills & Specs** | `skills/`, `spec/` | Visual interactive skills and headless skill scripts (`SKILL.md`, `surface.json`, `surface.ts`, optional `ui/`, `dist/`); unit, black-box `story()`, watcher, and E2E daemon specs | Skills: zero runtime host imports; depend only on the `window.__surface` contract (optional `src/client/` helper) and may vendor arbitrary web libraries |

## Core Invariants (Never Violate)

- **Consolidated terminology — "page"**: every interactive skill app and every live/checkpointed session of it is a **page** (`pageId`). `baba` is the CLI and project workbench; `babavoss` is the host/studio.
- **A session is just a Page (`pageId`)**: no magic agent session IDs. Agents attach to an existing browser tab's `pageId`, open a new page, or open headless — and opening a headless `pageId` in a browser promotes it seamlessly with state intact.
- **Auto-checkpoint per `pageId`**: every non-quiet `gen++` writes through to `~/.surface/saves/<pageId>.save.json`. Closed pages remain resumable by `pageId`.
- **Host-owned live reload**: editing skill source triggers debounced rebuild + `dump → reload → load` on live pages.
- **3-layer scoped configuration (User → Project git-tracked → Local override)**:
  - **User (`~/.surface/`)**: global defaults, user-level `~/` skill page permissions, and user/global audit.
  - **Project (`<project>/.baba/{permissions,settings,audit}.json`)**: git-tracked so team grants (SHA-256 pinned, packed-only — never unpinned `dev` grants) and project preferences travel naturally to clones and worktrees.
  - **Local (`<project>/.baba/{permissions,settings,audit}.local.json`)**: git-ignored per-worktree overrides, `dev`-mode grants, and local revocations (`revoked: true` tombstones).
- **Human-only permission gate at Baba Studio level**: pages run cross-origin on `<skill>.<pageId>.localhost:<port>` with `frame-ancestors http://localhost:<port>` and zero ambient Node/Bun authority; all `host.*` calls pass through default-deny SHA-256-pinned grants approved only by a person via Baba Studio.
- **Two-phase boot**: `surface.ts` boots unconditionally and sets `window.__surface = { view, act, dump, load }`; `ui/` mounts only when `!window.__SURFACE_HEADLESS`.
- **No repo pollution from runtime state**: runtime saves, daemon state, and audit logs live under `~/.surface/` (or `SURFACE_HOME`); only intentional git-tracked `.baba/*.json` config lives in repositories.

## Code Conventions

- **Runtime**: Bun >= 1.4 executing TypeScript source directly.
- **TypeScript**:
  - Erasable syntax only (`erasableSyntaxOnly: true` — no `enum`, no `namespace`, no parameter properties).
  - Explicit `.ts` extensions on relative imports; `import type` for type-only imports (`verbatimModuleSyntax: true`).
  - Strict mode (`strict: true`, `noUncheckedIndexedAccess: true`); **no `any`**.
- **Style**:
  - No semicolons; double quotes; trailing commas on multiline lists.
  - Every `.ts` file opens with a concise 1-line comment stating its role.

## Testing & Verification

Run before every commit:

```bash
bun run check && bun test
```

- **Process / E2E specs**: MUST isolate runtime state in a throwaway home and ephemeral port — never touch `~/.surface` or port `7777`:
  ```bash
  SURFACE_HOME=$(mktemp -d) SURFACE_PORT=0
  ```
- Never use fixed `sleep` waits in tests; poll on state conditions with timeouts.

## Commits & Promptware

- Conventional Commits: `type(scope): summary` (imperative, lowercase, no trailing period; scopes: `contracts`, `core`, `daemon`, `cli`, `client`, `skills`, `docs`).
- No co-author or tool-credit trailers in commits.
- When authoring or operating skills, follow [.agents/skills/babavoss/SKILL.md](./.agents/skills/babavoss/SKILL.md).
