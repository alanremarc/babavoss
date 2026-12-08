---
name: baba
description: Use when working on a project's Baba Voss surfaces (reading views, acting on tabs, ending or resuming turns) or when authoring and maintaining .baba/.
compatibility: Requires Bun 1.4 or later
---

# Baba Voss

Baba Voss is a live, turn-based visual board shared between the person (in the browser) and the agent (via `.baba/node_modules/.bin/baba`). No hooks are installed — call Baba on demand whenever you work on a surface.

## Operating a board

Run `.baba/node_modules/.bin/baba` from the project directory — it automatically starts the session runtime on first call:

```sh
.baba/node_modules/.bin/baba /                                  # read the shell root, open tabs, and any net diff of person changes since your last read
.baba/node_modules/.bin/baba / open surface=NAME                # open a surface in a tab
.baba/node_modules/.bin/baba /NAME                              # read a tab's view (prepends any person changes in that tab)
.baba/node_modules/.bin/baba --done /NAME HANDLE arg=value      # one-shot action: acquires, writes, and releases ownership in one call
.baba/node_modules/.bin/baba /NAME HANDLE arg=value             # multi-step action: acquires and holds ownership until `done`
.baba/node_modules/.bin/baba done /NAME                         # release your ownership of /NAME
.baba/node_modules/.bin/baba resume /NAME                       # resume /NAME after the person took control (ask the person first)
.baba/node_modules/.bin/baba / show at=/NAME/items/3            # bring a tab or route to the front for the person
```

### Single-owner turns

Each open tab has **one owner at a time** (`person` or `agent`) on one live state:

- **One-shot edits & batches:** Pass `--done` (`baba --done /NAME HANDLE ...` or `baba --done /NAME -e - <<'EOF'`) to release ownership automatically at the end of that call — no extra `done` round-trip needed.
- **Multi-step turns:** Calling without `--done` lazily acquires ownership and appends a 1-line reminder (`baba: you hold /NAME (...) — run \`... done\` when finished`). Run `.baba/node_modules/.bin/baba done /NAME` (or `baba done` for all held tabs) once finished.
- **When the person takes control:** If the person starts editing a tab you hold and confirms taking control, your next read or write on that tab is refused with: `the person took control of /NAME: stop working on this surface and ask the person when to continue`. **Stop touching that tab and ask the person.** Once they tell you to continue, run `.baba/node_modules/.bin/baba resume /NAME` to receive their net diff and continue.
- **Batches:** For more than a few calls, run a program: `.baba/node_modules/.bin/baba --done /NAME -e - <<'EOF'` with `await read(path)`, `await call(path, handle, args)`, and `print(...)`.

---

## Authoring surfaces

Run `bun` commands from `.baba/`, and `.baba/node_modules/.bin/baba` from the project directory.

### The loop

1. `bun run baba new NAME` creates `surfaces/NAME/` from the template (`src/surface.ts`, `ui/index.tsx`, `spec/`). `NAME` is lowercase kebab-case.
2. Build the surface. `bun test surfaces/NAME` runs its specs; `bun check` checks types.
3. Run it in the shell: in normal mode, `/` reports `code: changed on disk…` until you run `.baba/node_modules/.bin/baba restart` (keeps address and tab state). For live reload while iterating, set `dev: true` in `.baba/baba.config.ts` and restart once.
4. Open it with `.baba/node_modules/.bin/baba / open surface=NAME` and share the page address if the person does not have it.

### A surface

A surface is a pure synchronous `update`, views that declare what is true and what can be done, and commands for side effects (files, processes, network) that report back as events.

```ts
export default surface<Model, Event, Command>({
  description: "The books the person reads, by status. Use when a book is added, its status set or the list read.",
  init: () => ({ books: [], next: 1 }),
  restore: (saved) => saved as Model,
  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : heard(m, message)),
  view: pages.view,
  start: () => [{ kind: "watch-books-file" }],
  session: (c) => c.kind === "watch-books-file",
  run: async (command, send, signal) => {},
  failed: (command, error) => ({ kind: "none" }),
})
```

