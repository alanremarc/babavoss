# Writing a Blueprint

```text
<skill-dir>/
├── SKILL.md           # when to use the skill, and how to judge
├── blueprint.json     # what the host needs to know
├── blueprint.ts       # the program
├── ui/                # the screen, if there is one
└── dist/              # what the host runs
```

## `blueprint.json`

```json
{
  "schemaVersion": 1,
  "name": "example",
  "version": "0.1.0",
  "description": "One line that Studio shows",
  "entry": "./blueprint.ts",
  "ui": "./ui/index.tsx",
  "dist": "./dist",
  "settings": false,
  "capabilities": {
    "host.fs.read": { "paths": ["$BABA_HOME/**"] },
    "host.fs.write": { "paths": ["$BABA_HOME/notes/**"] }
  }
}
```

- `capabilities` lists the file paths for `host.fs.read`, `host.fs.write`, and `host.fs.watch`. A path outside them fails. Nothing else needs a declaration.
- Leave out `ui` if there is no screen.

## `blueprint.ts`

```ts
import { registerBaba } from "babavoss/client"
import { defineBlueprint } from "babavoss/core"

export const createCounter = () =>
  defineBlueprint<{ count: number }>({
    initial: () => ({ count: 0 }),
    view: (state, route) => ({
      route,
      title: `Counter at ${state.count}`,
      facts: { count: state.count },
      actions: [{ name: "add", description: "Add to the count", params: { by: { type: "number", required: true } } }],
    }),
    act: (state, action, payload) => {
      const { by } = (payload ?? {}) as { by?: unknown }
      if (action !== "add" || typeof by !== "number") {
        return { ok: false, status: 422, reason: "add needs by= (a number)" }
      }
      state.count += by

      return { ok: true, summary: `count is ${state.count}` }
    },
  })

if (typeof window !== "undefined") {
  registerBaba(createCounter())
}
```

- **It must run without a browser.** No Node, no Bun, no DOM, and no import from `ui/`.
- **`view` changes nothing** and returns `{ route, title, facts, actions, links? }`. It may be `async` and read through `host.*`.
- **`act` accepts or refuses.** Its fourth argument is `context`, and `context.route` is the route the caller stood on. A refusal must leave the state exactly as it was. Acceptance advances `gen` and saves, unless it says `quiet: true`.
- **State is JSON.** `dump()` and `load()` move it to disk and between runtimes. `load` must accept what older versions of the blueprint saved.

## `ui/index.tsx`

The page loads `blueprint.js`, then `ui.js`. Mount only in a browser:

```tsx
if (typeof window !== "undefined" && !window.__BABA_HEADLESS) {
  mountBabaUi(Page)
}
```

## Host calls

`getHost()` from `babavoss/client` returns the `host`. Label each call, except those on blueprint state, which the host labels itself:

```ts
await host.exec({ command: "glab", args: ["mr", "note", id, "--message", text], label: "Post MR comment", kind: "send" })
```

| Call | What it does |
| --- | --- |
| `host.fs.read({ path, listDir? })` | the file's `content`, or a folder's `entries` |
| `host.fs.write({ path, content, remove? })` | writes the whole file, or removes it |
| `host.fs.watch({ path }, onEvent)` | reports changes until `close()` |
| `host.exec({ command, args })` | runs one program, never a shell string |
| `host.net({ url, … })` | makes the request from the host; the page itself can connect to nothing else |
| `host.blueprint.read()`, `.write()`, `.watch()` | blueprint state, below |

- **`label`** is what the person sees and sets a control on. Keep it stable and without ids.
- **`kind`** is `read`, `change` (something on this computer), `send` (others will see it), or `run` (starts something). By default an agent's `send` waits for the person.
- **`sensitive: true`** keeps the arguments out of the audit log.
- **Call the host directly from `view` or `act`.** After a timer the cause is lost, and the call is recorded as `system`.
- **A refused call throws** `E_DECLINED`, `E_OFF`, or `E_CAPABILITY_DENIED`. `hostRefusal(err)` from `babavoss/core` gives its message, and `null` for a call that ran and failed. Return it as a `422` reason, and never try another way.

## Blueprint state

Use it for what the project should keep and share: it is one file in git, the same for every baba of the skill in this home.

```ts
await host.blueprint.watch(() => { outdated = true })          // first, so no change is missed
const { state, version } = await host.blueprint.read()          // state is null when there is none
await host.blueprint.write({ state: next, version })            // the whole state, from the version you read
```

- **`E_STALE` means somebody wrote first.** Read again, make the same change on the new state, and write again.
- **`E_BROKEN_STATE` means the file is not valid JSON,** often because of a merge conflict. Keep showing the last good state, say what is wrong in `facts`, and let the person repair it.
- **Read when `watch` told you to,** not in every view. The host asks for the view again after a change, so the screen follows by itself.
- **It is not part of `dump()`.** Do not copy it into the baba's own state.
- `skills/imagine/shared-boards.ts` in the babavoss repository is a complete example.

## Build

Build `blueprint.ts` into one self-contained `dist/blueprint.js`, and `ui/` into `dist/ui.js`, `dist/styles.css`, and `dist/index.html`. `scripts/build-skills.ts` in the babavoss repository does this for the bundled skills; any other tool will do. The host watches `dist/`, and awake babas take a new build at once.

## Specs

```ts
const blueprint = mockBlueprintState()
const a = await story({ skill: "example", blueprint, create: (host) => createExample(host) })
await a.agent.view("/")
expect(await a.agent.act("add", { by: 2 }, { gen: 0 })).toMatchObject({ ok: true, gen: 1 })
expect((await a.roundTrip("/")).identical).toBe(true)
```

Test only what `view` and `act` show, never the inner state:

1. Offered actions work. Others get `422` and change nothing.
2. An old `gen` gets `409`.
3. `roundTrip` shows the same view after `dump()` and `load()`.
4. Host calls carry the right arguments, and a refused one becomes a clear reason.
5. With blueprint state: two stories that share one `mockBlueprintState()` see each other's changes, and `break()` never loses anything.

## Skills from before blueprints

`surface.json`, `surface.ts`, `dist/surface.js`, `window.__surface`, and views with `handles` still run, and the SDK still exports the old names as deprecated. When you next change such a skill, rename the files, return `actions`, and use `$BABA_HOME` instead of `$WORKSPACE`.
