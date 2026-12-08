# Building and Maintaining `.baba/` Surfaces

Read this guide before creating, editing, styling, configuring, or updating surfaces in `.baba/`.
Run `bun` commands from `.baba/`, and `.baba/node_modules/.bin/baba` from the project directory.

## The authoring loop

1. `bun run baba new NAME` creates `.baba/surfaces/NAME/` from the template (`src/surface.ts`, `ui/index.tsx`, `spec/`) and provisions `.baba/.root/`. `NAME` is lowercase kebab-case and cannot be `baba`, `settings`, `tabs`, or `activity`. Agree with the person on what the surface is for and what they see in its tab.
2. Edit the surface, UI, and specs. Run `bun test surfaces/NAME` for specs and `bun check` for types.
3. Run it in the shell:
   - **Normal mode (default):** `/` reports `code: changed on disk…` until you run `.baba/node_modules/.bin/baba restart` from the project directory. Restart keeps the page address and tab state, and drains active work (the answer may name an instance to follow with `follow ID`).
   - **Dev mode:** Set `dev: true` in `.baba/baba.config.ts` and restart once (suggest this when the person is reviewing UI live). UI edits reload the page automatically; changes to code loaded by the runtime restart it immediately and can interrupt work.
4. Open the tab with `.baba/node_modules/.bin/baba / open surface=NAME` and share the page address if the person does not have it. Build one visible step at a time.

```text
.baba/surfaces/NAME/
  src/surface.ts   the surface (default export)
  ui/index.tsx     the React page (default export) and `icon` (optional `drawers`)
  ui/styles.css    optional scoped stylesheet (do not import from index.tsx)
  spec/            its rules, written as stories
```

## A surface

A surface is a JSON model, a pure synchronous `update`, and views declaring what is true and what can be done. Side effects (files, processes, network) are commands returned from `update` or `start`, executed outside the loop, and reported back as events.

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

- `description` is how the shell lists the surface at `/` and how an agent decides when to use it: one phrase of what it does + `"Use when …"`.

## Mechanics only

A surface's words are all an agent learns of how it works — no instruction file stands beside a surface. Its `how`, action descriptions, and facts state **mechanics** ("each book has one status", "a book added is to-read", "puts it in the lane, which must be free").

Never write standing policy into a surface ("always add a book when mentioned", "ask the person first"). Standing agent behavior belongs in the project's own instructions (`AGENTS.md` / `CLAUDE.md`).

## Views and places

`view(actions, routes)` defines one view function per route, identical for the agent and the page. `/` is the surface's overview; include `title` and a short `how` (what always holds). State anything dynamic as a fact where it applies.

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

- Route `:param` captures one segment as `string | undefined`; parse explicitly (e.g. `Number(id)`). Return `undefined` when nothing exists at that route.
- Give each entity its own route and include `at` in list rows so refreshes, copied links, and `show` land on it.
- Offer only actions valid right now — omitting an action is the rule; unoffered calls are refused.
- Wrap lookup-only data (finished lists, verbose metadata) in `detail(value)`: the page and direct reads see it normally, while `/` elides it to a 1-line count.
- Optionally order actions in the tab drawer with a `menu` fact (`[{ label: "Move", actions: ["start", "done"] }]`) below `/` so it stays out of the root present.

## Actions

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

- `name` says what it does. `description` is one lowercase clause without a trailing period adding only what the name does not say (effect or precondition); empty when the name says it all.
- `subject` is fixed at bind time (`mark.bind({ id: b.id })`); `inputs` are supplied by the caller.
- Each input declares a base type (`"string"`, `"number"`, or `"boolean"`) plus optional `kind` (`line`, `markdown`, `path`, or domain word), `choices`, or integer `range` (`[1, 5]`). Admission rejects out-of-bounds values before `update`. Every input is required.
- `update` returns `{ model, notices?, commands? }` or `{ refused: "why" }`.
- Use `quiet: true` for UI-only bookkeeping actions (e.g. toggling a fold) so they stay out of logs and diffs.
- **Row action patterns:** When a list has 2+ rows, each row's `at` embeds a column value, the action's `subject` uses that value, and inputs/description match across rows, `/` folds them into one pattern line (`/books/books/ID mark id=ID status=…`) so the agent can act without reading every row.
- **Designing for `-e` programs:** Include filter fields (like `status`) and `at` directly on list rows so batch scripts never need N+1 reads.

## Decisions, notices, and the log

- The agent and person are offered the same actions. When a decision belongs to the person, state facts clearly and let the agent raise it in conversation (or let the person act directly on the page). The template (`propose` / `accept` / `decline`) shows this pattern.
- The shell logs every action per tab (who, what, inputs, outcome, notices) at `/activity` and in the tab drawer; closed tabs are archived read-only at `/activity/closed`.
- A `notice` is a short one-line record of what just happened (e.g. `notices: [`"${title}" added`]`). What remains true afterward belongs in a view fact, not a notice.

## Hearing the world

External state (files, processes, services) is observed via `session` commands started in `start`, kept alive by `session`, and executed in `run`:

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

- Name a session command's `kind` for what it hears (`watch-books-file`); its events appear as world entries in the log.
- If a surface also writes the file it watches, compare before writing so self-echoes are no-ops.
- Commands abort on restart or sleep; keep long-running work resumable from the persisted model.

## Specs are stories

Test surface rules with `story()` from `babavoss/core/index.ts`. Actors see, call, and receive diffs; the test settles commands; the model is never read directly.

