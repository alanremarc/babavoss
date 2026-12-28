[← System Design (C1/C2)](../DESIGN.md)

# Sessions & Babas (C3 / C4)

Logical baba binding, `.baba/` resolution, SQLite persistence, `schemas` migrations, JSON portability, and `window.__vossBaba`.

---

## 1. Logical Binding, SQLite Row & Wire Portability

```text
voss.db -> `sessions` TABLE (~/.voss/state/voss.db)                   PORTABLE WIRE JSON (export / import)
┌───────────────────────────────────────────────────────────────────┐  ┌──────────────────────────────────┐
│ METADATA COLUMNS (daemon-owned)                                   │  │ {                                │
│   session_id, name (unique), title                                │  │   "baba":   "canvas",            │
│   baba ("canvas"), source ("github:owner/repo/.baba/canvas")      │  │   "source": "github:...",        │
│   schema ("canvas/2"), hash (bundle SHA-1), gen, updated_at       │─►│   "schema": "canvas/2",          │
│   workdir (optional local directory for `.baba/` & host I/O)      │◄─│   "title":  "Auth flow",         │
├───────────────────────────────────────────────────────────────────┤  │   "gen":    14,                  │
│ STATE COLUMN (`state` JSON — baba-owned, indexed via FTS5)        │  │   "state":  { ... }              │
│   Mutated exclusively by baba.boot() and baba.act()               │  │ }                                │
└───────────────────────────────────────────────────────────────────┘  └──────────────────────────────────┘
```

- **Logical baba resolution:** A session stores `baba` and `schema`, never a hardcoded `program.js` path. At wake, `voss` resolves `<workdir>/.baba/<baba>/program.js` first (when `workdir` is set), then `~/.baba/<baba>/program.js`. Project babas shadow user babas of the same name; two repos can each define `.baba/deploys/` without colliding. Moving or deleting a workdir leaves saved sessions intact.
- **Built dist only:** `voss` reads only `program.js` and optional `screen/` inside `.baba/<baba>/`. Source files may live alongside them (for example in `src/`) or elsewhere; `voss` never compiles and enforces no source layout.
- **ACID commits:** Every accepted mutation updates `sessions`, appends to `events`, and rotates `snapshots` in a single SQLite transaction.

---

## 2. VM Lifecycle & Viewer Count

```text
          wake (read / act / open)
[idle] ─────────────────────────────► [active]   (viewers: 0..N connected browser screens)
  ▲                                      │
  └──────────────────────────────────────┘
     close / daemon stop / 15m idle (no streams)

  * Missing bundle, unsupported `schema`, or boot() throw ──► [error] (`sessions.state` untouched)

VM PHASES (1 QuickJS VM per active session; daemon holds exclusive WAL write ownership on DB)
  1. Resolve  Locate `program.js` in `<workdir>/.baba/<baba>/` else `~/.baba/<baba>/`; check `schemas`
  2. Boot     Spawn sealed QuickJS VM with logged PRNG seed; call `boot(found)`
  3. Serve    Serialize `view` / `text` / `act` (+ `fs.watch` view refreshes); commit writes before ack
  4. Unload   Close `fs.watch` handles and terminate VM -> `idle`
```

- **Bundle reload:** File updates to `<root>/.baba/<baba>/program.js` or `screen/` terminate active VMs running that bundle, boot a fresh VM against `sessions.state`, and signal connected screens (`viewers`) to reload.

---

## 3. `schemas` Compatibility Handshake & Lifecycle Operations

```text
BABA DECLARES: schemas: ["canvas/1", "canvas/2"]   (writes last: "canvas/2")

SAVED SESSION `schema`          DAEMON + BOOT RESULT
──────────────────────────────  ────────────────────────────────────────────────────────────────
null (brand-new or reset)       boot(null) initializes default state under "canvas/2"
"canvas/2" (current)            Matches `schemas` -> boot(found) validates and adopts state
"canvas/1" (older supported)    Matches `schemas` -> boot(found) migrates state to "canvas/2"
"canvas/3" (unlisted)           Rejected before VM boot -> status: `error` ("needs canvas/3")
boot(found) throws              Rejected -> status: `error`; `sessions.state` stays untouched

AUTOMATIC SNAPSHOTS (`snapshots` table, newest 10 kept per session)
  • Before `voss reset` clears state to null              ──► gen + 1
  • Before `voss undo [gen]` restores a snapshot          ──► gen + 1
  • Before first write when `schema` or bundle `hash` changes
```

- **Closing:** `close` unloads the VM and stamps `closed_at`. The session keeps its name, state, and snapshots, and agents use it as before; the HUD takes it off active lists. Opening it in the HUD (`POST /__api/sessions/<ref>/open`) or any new `gen` clears the stamp so changes never stay hidden.
- **Deleting:** `DELETE` unloads the VM and stamps `deleted_at`, hiding the session from lists, search, and refs while freeing its name immediately.
- **Restoring:** `restore` accepts a session id or prior name (most recently deleted wins) and clears the stamp, assigning a generated name if the old name is taken. Deleted sessions and snapshots are purged after 7 days.
- **Forking:** `voss fork <name> [gen]` clones current state or snapshot `gen` into a new `sessions` row in one transaction.

---

## 4. Self-Prompting Baba Contract (`window.__vossBaba`)

```ts
window.__vossBaba = {
  schemas: readonly [string, ...string[]]     // supported schemas, newest last: ["canvas/1", "canvas/2"]
  about: {
    name: string                              // baba slug matching `.baba/<baba>/`
    description: string                       // 1-line discovery summary shown by `voss` and HUD
    source?: string                           // optional logical URI (e.g. "github:owner/repo/.baba/canvas")
    version?: string                          // optional semver (daemon tracks SHA-1 `hash`)
    paths?: { read?: string[], write?: string[], watch?: string[] }
    calls?: { call: HostCallName, label: string, sensitive?: boolean }[]
  }
  boot(found: { schema: string, hash: string, state: unknown } | null): void | Promise<void>
  view(route: string): SessionView | Promise<SessionView>
  text?(view: SessionView): readonly TextPart[] | Promise<readonly TextPart[]>
  act(action: string, payload?: unknown, ctx?: { route?: string }): ActResult | Promise<ActResult>
  dump(): unknown | Promise<unknown>
}

// ONE VIEW, TWO PROJECTIONS (self-prompting; zero external SKILL.md dependency)
//   view(route) ──► { route, title, facts, actions, links? }  (pure; mutates nothing)
//     ├──► Screen UI consumes view.facts + view.actions via window.__vossScreen
//     └──► Agent CLI / HTTP text consumes text(view) -> TextPart[] { key, text, actions? }
//          • Static `how` parts hold stance and operational rules (skipped by `--since` diffs)
//          • Read-only sub-routes (e.g. `/guide/...`) linked via `view.links` hold deeper reference craft
//
// ACT OUTCOMES
//   { ok: true, summary?, route? }        ──► 200: gen + 1, committed to voss.db before ack
//   { ok: false, status: 422, reason }    ──► 422: refused; state and gen unchanged
```

- **Type declarations:** `voss types` emits `voss.d.ts` for `window.__vossBaba`, `window.__vossHost`, and `window.__vossScreen`.
- **Action truth:** `voss` splices `part.actions` directly from `view.actions`, drops unoffered names, and appends unplaced offered actions at the bottom.
- **Refs:** [code-and-storage.md](./code-and-storage.md) · [surfaces-and-protocol.md](./surfaces-and-protocol.md)
