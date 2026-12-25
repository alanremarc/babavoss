# Baba Voss — System Design (C4)

**Baba Voss** (`babavoss`) is a static binary and local daemon that hosts durable **sessions** of a skill's **program** in SQLite for humans and coding agents; the **Baba Voss Skill** is promptware teaching agents how to operate `babavoss` and author skill programs and screens.

---

## 1. C1 — System Context

```text
  ┌──────────────────┐                              ┌──────────────────────────┐
  │  Person          │  browser UI (zero LLM turns) │  1..N Coding Agents      │
  │  (Browser)       │◄────────────────────────────►│  (CLI / HTTP + Skill)    │
  └────────┬─────────┘     shared session state     └────────────┬─────────────┘
           │ http(s)://<host>/<session>                          │ `babavoss` CLI + SKILL.md
           ▼                                                     ▼
  ┌────────────────────────────────────────────────────────────────────────────┐
  │                                 Baba Voss                                  │
  └──────────────┬────────────────────────┬────────────────────────┬───────────┘
                 │ loads built dist       │ stores SQLite state    │ audited host.{fs,exec,net}
                 ▼                        ▼                        ▼
      ┌───────────────────────┐ ┌────────────────────┐   ┌──────────────────┐
      │ $BABAVOSS_DIST/<skill>│ │ ~/.babavoss/state/ │   │  Local Workdir   │
      │ (+ <skill>/dist/)     │ │ babavoss.db        │   │  & Machine I/O   │
      └───────────────────────┘ └────────────────────┘   └──────────────────┘
```

```text
Product + skill   `babavoss` is the binary and daemon; Baba Voss Skill is promptware for agents
Source vs dist    Skills track source and SKILL.md in git; builds output to $BABAVOSS_DIST
Managed state     Baba Voss stores sessions, snapshots, and events in SQLite, portable via JSON
1..N operators    Browser mutates live; agents read stateless --since diffs and write via --gen CAS
Host boundary     Local programs call audited host.{fs,exec,net} (disabled for untrusted hosts)
```

---

## 2. C2 — Containers

```text
Skill Repo (<skill>/)              Person (Browser)                    1..N Agents (Local / Remote)
  SKILL.md + TS/UI src               │                                   │
  │  (Bun / Node / Vite…)            ├─► Baba Voss HUD (/<name>, /-/...) ▼
  ▼                                  └─► Session Screen (UI + SSE)    ┌──────────────────────────┐
$BABAVOSS_DIST/<skill>/                    │                          │ `babavoss` CLI / curl    │
  program.js + screen/                     │ HTTP + SSE               └────────────┬─────────────┘
  │                                        └────────────┐        ┌─────────────────┘
  │ watched & loaded by daemon                          ▼        ▼  HTTP (--since N, --gen N, Bearer)
  │                                        ┌──────────────────────────────────────┐
  └───────────────────────────────────────►│   Baba Voss Daemon (127.0.0.1:7777)  │
                                           │    login service or ephemeral        │
                                           └─────────┬──────────────────┬─────────┘
                                                     │                  │
                                                     ▼                  ▼
                                        ┌─────────────────────┐  ┌──────────────────────────┐
                                        │  QuickJS Session VM │  │ babavoss.db (SQLite WAL) │
                                        │  1 VM per active id │  │ sessions, snapshots, logs│
                                        └──────────┬──────────┘  └──────────────────────────┘
                                                   │ window.__babavossHost (audited)
                                                   ▼
                                             OS Files / Subprocesses / HTTP
```

```text
SLICE                  OWNS
─────────────────────  ─────────────────────────────────────────────────────────────────────────
Sessions & Programs    Skill + schemas binding, SQLite state and snapshots, JSON export, program
Surfaces & Protocol    Daemon lifecycle, stateless --since diffs, --gen 409 CAS, HUD and screens
Host & Audit           host.{fs,exec,net}, turn-routed fs.watch, named calls, SQLite audit/FTS5
Code & Storage         $BABAVOSS_DIST and ~/.babavoss/ layout, SQLite tables, Layers 0–4 map
```

Deep dives:
- [Sessions & Programs](./design/sessions-and-programs.md)
- [Surfaces & Protocol](./design/surfaces-and-protocol.md)
- [Host & Audit](./design/host-and-audit.md)
- [Code & Storage](./design/code-and-storage.md)

---

## 3. Vocabulary

```text
HOST (1 per machine)
  Baba Voss         Static binary (`babavoss`) and daemon (`:7777`): DB, VMs, HUD, CLI, updater
  Baba Voss Skill   Promptware skill teaching agents how to operate `babavoss` and author programs
  babavoss.db       SQLite database (`~/.babavoss/state/babavoss.db`, WAL + JSON1 + FTS5)
  $BABAVOSS_DIST    Installed dist root (`~/.babavoss/dist/<skill>/`), with `<skill>/dist/` fallback
  HUD               Browser frame around Screen: strip, home (`⌘K`), `/-/audit`, `/-/settings`
  Place             A workdir as the HUD shows it: `repo`, plus `branch` when the repo has 2+ checkouts
  Strip             One HUD line above Screen saying what is open: Place / Program / Session
  Home              HUD overlay (`⌘K`) that finds, opens, starts, and deletes sessions; at `/` nothing is under it

SKILL (N per host)
  Skill             Directory with SKILL.md and source code defining a session's behavior
  Source            Logical skill URI (e.g. `github:owner/repo/skills/canvas`)
  Program           Compiled `program.js` registering `window.__babavossProgram`, keyed by `hash`
  Screen            Optional static browser UI (`screen/index.html`) connected via `__babavossScreen`
  Schema            Versioned state shape id (`"canvas/2"`); a program lists supported `schemas`

SESSION (M per skill)
  Session           Durable, rule-governed instance of a skill's program persisted in `babavoss.db`
  Address           Local `<name>` / `<sessionId>`, or remote `http(s)://<host>/<name>`
  Workdir           Optional local directory `host.fs` and `host.exec` resolve relative paths against
  State             Program-owned domain JSON in `sessions.state`, mutated only by the program
  Status            VM lifecycle state: `idle` (no VM) | `active` (VM loaded) | `error` (boot/dist fail)
  VM                Isolated QuickJS instance running one `active` session's `program.js`
  Boot              VM startup hook initializing, adopting, migrating, or refusing saved `state`
  Viewers           Count (>= 0) of live browser screens subscribed to a session
  Snapshot / Fork   Saved `{ schema, hash, state }` at `<gen>` (`snapshot`); cloned session (`fork`)
  Export / Import   JSON serialization of a session across machines or HTTP endpoints
  Delete / Restore  Delete hides a session and frees its name; restore brings it back within 7 days

TURN (K per session, ordered by gen)
  Gen               Monotonic integer count of committed mutations across act, reset, and undo
  View / Text       Pure route projection (`view`), formatted as keyed prose and actions (`text`)
  Action            Named mutation request validated by `act()` (`200` committed, `422` refused)
  Host call         Audited VM I/O call via `host.{fs,exec,net}`
```
