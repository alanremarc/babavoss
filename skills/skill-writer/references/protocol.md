# Skill Protocol & Contracts

On-disk layout, standalone `SKILL.md`, `window.__babavossProgram`, `window.__babavossHost`, `window.__babavossScreen`, build, and specs.

---

## 1. Layout & Standalone `SKILL.md`

```text
GIT-TRACKED SOURCE (<skill>/)                   BUILT BUNDLE ($BABAVOSS_DIST/<skill>/)
├── SKILL.md         trigger + start commands   ├── program.js         single classic IIFE script
├── babavoss.d.ts    from `babavoss types`      └── screen/index.html  optional UI + ./ assets
├── program.ts       schemas, about, boot..dump
├── program.spec.ts  pure TS state-machine spec
├── ui/              optional screen source     SLUG INVARIANT
└── package.json     optional UI/build deps       `<skill>` === dist folder === `about.name`
```

```markdown
---
name: counter
description: >-
  Use when the person wants to <task in their words>. Keeps <state> across turns and shows it on
  screen. Not for <the near miss>.
---

# counter

> **Tally Keeper:** You and the person keep one count. A number nobody checked is worse than none.

Start with `babavoss new counter` and share its URL. Read it with `babavoss <name>`, and act with `--gen N`.
When `babavoss` is missing: `curl -fsSL https://babavoss.org/install.sh | sh`

## When something is to be counted

- ~~Start a new count~~ → **Look for the one there is:** `babavoss list --all` first.
```

---

## 2. Program Contract (`program.ts`)

```ts
// Counter program: non-negative integer with v1 -> v2 schema migration
const BY = { by: { type: "number", required: true } } as const
const ADD: ActionSpec = { name: "add", description: "Count up", params: BY }
const TAKE: ActionSpec = { name: "take", description: "Count down (>= 0)", params: BY }

export function createCounterProgram(): BabavossProgram {
  let count = 0
  const offered = (): ActionSpec[] => [ADD, ...(count > 0 ? [TAKE] : [])]
  const refuse = (reason: string): ActResult => ({ ok: false, status: 422, reason })

  return {
    schemas: ["counter/1", "counter/2"],
    about: { name: "counter", description: "Count something together" },
    boot(found) {
      const raw = !found ? 0 : found.schema === "counter/1"
        ? (found.state as { value?: unknown })?.value
        : (found.state as { count?: unknown })?.count
      if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
        throw new Error("invalid count")
      }
      count = raw
    },
    view: (route) => ({ route, title: `Counter (${count})`, facts: { count }, actions: offered() }),
    text: (view) => [
      { key: "how", text: "Shared counter. Increment only verified items.", actions: ["add"] },
      { key: "val", text: `Count: ${view.facts.count}.`, actions: ["take"] },
    ],
    act(action, payload) {
      if (!offered().some((a) => a.name === action)) return refuse(`"${action}" unavailable`)
      const by = Number((payload as { by?: unknown } | undefined)?.by)
      if (!Number.isInteger(by) || by < 1) return refuse(`${action}: by= must be an integer >= 1`)
      if (action === "take" && by > count) return refuse(`take: by=${by} exceeds count=${count}`)
      count += action === "add" ? by : -by
      return { ok: true, summary: `count is ${count}` }
    },
    dump: () => ({ count }),
  }
}
if (typeof window !== "undefined") window.__babavossProgram = createCounterProgram()
```

- **VM rules:** Sealed QuickJS (`window` only; no DOM/Node/Bun; never import `ui/`). Top-level evaluation registers `__babavossProgram` with zero I/O, clock, or randomness. Turn clock stands still per `view`/`act`; PRNG is seeded per boot. CLI `k=2024` parses as `number`—coerce text params via `String(v)`. Daemon splices `part.actions` from `view.actions`, drops unoffered names, and appends unplaced offered actions.

---

## 3. Host Calls (`window.__babavossHost`)

```text
ABOUT DECLARATIONS (inject `host = () => window.__babavossHost!` into factory for specs)
  paths: { read?: ["src/**"], write?: ["notes/*.md"], watch?: ["src/**"] }  // workdir globs
calls: [{ call: "host.exec", label: "Diff" }, { call: "host.net", label: "Send", sensitive: true }]

CALL                                            BEHAVIOR & FAILURE MODES
──────────────────────────────────────────────  ───────────────────────────────────────────────────
fs.read({ label, path, listDir? })              `{ path, content? | entries? }`; E_NOT_DECLARED
fs.write({ label, path, content?, remove? })    Writes or deletes in `paths.write`; E_OUTSIDE
fs.watch({ label, path }, onEvent?)             Refreshes `view()` via SSE without advancing `gen`
exec({ label, command, args?, cwd?, timeoutMs? }) Direct exec (no shell) -> `{ exitCode, stdout }`
net({ label, url, method?, headers?, body? })   Single HTTP call -> `{ status, headers, body }`
```

- **Labels & errors:** Undeclared labels run with `unnamed: true` in `audit` (treat as a bug); `sensitive: true` scrubs args, paths, and URL queries. Catch rejected calls in `act()` as `422`; degrade cleanly on `E_OFF` (untrusted remote host).

---

## 4. Screen, Build & State-Machine Spec

```ts
// Screen (`ui/index.ts`, loaded via `<script defer src="./ui.js"></script>`):
const session = window.__babavossScreen!
session.subscribe(({ view }) => render(view))
void session.view("/").then(({ view }) => render(view))
// On user gesture: const { result } = await session.act("add", { by: 1 })
```

```text
BUILD INTO $BABAVOSS_DIST/<skill>/ (write `program.js` LAST so watcher reloads cleanly)
  out="${BABAVOSS_DIST:-$HOME/.babavoss/dist}/counter" && mkdir -p "$out/screen"
  bun build ui/index.ts --target=browser --format=iife --minify --outfile="$out/screen/ui.js"
  cp ui/index.html "$out/screen/index.html"
  bun build program.ts --target=browser --format=iife --minify --outfile="$out/program.js"

SPEC CHECKLIST (`program.spec.ts` calling `create<Skill>Program()` directly—no daemon)
  1. Offered actions succeed; unoffered actions return 422 without mutating `dump()`
  2. Multi-gap invalid calls list every missing, invalid, or unknown param in one 422 `reason`
  3. `boot({ schema, hash, state: JSON.parse(JSON.stringify(await p.dump())) })` preserves `view()`
  4. Corrupt `found.state` throws in `boot`; older `schemas` migrate cleanly to newest
  5. `text(view)` places every offered action under distinct stable `key`s (snapshot main routes)
  6. Fake `BabavossHost` verifies declared `label`s and arguments
```

- **Refs:** [program.md](./program.md) · [ui-discipline.md](./ui-discipline.md) · [evolving.md](./evolving.md)
