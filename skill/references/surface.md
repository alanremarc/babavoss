# Surface Design & Mechanics (`src/surface.ts`)

Derive `src/surface.ts` **from your UI design** — never the other way around. Every route, view shape, and action should match the domain objects and states visible on the screen you designed in `layouts.md`.

```text
.agents/skills/NAME/          a project skill (or ~/.agents/skills/NAME/ for a global skill)
  SKILL.md                    the skill manual telling agents when & how to use the surface (`baba open NAME`)
  surface/                    standalone surface package pinned to its own `babavoss` SDK version
    package.json              dependencies + `"baba": { "description", "icon", "serve": "bun src/serve.ts" }` (icon: kebab-case Lucide name, inline SVG, or emoji)
    src/surface.ts            the surface (default export): JSON model, pure update, views, world commands
    src/serve.ts              entry point calling `serveSurface(surface, { ui })` (handshake + HTTP/SSE + parent-death guard)
    ui/index.tsx              the React page (default export)
    ui/styles.css             optional scoped stylesheet (do not import from index.tsx)
    spec/                     surface rules written as story() specs
```

## 1. Agent-efficient control plane (visible vs. surface-only handles)

Every action on a surface must **make sense on that UI** — operating on the same visible objects, invariants, and state transitions as if it were a control on that screen. Split cleanly between **Human + Agent** actions (wired to minimal UI controls) and **Agent-only (surface-only)** actions (intentionally omitted from human UI so screens stay uncluttered).

Design the surface API so an operating agent can work in **1–2 calls with zero wasted tokens**:

- **Coarse-grained, atomic mutations:** Prefer intent-sized payloads (`upsert(slug, title, source, params?)`, `tune(speed, scale, intensity)` all at once, `seed` / `replace_all`) over micro-step setters that force 6 `--gen` round-trips.
- **Stable slugs over array indices:** Address items by deterministic slugs/IDs (`/shaders/aurora`) so retries after a `--gen` refusal never mutate the wrong row and copied `<Header.Copy />` URIs stay meaningful in chat.
- **Pattern-foldable list views:** Include each row's `at`, key column, and key filter/status fields right on `/`, and bind row actions on the row's route using that exact column in `subject`. `/` automatically folds all rows into one compact pattern line — eliminating N+1 reads and enabling 3-line `-e` batch scripts.
- **Strict `detail()` token budgeting:** Keep decision-making facts visible at `/` (slugs, titles, statuses, active errors, counts, current params) and wrap bulky payloads (source code, HTML, full logs, long prose) in `detail(...)` so `/` stays short while direct reads and the browser receive them whole.
- **Quiet browser-to-agent telemetry (`quiet: true`):** Expose narrow `quiet: true` actions (`report_compile`, `viewport`, etc.) for facts only the browser can observe (compile line errors, viewport size, runtime errors) and render the result as a first-class fact on the view — feeding ground truth back to the agent without bumping `--gen` or polluting pull diffs.
- **Steer via offered handles + self-correcting refusals:** Omit actions that cannot legally run right now; omitting a handle removes invalid moves from the agent's action space. When a call fails validation, return a crisp refusal naming the exact invariant (`"source must define mainImage"`, `"speed must be 0..300"`).
- **No chat/handoff ceremony:** Never create *"submit for review"* or *"send to agent"* actions — discussion belongs in the harness chat, using copied resource URIs from `<Header.Copy />`.

## 2. Surface structure

A surface is a JSON model, a pure synchronous `update`, and views declaring what is true and what can be done. Side effects (files, processes, network) are commands returned from `update` or `start`, executed in `run`, and reported back as events.

```ts
import { surface } from "babavoss/core"

export default surface<Model, Event, Command>({
  description: "The books the person reads, by status. Use when a book is added, its status set or the list read.",
  init: () => ({ books: [], next: 1 }),          // initial JSON model, persisted per tab
  restore: (saved) => saved as Model,            // optional: validate or migrate saved model
  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : heard(m, message)),
  view: pages.view,
  start: () => [{ kind: "watch-books-file" }],   // optional: commands started with the surface
  session: (c) => c.kind === "watch-books-file", // optional: commands kept alive for the session
  run: async (command, send, signal) => {},      // runs commands; sends events, never mutates model
  failed: (command, error) => ({ kind: "none" }),// event when a command throws
})
```

- `description` is how the shell lists the surface at `/`: one phrase of what it does + `"Use when …"`.
- **Mechanics only:** `how`, action descriptions, and facts state **mechanics** (*"each book has one status"*), never standing policy (*"always add a book when mentioned"*).

## 3. OOUX views & routes (`view`)

