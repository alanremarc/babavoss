# Writing Firmware

```text
<skill-dir>/
├── SKILL.md           # promptware: when an agent reaches for this tool, and how to start a baba
├── firmware.ts        # the firmware: what it is, state, view, act
├── text.ts            # the view told for an agent, if it has a text
├── avatar.svg         # its square image, if it has one
├── ui/                # the view drawn for a person, if there is a screen
├── AGENTS.md          # for whoever changes the firmware, if there is something to say
├── firmware.js        # built: the whole firmware, in one file, which the voss runs
└── screen/            # built: index.html and its files, if there is a screen
```

## `SKILL.md`

```markdown
---
name: counter
description: >-
  Use when the person wants to … (the work, in their words). A counter keeps … across
  turns and shows it to the person: start one with `baba new counter`.
---

# counter

> A counter is a baba: one session that keeps its state, which you read and change with `baba` and the person on a screen.

- **Start one:** `baba new counter` in the project. Give the person the link it prints.
- **Go on with one:** `baba` lists the babas that run. Use one about the same subject before you start another.
- **Then follow its text:** every read says what is true and what you can do next.
- **If `baba` is missing:** download `https://github.com/alanremarc/babavoss/releases/latest/download/baba-<os>-<arch>` (`linux` or `darwin`, `amd64` or `arm64`) to `~/.local/bin/baba` and `chmod +x` it. The `babavoss` skill (`npx skills add alanremarc/babavoss`) says how to change this tool.
```

- **The description is the trigger.** Name the work that calls for the tool, not the tool's parts.
- **Keep it this short.** Whatever an agent needs while it works belongs in the firmware's `text`, where every agent reads it.

## `firmware.ts`

```ts
import { defineFirmware, registerBaba } from "babavoss/core"

export const createCounter = () =>
  defineFirmware<{ count: number }>({
    form: "counter/1",
    about: {
      name: "counter",
      description: "Make one to …: the one line that says when",
      paths: { read: ["$BABA_FOLDER/**"], write: ["$BABA_FOLDER/notes/**"] },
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
- **`about` is all the voss knows of the firmware.** `name` and `description` are required. `version` is your own label. `paths` lists what `host.fs` may `read`, `write`, and `watch`: a path outside them fails with `E_NOT_DECLARED`. `calls` names the other host calls (below). There is no manifest file.
- **Loading the file must only define the firmware.** The voss runs it once just to read `form` and `about`, with a host that refuses every call. Do everything else in `boot`, `view`, or `act`.
- **`boot` runs once at the start of every run, before anything else.** `found` is `null` for a new baba: return the first state. Otherwise it holds `form`, `version`, and `body`: return your state from the body, or throw to refuse it. `found.form` is `""` for a state saved before forms existed.
- **`form` names the shape of the state,** as a name and a number. Raise the number when the shape changes, and let `boot` bring the older forms into the new one.
- **`view` changes nothing** and returns `{ route, title, facts, actions, links? }`. It may be `async` and read through `host.*`.
- **`text` tells a view to an agent.** Give `defineFirmware` a `text: (view) => [{ key, text, actions? }]`: parts in reading order, each naming the actions to list under it. It gets the view alone. The voss writes the action lines, leaves out an action the view does not offer, and lists an offered one that no part named at the end.
- **`act` accepts or refuses.** Its fourth argument is `context`, and `context.route` is the route the caller stood on. A refusal leaves the state as it was: `defineFirmware` puts it back. Acceptance advances `gen` and saves. With `quiet: true` the change stays in memory, and it does neither.
- **State is JSON.** `defineFirmware` writes `dump()` for you from the state `boot` returned.
- **The clock stands still inside one `view` or `act`.** The voss sets the time with each message it sends, and `Math.random()` follows a seed the voss chose for the run. A loop that waits for `Date.now()` to move never ends.

## Name and avatars

A baba shows as a pill: its firmware's image on the left, its own on the right, and its name beside it.

- **The firmware's image** is `avatar.svg` beside `firmware.js`. Without it, the voss draws a mark from the tool's name.
- **The baba's name and image** come from the voss, unless the firmware has a `birth` rule. Leave out what the voss should decide:

```ts
import { defineFirmware, drawsFrom, squareSvg } from "babavoss/core"

defineFirmware({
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
- **What is accepted:** a name of up to 80 characters that no other baba of the voss has, and an SVG of up to 16 KB with `xmlns` and a square `viewBox`. Anything else is replaced by the default.
- **It is shown as an image:** it cannot run scripts or load fonts and files. Studio rounds the right side, so let the ground fill the square and keep the drawing near the middle.

## `ui/index.tsx`

A page loads only `ui.js`, never the firmware:

```tsx
mountScreen(Page)
```

`mountScreen` and `useBaba` come from `babavoss/ui` ([ui-kit.md](ui-kit.md)). Without the kit, use `window.__babaScreen`: `gen`, `view(route)`, `act(action, payload, route)`, and `subscribe(listener)`. A screen makes no host calls. If it needs one, give the firmware an action that makes it.

## Host calls

`getHost()` from `babavoss/core` returns the `host` inside firmware. Name every call in `about.calls`, then make it by its label.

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

- **`label`** is what the person sees and sets a control on. Keep it stable and without ids. It must be the same string in `about.calls` and at the call.
- **`kind`** is `read`, `change` (something on this computer), `send` (others will see it), or `run` (starts something). By default an agent's `send` waits for the person.
- **`sensitive: true`** keeps the arguments out of the audit log.
- **A call that `about.calls` does not name still runs, without any control.** The audit log marks it as unnamed and `baba diagnose` reports it. So a wrong label on a `send` loses the person's ask: check with `unnamedCalls` in a spec.
- **Make host calls directly in `view` or `act`.** After a timer the cause is lost, and the call is recorded as `system`.
- **A refused call throws** `E_DECLINED`, `E_OFF`, or `E_NOT_DECLARED`. `hostRefusal(err)` from `babavoss/core` gives its message, and `null` for a call that ran and failed. Return it as a `422` reason, and never try another way.

## Build

Build `firmware.ts` into one `firmware.js` without any import, and `ui/` into `screen/ui.js`, `screen/styles.css`, and a `screen/index.html` that loads only those two. The voss never compiles. `scripts/build-skills.ts` in the babavoss repository does it for that repository's skills, and any other bundler will do. Firmware small enough can be written as that one JavaScript file by hand, which sets `window.__baba`.

- **The voss finds `firmware.js` in a skill folder by itself.** For a file anywhere else, run `baba new <file>`: it starts a baba from it, and the voss remembers the file.
- **A baba runs the file at its path.** The voss keeps no copy and watches the file: a new build ends the run of an awake baba and starts the next one. If `boot` refuses the state, the baba waits, with its state untouched, until a build accepts it.
- **`baba give <babaId> <file>` hands a file to one baba,** whatever it ran before. A refusal at `boot` leaves the baba as it was.

## Specs

```ts
const a = await story({ tool: "example", create: (host) => createExample(host) })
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