- `description` is how the shell lists the surface: a phrase of what it does and a `"Use when …"`.
- **Mechanics only:** `how`, action descriptions, and facts state mechanics ("each book has one status"), never standing policy ("always add a book when mentioned"). Standing preferences belong in the project's `AGENTS.md` / `CLAUDE.md`.

### Views and actions

```ts
const mark = action({
  name: "mark",
  description: "",
  subject: { id: "number" },
  inputs: { status: { type: "string", choices: ["to-read", "reading", "read"] } },
  update: (m: Model, { id, status }): Update<Model, never> => ({ model: { ...m, books: m.books.map((b) => (b.id === id ? { ...b, status } : b)) } }),
})

const pages = view([add, mark], {
  "/": (m) => ({ title: "Books", how: "Each book has one status.", reading: m.books.map(row), add: add.bind({}) }),
  "/books/:id": (m, { id }) => { const b = find(m, Number(id)); return b && { ...row(b), mark: mark.bind({ id: b.id }) } },
})
```

- Offer only actions valid right now; calling an unoffered action is refused.
- Put lookup-only detail behind `detail(value)` so `/` stays compact while full reads see the data.
- `quiet: true` marks UI-only bookkeeping commits so they do not appear in diffs.

### Hearing the world

External changes (files, background jobs) run as `session` commands started by `start` and report events into `update`. A command is aborted on restart or sleep; keep long work resumable from the model.

### Specs are stories

```ts
import { story } from "babavoss/core/index.ts"
import books from "../src/surface.ts"

test("a book added is to-read, and the person sets its status on the page", async () => {
  const { agent, person } = story(books)

  expect(await agent.call("/", "add", { title: "Dune" })).toMatchObject({ outcome: "written" })
  expect(await person.call("/books/1", "mark", { id: 1, status: "reading" })).toMatchObject({ outcome: "written" })
  expect(agent.sees()).toMatchObject({ reading: [{ title: "Dune" }] })
})
```

### The page

`ui/index.tsx` exports a default React component and `export const icon = <BookOpenIcon aria-hidden />` from `lucide-react`.

```tsx
import { Button } from "babavoss/kit/index.ts"
import { useLive, useTab } from "babavoss/shell/ui/index.tsx"

export default function Books() {
  const { view, error } = useLive<Root>("/")
  const { call, route, navigate } = useTab()
  …
}
```

- Build with `babavoss/kit/index.ts` tokens (`bg-primary`, `text-muted-foreground`, `text-meta`, `text-body`, `h-row`, etc.) and `useConventions()` (`motion`, `scale`, `side`, `rail`, `mode`).
- Keep selection in `route` via `navigate(route)`.
- Floor control (confirming "Take control" when the agent holds the tab) is handled automatically by the shell — a surface page never builds its own locking or turn chrome.
- Scoped styles live in `ui/styles.css` beside `ui/index.tsx`.

### Allowed imports

- `babavoss/core/index.ts`: surface authoring, types, and `story`.
- `babavoss/kit/index.ts`: UI primitives and `cn`.
- `babavoss/shell/ui/index.tsx`: `useLive`, `useTab`, `useShell`, `useConventions`, `HomeProps`.
- `babavoss/core/config.ts`: `.baba/baba.config.ts` only.

### Configuration

```ts
import { config } from "babavoss/core/config.ts"

export default config({
  title: "Reading desk",
  dev: true,
  harnesses: { claude: { enable: true }, codex: { enable: false }, antigravity: { enable: false } },
})
```

Each enabled harness receives only Baba's skill file (`.claude/skills/baba/SKILL.md` or `.agents/skills/baba/SKILL.md`), plus optional `network: true` on Codex to open loopback in `.codex/config.toml`. Run `bun run baba provision` in `.baba/` after changing configuration.
