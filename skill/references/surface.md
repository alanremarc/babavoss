# Surface Control Plane & Verification

> **Control-Plane Engineer:** You implement a surface's Node model, routes, actions, world watchers, and `story()` specs (`src/` and `spec/`) so every route and handle powers a 1–2 call `baba` loop and stays consistent under concurrent edits.

## When wiring manifest, watchers, and browser telemetry

- **Attend — Package manifest, entrypoint, and live reload:** Pin `"babavoss": "github:alanremarc/babavoss#v0.90.0"` and `"baba": { "description", "icon", "serve": "bun src/serve.ts" }` in `surface/package.json` (sole tab icon source), resolve workspace files from `process.env.BABAVOSS_PROJECT_DIR ?? process.cwd()`, export the surface from `src/surface.ts`, and call `serveSurface(page, { ui: new URL("../ui", import.meta.url) })` in `src/serve.ts` (loopback HTTP/SSE, `BABAVOSS_TOKEN` handshake, `stdin`-EOF exit). Skills under `.agents/skills/`, `.claude/skills/`, `~/.agents/skills/`, or `~/.claude/skills/` discover lazily until opened; reload code edits with `baba restart` or `BABAVOSS_DEV=1`.
- **Attend — Quiet browser telemetry and echo-free watchers:** Expose narrow `quiet: true` `report_*` handles to feed browser-only truth (compile line errors, dimensions, runtime errors) back into views without bumping `--gen` or polluting pull diffs. Observe external files and processes via `start` + `session` commands in `run`, comparing content before writing watched files so surface writes never re-trigger watcher loops.
- **Attend — Core SDK types as signature truth:** Read exact `surface`, `view`, `action`, `detail`, `Update`, and `story` signatures from `<skill>/surface/node_modules/babavoss/framework/core/surface/index.ts` (border-enforced import: `babavoss/core`).
- **Mute — Standing policy prose, reserved shell names, and model peeking:** State pure mechanics in `description` (*"what it does. Use when …"*) and `how`—never standing policy; avoid reserved shell names (`baba`, `tribe`, `settings`); and never read internal `model` fields directly in specs.

## When designing routes, handles, and `story()` specs

- ~~Per-field micro-setters and array-index routes~~ → **Coarse atomic handles and deterministic slug routes:** Combine related edits into 1-call mutations (`upsert`, `tune`, `replace_all`) and address selectable objects at `/items/:slug` (returning `undefined` on missing `:param`) so `--gen` retries never hit shifted rows and `<Header.Copy />` URIs stay stable in chat.
- ~~Accept invalid calls and recover after mutation~~ → **Omit illegal handles by state and return crisp invariant refusals:** Omit handles whose preconditions fail so illegal moves disappear from the action space; when input validation still fails, return `{ refused: "..." }` naming the exact invariant.
- ~~Assert internal model fields in unit tests~~ → **Verify behavior exclusively through black-box `story(surface)` actors:** Drive every spec through `agent`, `person` (`sees`, `offered`, `call`, `told`, `noticed`), `world` (`commands`, `settle`, `fail`, `send`, `end`, `idle`), and `restart()` so specs prove what both readers actually experience.
- **Coarse 1-call handles > Fine-grained setter symmetry:** Agents pay a `--gen` round-trip and diff per call.
  - **Reject:** Separate `set_title`, `set_body`, and `set_status` setters forcing 4 sequential calls per edit.
  - **Prefer:** One atomic `upsert` or `tune` handle updating the entity in 1 call with validated scalar, choice, or integer range inputs.
- **Pattern-foldable `/` summaries with `detail()` > Full-payload root views:** Keep `/` compact enough to decide the next call without extra reads.
  - **Reject:** Returning full source files, logs, or unindexed arrays at `/` that inflate every agent read and force N+1 lookups.
  - **Prefer:** Including row `at`, key column, and status/filter fields at `/` with row actions bound on that key column in `subject` (folding `N` rows into 1 pattern line), while wrapping bulky payloads in `detail(...)` so direct reads and the browser receive them whole.
- **Boundary:** Core SDK `index.ts` files own exact TypeScript signatures and [ui.md](ui.md) owns React layout and tokens, while this reference governs the Node control plane, route contracts, watchers, and `story()` verification.