```ts
import { detail, view } from "babavoss/core"

const pages = view([add, mark], {
  "/": (m) => ({
    title: "Books",
    how: "Each book has one status. A book added is to-read.",
    reading: m.books.filter((b) => b.status === "reading").map(row),
    finished: detail(m.books.filter((b) => b.status === "read").map(row)),
    add: add.bind({}),
  }),
  "/books/:id": (m, { id }) => {
    const b = find(m, Number(id))

    return b && { ...row(b), mark: mark.bind({ id: b.id }) }
  },
})
const row = (b: Book) => ({ at: `/books/${b.id}`, id: b.id, title: b.title, status: b.status })
```

- Give every UI-selectable object its own route and include `at` on list rows so `<Header.Copy />`, refresh, and `show` land directly on it.
- `:param` captures one segment as `string | undefined`; parse explicitly and return `undefined` when missing.
- Wrap lookup-only data (large source code, archives, verbose metadata) in `detail(value)`: the page and direct reads receive it normally, while `/` elides it to a 1-line count.

## 4. Actions

```ts
import { action, type Update } from "babavoss/core"

const mark = action({
  name: "mark",
  description: "",
  subject: { id: "number" },
  inputs: { status: { type: "string", choices: ["to-read", "reading", "read"] } },
  update: (m: Model, { id, status }): Update<Model, never> => ({
    model: { ...m, books: m.books.map((b) => (b.id === id ? { ...b, status } : b)) },
  }),
})
```

- `subject` is fixed at bind time (`mark.bind({ id: b.id })`); `inputs` are caller-supplied (`"string" | "number" | "boolean"`, optional `kind`, `choices`, integer `range`). All inputs are required and validated before `update`.
- `update` returns `{ model, notices?, commands? }` or `{ refused: "why" }`.
- Use `quiet: true` for UI-only bookkeeping actions so they stay out of logs, diffs, and generation bumps.
- **Row action patterns:** When 2+ rows share an action whose `subject` embeds a column in `at`, `/` folds them into one compact pattern line (`/books/books/ID mark id=ID status=…`). Include filter fields and `at` on rows so `-e` batch scripts avoid N+1 reads.

## 5. Hearing the world (external files & processes)

Observe external state via `session` commands started in `start`, kept alive by `session`, and executed in `run`:

```ts
import { readFileSync, watch } from "node:fs"
import { join } from "node:path"

// Prefer BABAVOSS_PROJECT_DIR (injected by the Host supervisor) so global skills operate on the active repo.
const PROJECT = process.env.BABAVOSS_PROJECT_DIR ?? process.cwd()
const FILE = join(PROJECT, "books.json")

run: async (command, send, signal) => {
  const read = () => send({ kind: "file-read", books: JSON.parse(readFileSync(FILE, "utf8")) })
  const watcher = watch(FILE, read)

  read()
  await new Promise((done) => signal.addEventListener("abort", done, { once: true }))
  watcher.close()
}
```

Compare before writing watched files to avoid self-echo loops; keep long-running commands resumable across restarts.

## 6. Specs are stories (`story()`)

```ts
import { expect, test } from "bun:test"
import { story } from "babavoss/core"
import books from "../src/surface.ts"

test("a book added is to-read, and the person sets its status on the page", async () => {
  const { agent, person, world } = story(books)

  expect(await agent.call("/", "add", { title: "Dune" })).toMatchObject({ outcome: "written" })
  expect(await person.call("/books/1", "mark", { id: 1, status: "reading" })).toMatchObject({ outcome: "written" })
  expect(agent.sees()).toMatchObject({ reading: [{ title: "Dune" }] })
  await world.send((c: { kind: string }) => c.kind === "watch-books-file", { kind: "file-read", books: [{ id: 1, title: "Dune", status: "read" }] })
  expect(agent.sees()).toMatchObject({ reading: [] })
})
```

- Actor helpers: `sees(path?)`, `offered(path?)`, `call(path, handle, args)`, `told()`, `noticed()`.
- World helpers: `world.commands()`, `world.settle(match, event)`, `world.send(match, event)`, `world.end(match)`. Never inspect `model` directly.

## 7. Page hooks, allowed imports & config

