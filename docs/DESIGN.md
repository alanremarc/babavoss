# Baba Voss — System Design (C4)

**Baba Voss** is a local-first, remote-aware runtime made of two parts: **`voss`** (a static Go binary, local daemon, and browser HUD) and **`babas`** (100% self-prompting programs with optional browser screens). **Skills** (`SKILL.md` + references) are a completely parallel, pure-promptware layer; `voss` never reads or requires a skill to run a baba.

---

## 1. C1 — System Context

```text
  ┌──────────────────┐                              ┌───────────────────────────────────┐
  │  Person          │  browser UI (zero LLM turns) │  1..N Coding Agents               │
  │  (Browser)       │◄────────────────────────────►│  (`voss` CLI / HTTP; local/remote)│
  └────────┬─────────┘    shared session state      └────────────────┬──────────────────┘
           │ http(s)://<host>/<session>                              │ `voss` CLI + self-prompting views
           ▼                                                         ▼
  ┌─────────────────────────────────────────────────────────────────────────────────────┐
  │                                  Voss (`voss`)                                      │
  └──────────────┬────────────────────────┬────────────────────────┬────────────────────┘
                 │ loads built babas      │ stores SQLite state    │ audited host.{fs,exec,net}
                 ▼                        ▼                        ▼
   ┌───────────────────────────┐ ┌────────────────────┐   ┌────────────────────┐
   │ <workdir>/.baba/<baba>/   │ │ ~/.voss/state/     │   │  Local Workdir     │
   │ ~/.baba/<baba>/           │ │ voss.db            │   │  & Machine I/O     │
   └───────────────────────────┘ └────────────────────┘   └────────────────────┘
```

```text
Two primitives    `baba` is a self-prompting program; `voss` hosts baba sessions (`voss` CLI + daemon + HUD)
Parallel skills   Skills are pure promptware (`SKILL.md`); discovery (HUD, `voss` skill, AGENTS.md, hooks) stays outside `voss`
Built dist only   `voss` loads built `program.js` (+ optional `screen/`) from `.baba/<baba>/` and enforces no source layout
Self-prompting    Every baba projects state, craft, actions, and read-only guide routes via `text(view)`
Managed state     `voss` stores baba sessions, snapshots, and audit logs in SQLite (`~/.voss/state/voss.db`), portable via JSON
1..N operators    Browser mutates live; local and remote agents read stateless `--since` diffs and write via `--gen` CAS
Host boundary     Local babas call audited `host.{fs,exec,net}` (disabled with `E_OFF` on untrusted/remote hosts)
```

---

## 2. C2 — Containers

```text
Baba Bundles (.baba/)                Person (Browser)                    1..N Agents (Local / Remote)
  <workdir>/.baba/<baba>/              │                                   │
  ~/.baba/<baba>/                      ├─► Voss HUD (/<session>, /-/...)   ▼
    program.js + screen/               └─► Session Screen (UI + SSE)     ┌───────────────────────────┐
  │                                          │                           │ `voss` CLI / plain HTTP   │
  │ watched & loaded by daemon               │ HTTP + SSE                └────────────┬──────────────┘
  │ (project shadows user)                   └────────────┐        ┌──────────────────┘
  │                                                       ▼        ▼  HTTP(S) (--since N, --gen N, Bearer)
  │                                        ┌────────────────────────────────────────┐
  └───────────────────────────────────────►│     Voss Daemon (127.0.0.1:7777)       │
                                           │   login service, ephemeral, or remote  │
                                           └──────────┬──────────────────┬──────────┘
                                                      │                  │
                                                      ▼                  ▼
                                         ┌─────────────────────┐  ┌───────────────────────────┐
                                         │  QuickJS Session VM │  │ voss.db (SQLite WAL)      │
                                         │  1 VM per active id │  │ sessions, snapshots, logs │
                                         └──────────┬──────────┘  └───────────────────────────┘
                                                    │ window.__vossHost (audited)
                                                    ▼
                                              OS Files / Subprocesses / HTTP
```

