# Baba Voss

**Voss** is the personal browser in `host/cmd/voss`. A baba is a human-facing web application. A URL captures its framing. The SDK comes from Voss. The separate `host/cmd/babavoss` build preserves compatibility with earlier session installations.

## Player and authoring

- See [ROADMAP.md](ROADMAP.md) for scope. Keep application code under `babas/<name>/` and every durable edit in the system that owns the resource. SDK operations and the player use the player ports. No dependency on the legacy engine.
- Use `skills/voss` for operating the player, `skills/babavoss` for making or changing a baba (open it before any layout), `skills/babavoss-sessions` for legacy sessions and `skills/skill-writer` for promptware. A baba is a `main.tsx` that Voss compiles when it opens. Scaffold with `bun run new:baba examples/<package>/babas/<name>` and compose it from `voss`, the shared framework in `hud/baba.ts`. When a part of the framework changes, update its example in `skills/babavoss/babas/design-system` and every baba that uses it.
- Never put personal notes or credentials in a URL, a saved description, Git or a test fixture. The HUD copies only the framing URL.
- `bun run build:player` builds the project tools, `skills/babavoss/references/voss.d.ts` and the player with its framework. A changed baba only needs a reload, a new packaged baba a restart. Use `skills/voss-face` to express a perspective beside the conversation. Throwaway babas in `.local/babas/<name>/` are Git-ignored and discovered on open. `bun run test:player` checks the resulting binary in a local Chrome installation. The regular build also builds the legacy compatibility target for its tests.

## Feedback

- If this repository misled you or cost you time the next agent will lose too (a wrong instruction, a missing command, an error that hides its cause), leave one note: `bun run note "<what happened, and the change that would prevent it>"`. Leave none for ordinary work, and no personal data or credentials.
- To review notes and recurring failures, use `examples/diagnostics`.

## Design Docs

- Read [docs/DESIGN.md](./docs/DESIGN.md) and the relevant [docs/design/](./docs/design/) slice before changing architecture, protocol, storage schema, or user/agent-facing wording.
- Design leads code: if a rule changes, update `docs/` first. Use only the terms in [docs/DESIGN.md](./docs/DESIGN.md) §3.
- Keep `docs/` strictly descriptive (system topology, state machines, and contracts only). Place behavioral rules for humans or agents here or in `skills/`, never in design docs.

## Hexagonal Rings

Build inside-out. Never import from an outer ring or across peer adapters.

| Ring | Path | May import |
| --- | --- | --- |
| **0 Domain** (pure entities & rules, no I/O) | `host/internal/domain/`, `hud/contracts/` | nothing |
| **1 Ports** (inbound & outbound interfaces) | `host/internal/ports/` (`babavoss.d.ts`) | 0 |
| **2 Application** (player, session engine, view-ring, CAS) | `host/internal/app/`, `hud/core/` | 0, 1 |
| **3 Adapters** (HTTP/SSE, CLI, SQLite, QuickJS, OS, screens) | `host/internal/adapters/{inbound,outbound}/<name>/`, `hud/{adapters,ui,views}/` | Go: 0, 1, and `app` only through a port. `hud/`: the direction below |
| **4 Composition** (wiring only) | `host/cmd/{voss,babavoss}/`, the files directly in `hud/`, `hud/babas/` | 0, 1, 2, 3, and Go also the embedded files |
| **Embedded files** (Go packages `hud` and `skills`) | `hud/embed.go`, `skills/embed.go` | nothing of the repository |
| **5 Skills, examples & tests** | `skills/`, `.agents/skills/`, `examples/`, `scripts/`, `tests/` | babas use the browser SDK, legacy skills use the old bridge |

- In `hud/`, each folder may import only those before it: `contracts` → `core` → `adapters` & `ui` (never each other) → `views` → files directly in `hud/` → `babas`.
- `host/rings_test.go` and `tests/hud/rings.spec.ts` enforce this. A Go test file follows the ring of its package. If a test needs another ring, list the import with its reason in `known`.
- Never track compiled bundles (`httpapi/dist/*`, `<skill>/dist/*`) or runtime state in git.

## Legacy session compatibility

- **Zero-SDK authoring:** `skills/babavoss-sessions/` packs zero runtime code, `skill-writer` works from its files alone when its program is not built, and authored skills depend on no `babavoss` npm package (`babavoss types` emits `babavoss.d.ts`). Track skill source + `SKILL.md` in git, never built bundles (unless publishing `<skill>/dist/`): build tools install into `$BABAVOSS_DIST/<skill>/` (`~/.babavoss/dist/<skill>/`), and `babavoss` never compiles.
- **Structured root, freeform rest (all skills):** A skill's `SKILL.md` keeps Salience GFM (`skills/skill-writer/references/grammar.md`), and a structured line leads to every other file. Skills only this repository uses live in `.agents/skills/` with `metadata.internal: true`.
- **Headless, pure-load program:** `program.js` never imports `ui/`, declares supported state shapes in `schemas`, and registers `window.__babavossProgram` at top level with no I/O or randomness before `boot`.
- **Dumb screen:** `ui/` reaches the program only through `window.__babavossScreen` and makes no host calls.
- **View parity & refusals:** Project both `text(view)` and `screen` from the same `SessionView`, offer only actions that can currently succeed, and list all validation gaps in `422` refusal reasons.
- **Logical binding & monotonic `gen`:** Sessions bind to logical `skill` + `schema` (never hardcoded `program.js` paths), and `gen` only grows across `act`, `reset`, and `undo`.
- **Clean renames:** When renaming anything, rename it everywhere—keep no alias and no reader of the old form.

## Code & Tests

- **Go** >= 1.27.5, `CGO_ENABLED=0` (including pure-Go SQLite via `ncruces/go-sqlite3`). **Bun** >= 1.4 runs repo TypeScript builds, checks, and tests.
- **TypeScript:** erasable syntax only, `.ts` extensions on relative imports, `import type` for types, no `any`. Run `bun run format` before the checks.
- Every `.ts` and `.go` file opens with one comment line stating its role.
- Unit-test skill programs directly as pure state machines in TypeScript; test daemon/CLI/SQLite/VM behavior against Go.

## Checks

Before every commit:

```bash
bun run build && bun run test:go && bun run check && bun test
```

- **Never touch `~/.babavoss` or port `7777`:** a live daemon runs there. Start processes with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`.
- Never wait a fixed duration in a test; poll for the target state with a timeout.

## Commits

- `type(scope): summary`, imperative and lowercase. Scopes: `domain`, `ports`, `app`, `httpapi`, `cli`, `sqlite`, `quickjs`, `hud`, `skills`, `examples`, `site`, `docs`.
- No co-author or tool-credit trailers.
