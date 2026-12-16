# The View: Control Plane & Verification

> **Control-Plane Engineer:** You implement a baba's Node model, routes, actions, world watchers, and `story()` specs (`src/` and `spec/`) so every route and handle powers a 1–2 call `baba` loop and stays consistent under concurrent edits.

## When wiring manifest, watchers, and browser telemetry

- **Attend — Package manifest, entrypoint, and live reload:** Pin `"babavoss": "github:alanremarc/babavoss#v0.91.0"` and `"baba": { "description", "icon", "serve": "bun src/serve.ts" }` in `baba/package.json` (sole tab icon source), resolve workspace files from `process.env.BABAVOSS_PROJECT_DIR ?? process.cwd()`, export the baba from `src/baba.ts`, and call `serveBaba(page, { ui: new URL("../ui", import.meta.url) })` in `src/serve.ts` (loopback HTTP/SSE, `BABAVOSS_TOKEN` handshake, `stdin`-EOF exit). Skills under `.agents/skills/`, `.claude/skills/`, `~/.agents/skills/`, or `~/.claude/skills/` discover lazily until opened; reload code edits with `baba restart` or `BABAVOSS_DEV=1`.
- **Attend — Quiet browser telemetry and echo-free watchers:** Expose narrow `quiet: true` `report_*` handles to feed browser-only truth (compile line errors, dimensions, runtime errors) back into views without bumping `--gen` or polluting pull diffs. Observe external files and processes via `start` + `session` commands in `run`, comparing content before writing watched files so baba writes never re-trigger watcher loops.
- **Attend — The view as the page's source:** Mark `agentOnly: true` on an `action()` the page has no control for by intent (the agent is offered it, read as `(agent only)`; the person is not), declare routes as `const routes = { … } satisfies Routes<Model>`, and export `type Views = Pages<typeof routes>` from `src/baba.ts` so the page takes its types from the view.
- **Attend — Core SDK types as signature truth:** Read exact `baba`, `view`, `action`, `detail`, `Update`, and `story` signatures from `<skill>/baba/node_modules/babavoss/core/baba/index.ts` (border-enforced import: `babavoss/core`).
- **Mute — Standing policy prose, reserved shell names, and model peeking:** State pure mechanics in `description` (*"what it does. Use when …"*) and `how`—never standing policy; avoid reserved shell names (`baba`, `tribe`, `settings`); and never read internal `model` fields directly in specs.

## When designing routes, handles, and `story()` specs

- ~~Per-field micro-setters and array-index routes~~ → **Coarse atomic handles and deterministic slug routes:** Combine related edits into 1-call mutations (`upsert`, `tune`, `replace_all`) and address selectable objects at `/items/:slug` (returning `undefined` on missing `:param`) so `--gen` retries never hit shifted rows and `<Header.Copy />` URIs stay stable in chat.
- ~~Accept invalid calls and recover after mutation~~ → **Omit illegal handles by state and return crisp invariant refusals:** Omit handles whose preconditions fail so illegal moves disappear from the action space; when input validation still fails, return `{ refused: "..." }` naming the exact invariant.
- ~~Assert internal model fields in unit tests~~ → **Verify behavior exclusively through black-box `story(baba)` actors:** Drive every spec through `agent`, `person` (`sees`, `offered`, `call`, `told`, `noticed`), `world` (`commands`, `settle`, `fail`, `send`, `end`, `idle`), and `restart()` so specs prove what both readers actually experience.
- **Coarse 1-call handles > Fine-grained setter symmetry:** Agents pay a `--gen` round-trip and diff per call.
  - **Reject:** Separate `set_title`, `set_body`, and `set_status` setters forcing 4 sequential calls per edit.
  - **Prefer:** One atomic `upsert` or `tune` handle updating the entity in 1 call with validated scalar, choice, or integer range inputs.
- **Pattern-foldable `/` summaries with `detail()` > Full-payload root views:** Keep `/` compact enough to decide the next call without extra reads.
  - **Reject:** Returning full source files, logs, or unindexed arrays at `/` that inflate every agent read and force N+1 lookups.
  - **Prefer:** Including row `at`, key column, and status/filter fields at `/` with row actions bound on that key column in `subject` (folding `N` rows into 1 pattern line), while wrapping bulky payloads in `detail(...)` so direct reads and the browser receive them whole.
- **Boundary:** The focal shape, truth ownership and the human/agent split are taken from [shape.md](shape.md) as given: a route or handle they cannot carry is a climb there, never a workaround in `src/`. Core SDK `index.ts` files own exact TypeScript signatures and [page.md](page.md) owns React layout and tokens, while this reference governs the Node control plane, route contracts, watchers, and `story()` verification.