```text
SLICE                 OWNS
────────────────────  ──────────────────────────────────────────────────────────────────────────
Sessions & Babas      `.baba/` resolution, schema binding, SQLite state, snapshots, baba contract
Surfaces & Protocol   Daemon lifecycle, local/remote addressables, `--since` diffs, `--gen` CAS, HUD
Host & Audit          `host.{fs,exec,net}`, turn-routed `fs.watch`, named calls, SQLite audit/FTS5
Code & Storage        `<workdir>/.baba/`, `~/.baba/`, `~/.voss/` layout, SQLite tables, Rings 0–4
```

Deep dives:
- [Sessions & Babas](./design/sessions-and-babas.md)
- [Surfaces & Protocol](./design/surfaces-and-protocol.md)
- [Host & Audit](./design/host-and-audit.md)
- [Code & Storage](./design/code-and-storage.md)

---

## 3. Vocabulary

```text
HOST (1 per machine or remote endpoint)
  Baba Voss         The system: `voss` (host, CLI, daemon, HUD) + `babas` (self-prompting programs)
  Voss (`voss`)     Static binary and daemon (`:7777`): `voss.db`, VMs, HUD, CLI, updater
  Voss Skill        Pure promptware skill (`skills/voss/`) teaching agents `voss` CLI and session manners
  `voss.db`         SQLite database (`~/.voss/state/voss.db`, WAL + JSON1 + FTS5)
  `.baba/`          Flat baba directories: `<workdir>/.baba/<baba>/` (project) and `~/.baba/<baba>/` (user)
  HUD               Browser frame around Screen: strip, home (`⌘K`), `/-/audit`, `/-/settings`
  Place             A workdir as the HUD shows it: `repo`, plus `branch` when the repo has 2+ checkouts
  Strip             One HUD line above Screen saying what is open: Place / Baba / Session
  Home              HUD overlay (`⌘K`) that finds, opens, starts, closes, and deletes sessions; at `/` nothing is under it

BABA (N per project / user)
  Baba              Self-contained, self-prompting program bundle (`program.js` + optional `screen/`) in `.baba/<baba>/`, keyed by `hash`
  Screen            Optional static browser UI (`screen/index.html`) connected via `window.__vossScreen`
  Schema            Versioned state shape id (`"canvas/2"`); a baba lists supported `schemas`
  Source            Optional logical URI (e.g. `github:owner/repo/.baba/canvas`) for provenance/install
  Skill             Parallel pure-promptware unit (`SKILL.md` + references); independent of `voss` and babas

SESSION (M per baba)
  Baba Session      Durable, hydrated instance of a baba with state persisted in `voss.db` (short: Session)
  Address           Local `<name>` / `<sessionId>`, or remote `http(s)://<host>/<name>` (`--host <url>`)
  Workdir           Optional local directory used for `.baba/` resolution and `host.fs` / `host.exec` paths
  State             Baba-owned domain JSON in `sessions.state`, mutated only by `boot()` and `act()`
  Status            VM lifecycle state: `idle` (no VM) | `active` (VM loaded) | `error` (boot/bundle fail)
  VM                Isolated QuickJS instance running one `active` session's `program.js`
  Boot              VM startup hook initializing, adopting, migrating, or refusing saved `state`
  Viewers           Count (>= 0) of live browser screens subscribed to a session
  Snapshot / Fork   Saved `{ schema, hash, state }` at `<gen>` (`snapshot`); cloned session (`fork`)
  Export / Import   JSON serialization of a session across machines or remote `voss` hosts
  Close / Delete    Close unloads the VM and hides from HUD lists; delete hides everywhere and frees name (7-day restore)

TURN (K per session, ordered by gen)
  Gen               Monotonic integer count of committed mutations across `act`, `reset`, and `undo`
  View / Text       Pure route projection (`view`), formatted as self-prompting keyed prose and actions (`text`)
  Action            Named mutation request validated by `act()` (`200` committed, `422` refused)
  Host call         Audited VM I/O call via `host.{fs,exec,net}`
```
