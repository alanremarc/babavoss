# Surface OS

Minimalist **Browser-Runtime Skill OS**: a single resident microkernel Host Daemon (`127.0.0.1:7777`) paired with sandboxed user-space Skill VMs (Real Browser Tab when open, Lightpanda Zig+V8 headless by default with a pluggable Worker/JS fallback when closed).

Read [docs/DESIGN.md](./docs/DESIGN.md) before making architectural or protocol changes. Design leads code: keep terminology identical and update `docs/DESIGN.md` if an invariant changes.

## Hexagonal Layers & Build Order

Build strictly bottom-up; never invert a layer boundary.

| Layer | Path | Role | Allowed Imports |
| --- | --- | --- | --- |
| **0 — Contracts** | `src/contracts/` | Pure TypeScript types, protocol envelopes, error codes, port interfaces (`HeadlessRuntime`, `HostCapabilities`, `SaveStore`, `AuditLog`, `PermissionStore`) | **Nothing** (stdlib/types only) |
| **1 — Core** | `src/core/` | Pure domain logic, **zero I/O**: Single Active Leader Lease state machine, capability policy + `bundleSha256` verifier, per-route net-diff engine, `--gen` concurrency guard, audit self-diagnostics analyzer, `story()` harness core | `src/contracts/` only |
| **2 — Daemon** | `src/daemon/` | Host Daemon (`127.0.0.1:7777`), `*.localhost` router, launcher UI, `dist/` server & dev `Bun.build`, `save.json` / `permissions.json` / `audit/*.jsonl` adapters, `host.*` capability executors, `HeadlessRuntime` adapters (Lightpanda CDP + isolated Worker fallback) | `src/contracts/`, `src/core/` |
| **3 — CLI & Client** | `src/cli/`, `src/client/` | `src/cli/surf.ts` thin CLI adapter (`--gen`, `-e` batching, `--session`, daemon wake); `src/client/` optional browser-side helper SDK (`window.__surface` boot helper, `host.*` WebSocket RPC client, follower bridge) | `src/contracts/` (and `src/core/` pure helpers where needed; never `src/daemon/` internals) |
| **4 — Skills & Specs** | `skills/`, `spec/` | Visual interactive skills and headless skill scripts (`SKILL.md`, `surface.json`, `surface.ts`, optional `ui/`, `dist/`); unit, black-box `story()`, and E2E daemon specs | Skills: zero runtime host imports; depend only on the `window.__surface` contract (optional `src/client/` helper) and may vendor arbitrary web libraries |

## Core Invariants (Never Violate)

- **Browser sandbox = zero ambient authority**: skills never import Bun/Node APIs; all host I/O goes through default-deny `host.*` RPC pinned by `dist/` SHA-256 in `~/.surface/permissions.json`.
- **Two-phase boot**: `surface.ts` boots unconditionally and sets `window.__surface = { view, act, dump, load }`; `ui/` mounts only when `!window.__SURFACE_HEADLESS`.
- **Single Active Leader Lease**: one leader per `(session, skill)`; real browser tabs drain/stop headless and take the lease; write-through `save.json` happens on every non-quiet `gen++`.
- **No repo pollution**: all runtime state lives under `~/.surface/` (or `SURFACE_HOME`).
- **Every file earns its keep**: no dead wrappers, no speculative abstractions, no unrequested refactors.

## Code Conventions

- **Runtime**: Bun >= 1.4 executing TypeScript source directly.
- **TypeScript**:
  - Erasable syntax only (`erasableSyntaxOnly: true` — no `enum`, no `namespace`, no parameter properties).
  - Explicit `.ts` extensions on relative imports; `import type` for type-only imports (`verbatimModuleSyntax: true`).
  - Strict mode (`strict: true`, `noUncheckedIndexedAccess: true`); **no `any`**.
- **Style**:
  - No semicolons; double quotes; trailing commas on multiline lists.
  - Every `.ts` file opens with a concise 1-line comment stating its role.
  - Keep functions small and boundaries legible from the directory tree.

## Testing & Verification

Run before every commit:

```bash
bun run check && bun test
```

- **Unit & core specs (`spec/`)**: fast, deterministic, zero network or filesystem side effects for Layer 1 (`src/core/`).
- **Black-box skill specs (`story()`)**: boot `surface.ts` in V8/headless against mock `host.*` handlers; assert only on `view()`, offered `handles`, `act()` (`200` / `422` / `409`), and `dump()`/`load()` round-trips — never reach into a skill's internal state.
- **Process / E2E specs**: MUST isolate runtime state in a throwaway home and ephemeral port — never touch `~/.surface` or port `7777`:
  ```bash
  SURFACE_HOME=$(mktemp -d) SURFACE_PORT=0
  ```
- Never use fixed `sleep` waits in tests; poll on state conditions with timeouts.

## Commits & Promptware

- Conventional Commits: `type(scope): summary` (imperative, lowercase, no trailing period; scopes: `contracts`, `core`, `daemon`, `cli`, `client`, `skills`, `docs`).
- No co-author or tool-credit trailers in commits.
- When authoring or operating skills, follow [.agents/skills/surface/SKILL.md](./.agents/skills/surface/SKILL.md).