- **Hooks (`babavoss/ui`):** `useLive<T>(path)`, `useTab()` (`address`, `route`, `navigate`, `call`, `act`, `active`), `matchRoute(route, pattern)`, `useConventions()` (`motion`, `scale`, `side`, `mode`), `useShell()` (`open`, `go`, `notify`, `confirm`, `appearance`). `call(path, handle, args)` automatically toasts refusals in the shell (pass `{ quiet: true }` as the 4th arg to opt out). Keep active object/lens in `route` via `navigate(route)`; draw no initial loading spinner; never build turn/locking banners (the shell handles opt-in `--gen` locks and piggybacked diffs automatically).
- **Tie each control to the action it offers with `act`:** `act(path, handle, args)` from `useTab()` gives the control its click handler and a mark (`data-baba-act`) naming the route, the handle and the arguments, so the shell shows an agent's call rising from the control it matches. `args` is what `call` takes, the action's bound `subject` as well as its `inputs`: the row action of §4, bound at `/books/:id`, is `act(b.at, "mark", { id: b.id, status: "read" })`, and an action offered at `/` that names its item by an input is `act("/", "open", { path: f.path })`. Leave the subject out and the click is refused, though the types pass: Edit Mode draws a mark its route would refuse (a misspelt handle, a stale route, a subject left out, an argument of the wrong type) dashed on its control and lists it with the refusal, so read that list before a page ships. Spread it whole on a button or on the kit part that draws the control: `<Button tip="Refresh" {...act("/", "refresh")} />`, `<Sidebar.Item label={f.name} {...act("/", "open", { path: f.path })} />`, `<Sidebar.Group label={d.name} open={d.open} {...act("/", "toggleDir", { path: d.path })} />`, `<Content.Row title={b.title} {...act(b.at, "mark", { id: b.id, status: "read" })} />`, `<Content.Table act={(b) => act(b.at, "mark", { id: b.id, status: "read" })} … />`. Never write `data-baba-act` by hand. Where one element offers two actions (one click opens, two pin), spread the one a single click calls, then set `onClick` after the spread: `const open = act("/", "open", { path }), pin = act("/", "pin", { path })`, then `<Sidebar.Item {...open} onClick={(event) => (event.detail >= 2 ? pin : open).onClick()} />`; the mark names the first. Where the call's answer matters, `await act(…).onClick()`. Inputs, drags and keyboard shortcuts keep `call`. The face rises only where an agent's call names exactly what a control in view offers, the same route, handle and arguments (text counts as the number or yes it spells); a control's second action, a value the caller chose and a control scrolled out of view show on the tab instead.
- **Standalone package entry (`src/serve.ts`):**
  ```ts
  import { serveSurface } from "babavoss/core"
  import page from "./surface.ts"

  await serveSurface(page, { ui: new URL("../ui", import.meta.url) })
  ```
  `serveSurface()` binds `127.0.0.1:<BABAVOSS_SURFACE_PORT || 0>`, serves the surface's HTTP/SSE/UI endpoints, echoes `BABAVOSS_TOKEN` in its 1-line stdout handshake and `/_/health`, and exits cleanly if `stdin` closes (supervisor dies on macOS or Linux).
- **Skill package manifest (`surface/package.json`):**
  ```json
  {
    "name": "notes",
    "private": true,
    "type": "module",
    "dependencies": {
      "babavoss": "github:alanremarc/babavoss#v0.90.0"
    },
    "baba": {
      "description": "Project notes. Use when taking notes.",
      "icon": "notebook-pen",
      "serve": "bun src/serve.ts"
    }
  }
  ```
  Tab icons come solely from `surface/package.json` `"baba".icon` (kebab-case Lucide icon name, inline SVG, or emoji) — do not export `icon` from `ui/index.tsx`.
- **Allowed imports (border enforced):**
  - `babavoss/core` — `surface`, `view`, `action`, `detail`, `story`, `serveSurface`, types.
  - `babavoss/kit` — layout namespaces (`Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`), primitives (`Button`, `Switch`, `Checkbox`, `Slider`, `Select*`, `Input`, `Textarea`, `Dialog*`, `Popover*`, `DropdownMenu*`, etc.), `cn`, `usePref`, `readPref`, `writePref`, `useInspector`.
  - `babavoss/ui` — tab/live/conventions/shell hooks (`useLive`, `useTab`, `matchRoute`, `useConventions`, `useShell`, `mountSurface`).
  - `babavoss/styles.css` — base kit & Tailwind theme tokens (merged automatically by the host bundler).
- **Live loop & discovery:** Skills with a `surface/` directory under `.agents/skills/`, `.claude/skills/`, `~/.agents/skills/`, or `~/.claude/skills/` are discovered automatically without spawning child processes until opened (`NAME` lowercase kebab-case; cannot be `baba` or `tabs`). Any external surface path can also be opened on the fly with `baba open <path>`. Normal mode requires `baba restart` after code edits; `BABAVOSS_DEV=1` hot-reloads UI and restarts surfaces on edit.
