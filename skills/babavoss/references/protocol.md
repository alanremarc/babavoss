# Writing a Blueprint

```text
<skill-dir>/
├── SKILL.md           # for whoever changes the blueprint
├── blueprint.ts       # the program: what it is, when to make a baba, state, view, act
├── text.ts            # the view told for an agent, if it has a text
├── avatar.svg         # its square image, if it has one
├── ui/                # the view drawn for a person, if there is a screen
└── dist/              # what the voss runs: blueprint.js is the whole program, in one file
```

## `blueprint.ts`

```ts
import { defineBlueprint, registerBaba } from "babavoss/core"

export const createCounter = () =>
  defineBlueprint<{ count: number }>({
    form: "counter/1",
    about: {
      name: "counter",
      description: "Make one to …: the one line that says when",
      paths: { read: ["$BABA_HOME/**"], write: ["$BABA_HOME/notes/**"] },
    },
    boot: (found) => {
      if (!found) return { count: 0 }
      if (found.form !== "counter/1" && found.form !== "") throw new Error(`this is not a counter: its form is "${found.form}"`)

      return found.body as { count: number }
    },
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

- **It runs in a VM of the voss,** which has `window` but no DOM, no Node, and no Bun. Never import from `ui/`.
- **`about` is all the voss knows of the blueprint.** `name` and `description` are required. `version` is your own label. `paths` lists what `host.fs` may `read`, `write`, and `watch`: a path outside them fails with `E_NOT_DECLARED`. `calls` names the other host calls (below). There is no manifest file.
- **Loading the file must only define the program.** The voss runs it once just to read `form` and `about`, with a host that refuses every call. Do everything else in `boot`, `view`, or `act`.
- **`boot` runs once at the start of every run, before anything else.** `found` is `null` for a new baba: return the first state. Otherwise it holds `form`, `version`, and `body`: return your state from the body, or throw to refuse it. `found.form` is `""` for a state saved before forms existed.
- **`form` names the shape of the state,** as a name and a number. Raise the number when the shape changes, and let `boot` bring the older forms into the new one.
- **`view` changes nothing** and returns `{ route, title, facts, actions, links? }`. It may be `async` and read through `host.*`.
- **`text` tells a view to an agent.** Give `defineBlueprint` a `text: (view) => [{ key, text, actions? }]`: parts in reading order, each naming the actions to list under it. It gets the view alone. The voss writes the action lines, leaves out an action the view does not offer, and lists an offered one that no part named at the end.
- **`act` accepts or refuses.** Its fourth argument is `context`, and `context.route` is the route the caller stood on. A refusal leaves the state as it was: `defineBlueprint` puts it back. Acceptance advances `gen` and saves. With `quiet: true` the change stays in memory, and it does neither.
- **State is JSON.** `defineBlueprint` writes `dump()` for you from the state `boot` returned.
- **The clock stands still inside one `view` or `act`.** The voss sets the time with each message it sends, and `Math.random()` follows a seed the voss chose for the run. A loop that waits for `Date.now()` to move never ends.

## Name and avatars

A baba shows as a pill: its blueprint's image on the left, its own on the right, and its name beside it.

- **The blueprint's image** is `avatar.svg` beside `blueprint.js` in `dist/`. The build copies it there from the skill's folder. Without it, the voss draws a mark from the skill's name.
- **The baba's name and image** come from the voss, unless the blueprint has a `birth` rule. Leave out what the voss should decide:

```ts
import { defineBlueprint, drawsFrom, squareSvg } from "babavoss/core"

defineBlueprint({
  // form, about, boot, view, act …
  birth: ({ seed, taken }) => {
    const draw = drawsFrom(seed)
    const hue = Math.floor(draw() * 360)
    const name = ["Ash", "Fern", "Moss"].find((n) => !taken.includes(n))

    return {
      ...(name ? { name } : {}),
      avatar: squareSvg(`<rect width="100" height="100" fill="oklch(.4 .1 ${hue})"/><circle cx="50" cy="50" r="24" fill="white"/>`),
    }
  },
})
```

- **Everything follows from `seed`.** Use `drawsFrom(seed)`, never `Math.random()` or the time. A spec can call `birth` directly and compare.
- **It runs once, alone:** without state, without `host.*`, and for at most three seconds. A changed rule is for later babas. To see it on a baba you have, run `baba avatar <babaId>`, which also says why a rule was not used.
- **What is accepted:** a name of up to 80 characters that no other baba of the home has, and an SVG of up to 16 KB with `xmlns` and a square `viewBox`. Anything else is replaced by the default.
- **It is shown as an image:** it cannot run scripts or load fonts and files. Studio rounds the right side, so let the ground fill the square and keep the drawing near the middle.

## `ui/index.tsx`

A page loads only `ui.js`, never the program:

```tsx
mountScreen(Page)
```

`mountScreen` and `useBaba` come from `babavoss/ui` ([ui-kit.md](ui-kit.md)). Without the kit, use `window.__babaScreen`: `gen`, `view(route)`, `act(action, payload, route)`, and `subscribe(listener)`. A screen makes no host calls. If it needs one, give the program an action that makes it.

## Host calls

`getHost()` from `babavoss/core` returns the `host` inside a program. Name every call in `about.calls`, then make it by its label. Calls on blueprint state need no name: the voss names them itself.

```ts
about: {
  // name, description …
  calls: [{ call: "host.exec", label: "Post MR comment", kind: "send" }],
}

