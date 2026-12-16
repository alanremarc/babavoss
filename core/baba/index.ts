// Core Baba SDK (`babavoss/core`): define stateful babas, OOUX routes and actions, test them via `story()`, and serve them with `serveBaba()`.
//
// Entrypoints & contracts:
// - `baba({ description, init, restore?, start?, session?, update, view, run, failed })`:
//   JSON model persisted per tab, pure synchronous `update(model, call | event)` returning `{ model, notices?, commands?, quiet? }` or `{ refused }`,
//   views declaring current facts + offered handles, and async side effects via `run(command, send, signal)` + `failed(command, error)`.
//   `description` is shown at `/`: one phrase of what the baba does + `"Use when …"`.
// - `view(actions, routes)`: maps URL patterns (`/`, `/items/:slug`, and a last `*path` for all that is left, as in `/open/*path`) to projections (`undefined` when missing).
//   Include `at` on list rows and bind row actions with that key column in `subject` so `/` folds rows into one pattern line.
// - `action({ name, description, subject, inputs, quiet?, agentOnly?, update })`: `subject` is fixed at `.bind(...)`; `inputs` are caller-supplied
//   (`"string" | "number" | "boolean"` or `{ type, kind?, choices?, range?, optional?: true }`). `quiet: true` suppresses diffs, logs, and `--gen` bumps.
//   `agentOnly: true` marks a handle the page has no control for: the agent is offered it, marked; the person is not.
// - `detail(value)`: shown whole on direct reads and in the browser; elided to a 1-line count at `/`.
// - `story(baba, { model?, effects? })`: black-box test harness exposing `agent` & `person` (`sees`, `offered`, `call`, `told`, `noticed`),
//   `world` (`commands`, `settle`, `fail`, `send`, `end`, `idle`), and `restart()`. Never inspect `model` directly.
// - `serveBaba(page, { ui })`: standalone `src/serve.ts` entry binding `127.0.0.1:<BABAVOSS_SURFACE_PORT || 0>`, echoing `BABAVOSS_TOKEN`
//   on stdout + `/_/health`, serving HTTP/SSE/UI, and exiting on `stdin` EOF. Read repo paths from `process.env.BABAVOSS_PROJECT_DIR ?? process.cwd()`;
//   keep what outlives a session (records, a journal) as files under `process.env.BABAVOSS_PROJECT_STATE_DIR`, shared by the project's worktrees.
//   Baba manifest in `baba/package.json`: `"baba": { "description", "icon", "serve": "bun src/serve.ts" }` (icon: kebab-case Lucide, SVG, or emoji).
export { baba, type AnyBaba, type Baba, type Call, type Notice, type Update } from "./baba.ts"
export { admit, detail, handle, handles, isDetail, isOptional, meant, revealed, text, typeOf, type Args, type Detail, type Facts, type Handle, type Pages, type Input, type Json, type Schema, type Type, type View } from "./view.ts"
export { match, route, within, type Params, type Routes } from "./routes.ts"
export { action, object, view, type Declared, type Inputs } from "./authoring.ts"
export { run, STOP_MS, BABA_ACTOR, type Answer, type Cause, type Noticed, type Ports, type Running, type Saved } from "./run.ts"
export { story } from "./story.ts"
export {
  EVENTS_PATH,
  HANDSHAKE_VERSION,
  HEALTH_PATH,
  RAW_HEADER,
  serveBaba,
  type ServedBaba,
  type ServeOptions,
  type BabaHandshake,
} from "./serve.ts"