```ts
import { expect, test } from "bun:test"
import { story } from "babavoss/core/index.ts"
import books from "../src/surface.ts"

test("a book added is to-read, and the person sets its status on the page", async () => {
  const { agent, person, world } = story(books)

  expect(await agent.call("/", "add", { title: "Dune" })).toMatchObject({ outcome: "written" })
  expect(await person.call("/books/1", "mark", { id: 1, status: "reading" })).toMatchObject({ outcome: "written" })
  expect(agent.sees()).toMatchObject({ reading: [{ title: "Dune" }] })

  const watching = (c: { kind: string }) => c.kind === "watch-books-file"

  await world.send(watching, { kind: "file-read", books: [{ id: 1, title: "Dune", status: "read" }] })
  expect(agent.sees()).toMatchObject({ reading: [] })
})
```

- Actor helpers: `sees(path?)`, `offered(path?)`, `call(path, handle, args)`, `told()`, `noticed()`.
- World helpers: `world.commands()`, `world.settle(match, event)`, `world.send(match, event)`, `world.end(match)`. Pass `{ model }` to `story(surface, { model })` to seed initial state.

## The page (`ui/index.tsx`)

```tsx
import { BookOpenIcon } from "lucide-react"
import { Button } from "babavoss/kit/index.ts"
import { useLive, useTab } from "babavoss/shell/ui/index.tsx"

export const icon = <BookOpenIcon aria-hidden />

export default function Books() {
  const { view, error } = useLive<Root>("/")
  const { call, route, navigate } = useTab()
  …
}
```

- **Live views & routing:** Views update live in place; the shell waits for initial reads before showing the tab, so draw no initial loading spinner. Keep selection in `route` via `navigate(route)` rather than local component state, and fall back gracefully on unknown routes.
- **Actions & drawers:** `call(path, handle, args)` returns `{ outcome: "written", view }` or `{ outcome: "refused", reason }` (display any refusal reason). The shell provides each tab's drawer (actions, places, search, activity) and generates input forms automatically; export `drawers = { add: AddBook }` (`DrawerProps`) only when an action needs a custom form.
- **Icon:** Export `icon` from `lucide-react` (bundled with `babavoss`). Replace the template placeholder.
- **Floor control belongs to the shell:** Never build locking indicators, turn banners, or "Take control" UI in a surface — the shell handles floor control and the inline confirmation prompt automatically.
- **Design tokens & kit:** Build with `babavoss/kit/index.ts` and project shadcn components (`bunx shadcn@latest add NAME` in `.baba/`, imported via `@/components/ui/NAME`). Never hard-code colors or pixel text sizes:
  - Colors: `background`/`foreground`, `muted`/`muted-foreground`, `card`, `popover`, `secondary`, `primary`, `accent`, `destructive`, `success`, `warning`, `info`, `border`, `input`, `ring`, `chart-1`…`chart-5`.
  - Typography: `text-badge`, `text-meta`, `text-body`, `text-large`, and Tailwind `text-sm`+ for headings (always `rem`, never `px`).
  - Chrome: `h-menubar`, `h-bar`, `h-row`, `size-icon`, `size-glyph`.
- **Conventions:** Respect the person's preferences (`motion`, `scale`, `side`, `rail`, `mode`) via `useConventions()` or CSS variants (`motion-safe:`, `motion-reduce:`, `side-left:`, `side-right:`, `rail-top:`, `rail-bottom:`, `dark:`).
- **Scoped CSS & libraries:** Add extra packages with `bun add NAME` in `.baba/`. Place surface-only styles in `ui/styles.css` (automatically `@scope`-wrapped to the surface's tabs — do not import it from `index.tsx`). Reference external package Tailwind classes with `@source "../../../node_modules/NAME";`.
- **Custom Home:** An optional `.baba/home.tsx` component receiving `HomeProps` replaces the default Home desktop.

## Allowed imports

A project imports `babavoss` strictly through its exported entries (nothing else resolves):

- `babavoss/core/index.ts` — `surface`, `view`, `action`, `detail`, `story`, `Update`, `Handle`, types.
- `babavoss/kit/index.ts` — kit UI primitives and `cn`.
- `babavoss/shell/ui/index.tsx` — `useLive`, `useTab`, `useShell`, `useConventions`, `DrawerProps`, `HomeProps`.
- `babavoss/core/config.ts` — `.baba/baba.config.ts` only.

## Configuration & provisioning

```ts
import { config } from "babavoss/core/config.ts"

export default config({
  title: "Reading desk",
  dev: true,
  harnesses: { claude: { enable: true }, codex: { enable: false }, antigravity: { enable: false } },
})
```

- `title` names the root (defaults to the project directory).
- `dev: true` enables live page reload and automatic runtime restart (`BABAVOSS_DEV=1` / `0` overrides).
- Each enabled harness receives only Baba's skill folder (`.claude/skills/baba/` or `.agents/skills/baba/`). Codex also supports `network: true` to open loopback access in `.codex/config.toml` (backed up to `.baba/.state/backups/` before edits).
- Run `bun run baba provision` in `.baba/` after changing `baba.config.ts` or adding/removing surfaces.

## Updating `babavoss`

When an answer notes a newer release, let the person decide whether and when to take it. After updating, read `.baba/node_modules/babavoss/CHANGELOG.md` from the previous version up (check git history of `.baba/package.json` or `bun.lock`), adapt surfaces to each change, run `bun check` and `bun test` in `.baba/`, and restart the shell.
