# The Contract of a Skill

```text
<skill>/                          tracked in git
├── SKILL.md                      when to reach for the skill, and how to start a session
├── babavoss.d.ts                 from `babavoss types`
├── program.ts                    state, view, text, act
├── program.spec.ts               the program as a state machine
├── ui/                           optional: the screen's source
├── avatar.svg                    optional: a square mark
└── package.json                  optional: whatever the build needs

$BABAVOSS_DIST/<skill>/           built (~/.babavoss/dist/<skill>/), or <skill>/dist/ when that is missing
├── program.js                    one self-contained script
├── screen/index.html …           optional: the screen
└── avatar.svg                    optional
```

`<skill>` is one slug everywhere: the directory in the dist root, `about.name`, and the name in `babavoss new <skill>`.

## `SKILL.md`

```markdown
---
name: counter
description: >-
  Use when the person wants to … (the work, in their words). A counter keeps … across turns
  and shows it to the person: start one with `babavoss new counter`.
---

# counter

> A counter is a Babavoss session: it keeps its state, you read and change it with `babavoss`, and the person sees it on a screen.

- **Start one:** `babavoss new counter` in the project. Pass the link it prints on to the person.
- **Go on with one:** `babavoss list --all` shows the sessions there are. Use one about the same subject before you start another.
- **Then follow its text:** `babavoss <name>` says what is true and what you can do. Read again with `--since N`, and act with `--gen N`, where N is the gen you last read.
- **If `babavoss` is missing:** `curl -fsSL https://babavoss.org/install.sh | sh`
```

- **The description is the trigger.** Name the work that calls for the skill, not the skill's parts.
- **Keep it this short.** What an agent needs while it works belongs in the program's text.

## `program.ts`

```ts
// The program of a counter: one number that never drops below zero

const BY = { by: { type: "number", required: true } } as const
const ADD: ActionSpec = { name: "add", description: "Count up", params: BY }
const TAKE: ActionSpec = { name: "take", description: "Count down, never below zero", params: BY }

export function createCounterProgram(): BabavossProgram {
  let count = 0

  const offered = (): ActionSpec[] => [ADD, ...(count > 0 ? [TAKE] : [])]
  const refuse = (reason: string): ActResult => ({ ok: false, status: 422, reason })

  return {
    schemas: ["counter/1"],
    about: { name: "counter", description: "Count something together" },

    boot(found) {
      const saved = found ? (found.state as { count?: unknown } | null)?.count : 0

      if (typeof saved !== "number") {
        throw new Error("this state is not a counter: count is not a number")
      }
      count = saved
    },

    view: (route) => ({ route, title: `Counter at ${count}`, facts: { count }, actions: offered() }),

    text: (view) => [
      { key: "how", text: "You and the person count one thing here. Add only what you have seen.", actions: ["add"] },
      { key: "count", text: `The count is ${view.facts.count}.`, actions: ["take"] },
    ],

    act(action, payload) {
      if (!offered().some((one) => one.name === action)) {
        return refuse(`"${action}" cannot be done now. What can: ${offered().map((one) => one.name).join(", ")}`)
      }
      const by = Number((payload as { by?: unknown } | undefined)?.by)

      if (!Number.isInteger(by) || by < 1) {
        return refuse(`${action}: by= must be a whole number above zero`)
      }
      if (action === "take" && by > count) {
        return refuse(`take: by=${by} is more than the count, which is ${count}`)
      }
      count += action === "add" ? by : -by

      return { ok: true, summary: `the count is ${count}` }
    },

    dump: () => ({ count }),
  }
}

if (typeof window !== "undefined") {
  window.__babavossProgram = createCounterProgram()
}
```

- **Loading registers the program and does nothing else.** The daemon also loads it just to read `schemas` and `about`. No host call, time, or randomness before `boot`.
- **It runs in a sealed VM:** `window` without a DOM, no Node, no Bun. Never import from `ui/`.
- **`schemas`** lists every state shape `boot` can read, the newest last. The program writes the last one. A session with a schema that is not listed goes to `error` before `boot`, untouched.
- **`boot(found)`** runs once at each start. `found` is `null` for a new or reset session, else `{ schema, hash, state }`. Adopt the state, bring an older schema into the newest, or throw to refuse it:

```ts
schemas: ["counter/1", "counter/2"],
boot(found) {
  state = !found ? empty() : found.schema === "counter/1" ? fromCounter1(found.state) : readCounter2(found.state)
}
```

- **`view(route)`** changes nothing. It may be `async` and read through host calls.
- **`text(view)`** returns parts in reading order: `{ key, text, actions? }`. The daemon writes the action lines from the view, drops a name the view does not offer, and lists at the end what no part placed.
- **`act(action, payload, context)`** returns `{ ok: true, summary?, route? }`, which saves the state and advances the gen, or `{ ok: false, status: 422, reason }`. `context.route` is where the caller is.
- **On the command line, `by=2` arrives as a number and `title=2024` does too.** Read a text param with `String(value)`.
- **`dump()`** returns the whole state as JSON, in the newest schema.
- **The clock stands still during one `view` or `act`,** and `Math.random()` follows a seed that the audit records. A loop that waits for `Date.now()` never ends.

## Host calls

`window.__babavossHost` is the program's only way to the machine. Declare what it reaches, then make each call by its label.

```ts
export function createReviewProgram(host: () => BabavossHost): BabavossProgram {
  // …
  about: {
    name: "review",
    description: "Review a change together",
    paths: { read: ["src/**"], write: ["notes/review.md"], watch: ["src/**"] },
    calls: [
      { call: "host.exec", label: "Read the diff" },
      { call: "host.net", label: "Post the comment", sensitive: true },
    ],
  },
  // …
  const { stdout } = await host().exec({ label: "Read the diff", command: "git", args: ["diff", "main"] })
}

