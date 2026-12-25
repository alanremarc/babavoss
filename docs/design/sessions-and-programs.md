[← System Design (C1/C2)](../DESIGN.md)

# Sessions & Programs (C3 / C4)

Logical skill binding, SQLite persistence, `schemas` migrations, JSON portability, and `window.__babavossProgram`.

---

## 1. Logical Binding, SQLite Row & Wire Portability

```text
babavoss.db -> `sessions` TABLE (~/.babavoss/state/babavoss.db)        PORTABLE WIRE JSON (export / import)
┌───────────────────────────────────────────────────────────────────┐  ┌──────────────────────────────────┐
│ METADATA COLUMNS (daemon-owned)                                   │  │ {                                │
│   session_id, name (unique), title                                │  │   "skill":  "canvas",            │
│   skill ("canvas"), source ("github:owner/repo/skills/canvas")    │  │   "source": "github:...",        │
│   schema ("canvas/2"), hash (program SHA-1), gen, updated_at      │─►│   "schema": "canvas/2",          │
│   workdir (optional local directory for host.fs / host.exec)      │◄─│   "title":  "Auth flow",         │
├───────────────────────────────────────────────────────────────────┤  │   "gen":    14,                  │
│ STATE COLUMN (`state` JSON — program-owned, indexed via FTS5)     │  │   "state":  { ... }              │
│   Mutated exclusively by program.boot() and program.act()         │  │ }                                │
└───────────────────────────────────────────────────────────────────┘  └──────────────────────────────────┘
```

- **Logical skill resolution:** A session stores `skill` and `schema` (resolved at wake from `$BABAVOSS_DIST/<skill>/` or `<skill>/dist/`); moving or deleting a workdir leaves saved sessions intact.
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
  1. Resolve  Locate <skill>/program.js in $BABAVOSS_DIST (else <skill>/dist/); check `schemas`
  2. Boot     Spawn sealed QuickJS VM with logged PRNG seed; call program.boot(found)
  3. Serve    Serialize view / text / act (+ fs.watch view refreshes); commit writes before ack
  4. Unload   Close fs.watch handles and terminate VM -> `idle`
```

- **Dist reload:** File updates in `$BABAVOSS_DIST/<skill>/` terminate the active VM, boot a fresh VM against `sessions.state`, and signal connected screens (`viewers`) to reload.

---

## 3. `schemas` Compatibility Handshake & Automatic Snapshots

```text
PROGRAM DECLARES: schemas: ["canvas/1", "canvas/2"]   (writes last: "canvas/2")

SAVED SESSION `schema`          DAEMON + BOOT RESULT
──────────────────────────────  ────────────────────────────────────────────────────────────────
null (brand-new or reset)       boot(null) initializes default state under "canvas/2"
"canvas/2" (current)            Matches `schemas` -> boot(found) validates and adopts state
"canvas/1" (older supported)    Matches `schemas` -> boot(found) migrates state to "canvas/2"
"canvas/3" (unlisted)           Rejected before VM boot -> status: `error` ("needs canvas/3")
boot(found) throws              Rejected -> status: `error`; `sessions.state` stays untouched

AUTOMATIC SNAPSHOTS (`snapshots` table, newest 10 kept per session)
  • Before `babavoss reset` clears state to null            ──► gen + 1
  • Before `babavoss undo [gen]` restores a snapshot        ──► gen + 1
  • Before first write when `schema` or program `hash` changes
```

- **Closing:** `close` unloads the VM and stamps `closed_at`. The session keeps its name, state, and snapshots, and agents use it as before; the HUD only takes it off its lists. Opening it in the HUD (`POST /__api/sessions/<ref>/open`) or a new `gen` clears the stamp, so that no change stays out of sight.
- **Deleting:** `DELETE` unloads the VM and stamps `deleted_at`, which hides the session from every list, search, and ref. Its id, state, and snapshots stay, and its name is free for others at once.
- **Restoring:** `restore` takes a session id or the name it had (the last deleted wins) and clears the stamp. When its old name is taken meanwhile, it gets a made-up one. The daemon erases a session with its snapshots 7 days after its deletion.
- **Forking:** `babavoss fork <name> [gen]` clones current state or snapshot `gen` into a new `sessions` row inside `babavoss.db` in one transaction.

---

## 4. Program Contract (`window.__babavossProgram`)

```ts
window.__babavossProgram = {
  schemas: readonly [string, ...string[]]     // supported schemas, newest last: ["canvas/1", "canvas/2"]
  about: {
    name: string                              // skill slug matching $BABAVOSS_DIST/<skill>/
    description: string                       // 1-line summary
    source?: string                           // logical URI, e.g. "github:owner/repo/skills/canvas"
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

// ONE VIEW, TWO PROJECTIONS
//   view(route) ──► { route, title, facts, actions, links? }  (pure; mutates nothing)
//     ├──► Screen UI consumes view.facts + view.actions via window.__babavossScreen
//     └──► Agent CLI / HTTP text consumes text(view) -> TextPart[] { key, text, actions? }
//
// ACT OUTCOMES
//   { ok: true, summary?, route? }        ──► 200: gen + 1, committed to babavoss.db before ack
//   { ok: false, status: 422, reason }    ──► 422: refused; state and gen unchanged
```

- **Type declarations:** `babavoss types` emits `babavoss.d.ts` for `window.__babavossProgram`, `window.__babavossHost`, and `window.__babavossScreen`.
- **Action truth:** Baba Voss splices `part.actions` directly from `view.actions`, drops unoffered names, and appends unplaced offered actions at the bottom.
- **Refs:** [code-and-storage.md](./code-and-storage.md) · [surfaces-and-protocol.md](./surfaces-and-protocol.md)
