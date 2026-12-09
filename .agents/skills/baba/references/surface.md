# Surface Design & Mechanics (`src/surface.ts`)

Derive `src/surface.ts` **from your UI design** — never the other way around. Every route, view shape, and action should match the domain objects and states visible on the screen you designed in `layouts.md`.

```text
baba.json                  project root manifest declaring surface packages
.baba/surfaces/NAME/       a standalone surface package (or an external local path)
  package.json             names `"baba": { "description", "icon", "serve": "bun src/serve.ts" }`
  src/surface.ts           the surface (default export): JSON model, pure update, views, world commands
  src/serve.ts             entry point calling `serveSurface(surface, { ui })` (handshake + HTTP/SSE + parent-death guard)
  ui/index.tsx             the React page (default export) and `icon`
  ui/styles.css            optional scoped stylesheet (do not import from index.tsx)
  spec/                    surface rules written as story() specs
```

## 1. Visible vs. hidden (agent-only) actions

Every action on a surface must **make sense on that UI** — operating on the same visible objects, invariants, and state transitions as if it were a control on that screen. Then split cleanly:

- **Visible actions (human + agent):** Wired to minimal UI controls the person actually needs (toggles, scrubs, direct edits, deletes, focused reviews). Both the person and the agent can call them.
- **Hidden actions (agent-only on the surface):** Conceptually valid actions on that same UI that are **intentionally not built as human UI controls** — they exist on `src/surface.ts` so the agent can create/seed objects, push generated drafts, run batch updates, or record external results without cluttering the person's screen with CRUD forms.
- **No chat/handoff ceremony:** Never create *"submit for review"* or *"send to agent"* actions — discussion belongs in the harness chat, using copied resource URIs from `<Header.Copy />`.
- **Offer only actions valid right now:** Omitting an action from a view *is* the rule; unoffered calls are refused automatically.

## 2. Surface structure

A surface is a JSON model, a pure synchronous `update`, and views declaring what is true and what can be done. Side effects (files, processes, network) are commands returned from `update` or `start`, executed in `run`, and reported back as events.

```ts
import { surface } from "babavoss/core/index.ts"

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
import { detail, view } from "babavoss/core/index.ts"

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
import { action, type Update } from "babavoss/core/index.ts"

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

const FILE = new URL("../../../../books.json", import.meta.url) // .baba/surfaces/NAME/src/ → project root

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
import { story } from "babavoss/core/index.ts"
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

- **Hooks (`babavoss/shell/ui/index.tsx`):** `useLive<T>(path)`, `useTab()` (`address`, `route`, `navigate`, `call`, `active`), `matchRoute(route, pattern)`, `useConventions()` (`motion`, `scale`, `side`, `rail`, `mode`), `useShell()` (`open`, `go`, `notify`, `confirm`, `modal`). `call(path, handle, args)` automatically toasts refusals in the shell (pass `{ quiet: true }` as the 4th arg to opt out). Keep active object/lens in `route` via `navigate(route)`; draw no initial loading spinner; never build turn/locking banners (shell handles `--gen` CAS automatically).
- **Standalone package entry (`src/serve.ts`):**
  ```ts
  import { serveSurface } from "babavoss/core/index.ts"
  import page from "./surface.ts"

  await serveSurface(page, { ui: new URL("../ui", import.meta.url) })
  ```
  `serveSurface()` binds `127.0.0.1:<BABAVOSS_SURFACE_PORT || 0>`, serves the surface's HTTP/SSE/UI endpoints, echoes `BABAVOSS_TOKEN` in its 1-line stdout handshake and `/_/health`, and exits cleanly if `stdin` closes (supervisor dies on macOS or Linux).
- **Project manifest (`baba.json` at project root):**
  ```json
  {
    "title": "My project",
    "surfaces": {
      "notes": "./.baba/surfaces/notes"
    }
  }
  ```
- **Allowed imports (border enforced):**
  - `babavoss/core/index.ts` — `surface`, `view`, `action`, `detail`, `story`, `serveSurface`, types.
  - `babavoss/kit/index.ts` — layout namespaces (`Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`), primitives (`Button`, `Switch`, `Checkbox`, `Slider`, `Select*`, `Input`, `Textarea`, `Dialog*`, `Popover*`, `DropdownMenu*`, etc.), `cn`, `usePref`, `createStore`.
  - `babavoss/shell/ui/index.tsx` — tab/live/conventions/shell hooks (`useLive`, `useTab`, `matchRoute`, `useConventions`, `useShell`, `mountSurface`).
  - `babavoss/core/config.ts` — optional `.baba/baba.config.ts`.
- **Live loop:** Surfaces declared in `baba.json` (or `.baba/surfaces/NAME/` when no `baba.json` exists) are listed without spawning child processes until opened (`NAME` lowercase kebab-case; cannot be `baba`, `settings`, `tabs`, or `activity`). Normal mode requires `baba restart` after code edits; `dev: true` hot-reloads UI and restarts surfaces on edit.
- **Syncing skills & updating:** `bun install` in `.baba/` runs `baba sync` automatically to sync the single `baba` skill (`SKILL.md` + `references/`) into `.claude/skills/baba/` and `.agents/skills/baba/`.