await host.exec({ command: "glab", args: ["mr", "note", id, "--message", text], label: "Post MR comment" })
```

| Call | What it does |
| --- | --- |
| `host.fs.read({ path, listDir? })` | the file's `content`, or a folder's `entries` |
| `host.fs.write({ path, content, remove? })` | writes the whole file, or removes it |
| `host.fs.watch({ path }, onEvent)` | reports changes until `close()` |
| `host.exec({ command, args })` | runs one program, never a shell string |
| `host.net({ url, … })` | makes one HTTP request |
| `host.blueprint.read()`, `.write()`, `.watch()` | blueprint state, below |

- **`label`** is what the person sees and sets a control on. Keep it stable and without ids. It must be the same string in `about.calls` and at the call.
- **`kind`** is `read`, `change` (something on this computer), `send` (others will see it), or `run` (starts something). By default an agent's `send` waits for the person.
- **`sensitive: true`** keeps the arguments out of the audit log.
- **A call that `about.calls` does not name still runs, without any control.** The audit log marks it as unnamed and `baba diagnose` reports it. So a wrong label on a `send` loses the person's ask: check with `unnamedCalls` in a spec.
- **Make host calls directly in `view` or `act`.** After a timer the cause is lost, and the call is recorded as `system`.
- **A refused call throws** `E_DECLINED`, `E_OFF`, or `E_NOT_DECLARED`. `hostRefusal(err)` from `babavoss/core` gives its message, and `null` for a call that ran and failed. Return it as a `422` reason, and never try another way.

## Blueprint state

Use it for what the project should keep and share: it is one file in git, the same for every baba of the skill in this home.

```ts
await host.blueprint.watch(() => { outdated = true })          // first, so no change is missed
const { state, version } = await host.blueprint.read()          // state is null when there is none
await host.blueprint.write({ state: next, version })            // the whole state, from the version you read
```

- **`E_STALE` means somebody wrote first.** Read again, make the same change on the new state, and write again.
- **`E_BROKEN_STATE` means the file is not valid JSON,** often because of a merge conflict. Keep showing the last good state, say what is wrong in `facts`, and let the person repair it.
- **Read when `watch` told you to,** not in every view. The voss asks for the view again after a change, so the screen follows by itself.
- **It is not part of `dump()`.** Do not copy it into the baba's own state.
- `tests/fixtures/notes/blueprint.ts` in the babavoss repository holds the whole loop.

## Build

Build `blueprint.ts` into one `dist/blueprint.js` without any import, and `ui/` into `dist/ui.js`, `dist/styles.css`, and a `dist/index.html` that loads only those two. The voss never compiles. `scripts/build-skills.ts` in the babavoss repository does it for that repository's skills, and any other tool will do. A program small enough can be written as that one JavaScript file by hand, which sets `window.__baba`.

- **The voss finds `dist/blueprint.js` in a skill folder by itself.** For a file anywhere else, run `baba give <file>`: it makes a baba from it, and the voss remembers the file for this home.
- **A baba follows the file its firmware came from.** The voss watches it, and an awake baba takes a new build at once, if its `boot` accepts the baba's state.
- **`baba give <file> --to <babaId>` hands a file to one baba,** whatever it ran before. A refusal at `boot` leaves the baba as it was.

## Specs

```ts
const blueprint = mockBlueprintState()
const a = await story({ skill: "example", blueprint, create: (host) => createExample(host) })
await a.agent.view("/")
expect(await a.agent.act("add", { by: 2 }, { gen: 0 })).toMatchObject({ ok: true, gen: 1 })
expect((await a.roundTrip("/")).identical).toBe(true)
```

The recorded host calls are in `a.calls`, and those that `about.calls` does not name in `a.unnamedCalls`. Test only what `view` and `act` show, never the inner state:

1. Offered actions work. Others get `422` and change nothing.
2. An old `gen` gets `409`.
3. `roundTrip` shows the same view after `dump()` and a new `boot` on what it gave. Give `story` a `found` to start from a saved state, such as one of an older form.
4. Host calls carry the right arguments, a refused one becomes a clear reason, and `a.unnamedCalls` is empty.
5. `formatViewRead` from `babavoss/core` gives the exact text an agent reads. Assert it, so a change in that text shows up in review. With a `text`, also assert that `saidParts(view)` has no part with the key `OTHER_ACTIONS_KEY`: every offered action has its place.
6. With blueprint state: two stories that share one `mockBlueprintState()` see each other's changes, and `break()` never loses anything.
