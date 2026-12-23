# babavoss

**babavoss** is one skill: it teaches an agent to write skills that carry firmware. A **baba** is one session with such a tool, and the **voss** is the host that keeps it and runs it.

Read [docs/DESIGN.md](./docs/DESIGN.md) before you change architecture, protocol, file layout, or wording that a person or an agent reads. Design leads code: if a rule changes, change DESIGN.md first. Use the words of its §3 and no others.

## Layers

Build bottom-up. Never import from a higher layer.

| Layer | Path | May import |
| --- | --- | --- |
| **0 Contracts** (types, ports) | `backend/internal/contracts/`, `sdk/contracts/` | nothing |
| **1 Core** (no I/O) | `backend/internal/core/`, `backend/internal/salience/`, `sdk/core/` | 0 |
| **2 Adapters** (the machine) | `backend/internal/adapters/*/` | 0, 1 |
| **3 Programs** | `backend/internal/voss/`, `backend/internal/cli/`, `sdk/client/`, `sdk/ui/`, `frontend/` | 0, 1, and adapters only in `voss/wire.go` and `backend/cmd/baba/` |
| **4 Skills and tests** | `skills/`, `scripts/`, `tests/` | skills see only `window.__baba*` and `babavoss/*` |

- `cli/` never imports `voss/`.
- In `frontend/`, each folder imports only what stands before it: `core`, `voss`, `tab`, `parts`, then `hud` and `pages`.

## Easy to break

- **The program runs without its screen:** `dist/blueprint.js` never imports `ui/`. `ui/` reaches the program only through `useBaba` or `window.__babaScreen`, and makes no host calls.
- **The voss never compiles a skill.** It serves, hashes, and watches `dist/`.
- **Blueprint state** is written only by the voss and versioned by content: a write that names an old version fails with `E_STALE`. Never write over the file while it is broken.
- **`gen` only grows,** through `reset` and `undo` too.
- **When you rename something, rename it everywhere.** Keep no alias and no reader of the old form.

## Code

- **Go** >= 1.25, `CGO_ENABLED=0`. **Bun** >= 1.4 runs all TypeScript.
- **TypeScript:** erasable syntax only, `.ts` extensions on relative imports, `import type` for types, no `any`, no semicolons, double quotes. SDK sources must also compile under a consumer's own `tsconfig`, so never rely on `sdk/env.d.ts` in them.
- Every `.ts` and `.go` file opens with one comment line that states its role.

## Checks

Before every commit:

```bash
bun run build:studio && bun run build:skills && bun run build:go
bun run test:go && bun run check && bun test
```

- **Never touch `~/.babavoss` or port `7777`:** a live voss runs there. Start any process with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`.
- Never wait a fixed time in a test. Poll for the state with a timeout.

## Commits

- `type(scope): summary`, imperative and lowercase. Scopes: `contracts`, `core`, `voss`, `cli`, `client`, `skills`, `docs`.
- No co-author or tool-credit trailers.