window.__babavossProgram = createReviewProgram(() => window.__babavossHost!)
```

| Call | What it does |
| --- | --- |
| `fs.read({ path, listDir? })` | a file's `content`, or a directory's `entries` |
| `fs.write({ path, content, remove? })` | writes the whole file, or deletes it |
| `fs.watch({ path }, onEvent?)` | asks for the view again on each change; the gen stays |
| `exec({ command, args, cwd?, timeoutMs? })` | runs one executable, never a shell string |
| `net({ url, method?, headers?, … })` | makes one HTTP request |

- **`about.paths`** are globs relative to the session's workdir. A path outside them fails with `E_NOT_DECLARED`.
- **`about.calls`** names each call as `{ call, label, sensitive? }`. A label is one line of at most 80 characters, without ids, and the same string at the call. `sensitive: true` keeps arguments, paths, and URL queries out of the audit.
- **A call without a declared label still runs,** and the audit marks it as unnamed. Take that as a bug in the program.
- **A call that fails rejects.** Catch it in `act` and return its message as the `422` reason. `E_OFF` means that this host makes no host calls: say so, and offer what works without them.
- **Take the host as a param,** so that a spec can pass a fake one and check what was called.

## The screen

`screen/index.html` runs in a sandboxed frame. It reaches the session only through `window.__babavossScreen`, which is there before a deferred script (`<script defer src="./ui.js"></script>`) runs:

```ts
// The screen of a counter: the count, and a button for each offered action

const screen = window.__babavossScreen!
const app = document.getElementById("app")!

function draw({ view }: ScreenView): void {
  const count = document.createElement("output")
  const buttons = view.actions.map((action) => {
    const button = document.createElement("button")

    button.textContent = action.name
    button.onclick = async () => {
      const { result } = await screen.act(action.name, { by: 1 })

      button.title = result.ok ? "" : result.reason
    }

    return button
  })

  count.textContent = String(view.facts.count)
  app.replaceChildren(count, ...buttons)
}

screen.subscribe(draw)
void screen.view("/").then(draw)
```

What every screen must obey, and what the frame does not allow: [ui-discipline.md](ui-discipline.md).

## Build

Any bundler will do, as long as `program.js` is **one classic script without imports or exports**. With Bun:

```bash
out="${BABAVOSS_DIST:-$HOME/.babavoss/dist}/counter"
mkdir -p "$out/screen"
bun build ui/index.ts --target=browser --format=iife --minify --outfile="$out/screen/ui.js"
cp ui/index.html "$out/screen/index.html"
bun build program.ts --target=browser --format=iife --outfile="$out/program.js"
```

- **Build the program last.** The daemon watches the directory: a new build restarts active sessions on their saved state and reloads their screens.
- **Link the screen's files relatively** (`./ui.js`). A screen is served under its session's own path, never at the root.

## Spec

```ts
// Specs of a counter: what it offers, what it refuses, and that it survives a restart

import { expect, it } from "bun:test"
import { createCounterProgram } from "./program.ts"

async function counter(found: BabavossFound | null = null) {
  const program = createCounterProgram()

  await program.boot(found)

  return program
}

it("offers take only when there is something to take", async () => {
  const a = await counter()
  const names = async () => (await a.view("/")).actions.map((action) => action.name)

  expect(await names()).toEqual(["add"])
  expect(await a.act("take", { by: 1 })).toEqual({ ok: false, status: 422, reason: '"take" cannot be done now. What can: add' })
  expect(await a.act("add", { by: 2 })).toMatchObject({ ok: true, summary: "the count is 2" })
  expect(await names()).toEqual(["add", "take"])
})

it("shows the same after a restart", async () => {
  const a = await counter()

  await a.act("add", { by: 3 })
  const state: unknown = JSON.parse(JSON.stringify(await a.dump()))
  const b = await counter({ schema: "counter/1", hash: "", state })

  expect(await b.view("/")).toEqual(await a.view("/"))
})
```

Test through `view`, `text`, `act`, and `dump`, never the inner state:

1. Every offered action works. Any other gets a `422` and changes nothing.
2. A call with several gaps gets one reason that names them all.
3. `boot` on a dump shows the same view. `boot` on a broken state throws. `boot` on each older schema migrates.
4. Every offered action has a place in the text, and part keys differ.
5. The exact text of the main routes, as a snapshot: read a changed one as an agent would before you accept it.
6. Host calls carry the right arguments and a declared label.
