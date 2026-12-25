[← System Design (C1/C2)](../DESIGN.md)

# Surfaces & Protocol (C3 / C4)

Daemon discovery, stateless 1..N agent concurrency, HTTP + SSE transport, and the browser HUD.

---

## 1. Daemon Lifecycle & Local / Network Surfaces

```text
`babavoss` CLI ──► `--host <url>` or URL target? ──► HTTP(S) + Authorization: Bearer <token>
               └─► local target?                 ──► probe run/babavoss.json (GET /__api/ping)
                     ├── responds ──► use running daemon (127.0.0.1:7777 or $BABAVOSS_PORT)
                     └── absent   ──► spawn detached `babavoss serve` & poll /__api/ping

SURFACE         ENDPOINT / TRANSPORT                          CAPABILITIES
──────────────  ────────────────────────────────────────────  ─────────────────────────────────────
Baba Voss HUD   http(s)://<host>/<name>, /-/...               Strip, home (⌘K), audit
Session Screen  /__screen/<id>/ (<iframe sandbox>) + SSE      Opaque-origin UI; no host.* access
`babavoss` CLI  HTTP + SSE + Bearer token (local or remote)   Stateless --since diffs, --gen N CAS
Plain HTTP      GET /__api/sessions/<name>/view (text/plain)  Plain-text view and actions over HTTP
```

- **One daemon per data directory:** `babavoss serve` holds a lock on `run/babavoss.lock` for as long as it runs. A second one waits for a daemon that is stopping, exits when one is running, and, as the login service, asks an ephemeral one to stop and takes over from it.
- **Install, daemon & self-update:** `curl -fsSL https://babavoss.org/install.sh | sh` installs the static `babavoss` binary and registers the login service (`babavoss service install|remove|status` via `systemd` / `launchd`); `babavoss update` upgrades the binary in place and restarts the daemon. `/-/settings` in the HUD exposes an auto-start install control when running ephemerally.

---

## 2. Stateless 1..N Concurrency, Diffs & Portability

```text
SCREEN (HTTP + SSE)                    BABA VOSS (babavoss.db)          AGENTS 1..N (CLI / HTTP)
───────────────────                    ───────────────────────          ────────────────────────
GET /events (SSE) ───────────────────► view(route) @ gen 4
                                       stateless read ◄──────────────── babavoss kizi (full @ 4)
                                       ring diff(4)   ◄──────────────── babavoss kizi --since 4
POST /act (move, ...) ───────────────► CAS commit gen 4 -> 5
  ◄── SSE ViewChange (gen 5) ────────┼── wake SSE waiters ────────────► babavoss wait kizi --since 4
                                     │
                                     │   ifGen 4 != 5  ◄─────────────── babavoss kizi link --gen 4
                                     └── 409 + diff(4..5) ────────────► rejected + changes since 4
```

- **Stateless `--since N` ring cache:** The daemon caches recent `(gen, route)` views in memory per session to compute `--since N` diffs; if `gen N` is not in the ring (e.g. after daemon restart or eviction), the daemon returns the full view at current `gen`.
- **Addressing & lifecycle:** Locally `<name>` and `<sessionId>` resolve identically; remote sessions take `--host <url>` or `http(s)://<host>/<name>` (bare `<skill>` names fail on read/act with a pointer to existing sessions or `babavoss new <skill>`). `babavoss export <name>` / `babavoss import` serialize sessions as JSON; `babavoss rm <name>` deletes a session, and `babavoss restore <name>` brings it back (`DELETE /__api/sessions/<ref>`, `POST /__api/sessions/<ref>/restore`).

---

## 3. Browser HUD

The HUD launches programs and shows which one is open. It knows sessions, workdirs, and built programs, and nothing of a skill's promptware: skill folders are the default way to discover programs, so the HUD says "program", never "skill".

```text
ROUTES
  /               Home, with nothing under it
  /<name>         Strip above the session's screen; each takes its own space
  /-/audit        SQLite-backed host call log, event timeline, and friction journal
  /-/settings     Daemon auto-start handle, appearance mode (system/light/dark), strip toggle

STRIP       ⌂  ▪ cl main / deploys / ◐ Slots and release                     ● 1 new   ⌕ ⌘K
            home  place    program   session                            unseen work     home
              │     │         │         └─ the sessions of this place, and every action on this one
              │     │         └─ the programs of this place, each to start a session
              └─────┴─ the same program in another place: opened, or started there when labelled so

HOME        ⌕ Find a place, program, or session
            ▪ cl            4  │  ◐ Slots and release      deploys   2m    sessions of the place
              ▫ fix/login   1  │  ◑ Kizi                 orderscan   1h
            ▪ finance          │  (+ deploys)  (+ orderscan)             launchers of the place
  Keys      Ctrl+K / ⌘K open and close · ↑↓ choose · ←→ place · Enter open · Ctrl+Enter another session
            Delete close session · Shift+Delete delete it · Escape clear the field, then close home
```

- **One launcher:** home is the only place that lists everything. `⌘K` lays it over what is in view, also from inside a screen's frame, with the field ready to type in. The address, the strip, and the screen under it stay as they are, so closing it changes nothing.
- **Place, program, and session are three attributes of a session, not a tree.** A session stores a workdir and a skill name; the HUD groups by them. Rows are the union of saved sessions and the programs a workdir can run, so a session stays listed when its program or its directory is gone, and says which.
- **A place says where a session works, not which build runs.** Every place runs the build that dist resolution finds (`$BABAVOSS_DIST` first). `SkillSummary.local` marks a program whose skill folder the workdir has; home offers those and the ones in use first, and the others apart.
- **Which places are listed:** workdirs with sessions, the main checkout of their repositories, and the one the person last chose (`GET /__api/workdirs?include=<dir>`). Other worktrees fold into one line per repository; search finds them, and takes an absolute path.
- **Stable order:** places by name with the main checkout first, sessions by program and age. Use never reorders them. Home preselects the previous session, so `⌘K` then `Enter` toggles between two.
- **Closed sessions:** `×` takes a session off every list and count, and the trash deletes it. A place keeps its closed sessions behind one line at the end; search finds them, and opening one puts it back.
- **Search:** typed words match place, program, name, and title at once, and the daemon's FTS5 index adds matches in session state.
- **Unseen work:** each browser remembers the `gen` it last showed of a session. A session that moved past it, or was made elsewhere, gets a dot and counts in the strip. The HUD never changes the view by itself.
- **Marks:** a repository has one hue; a filled mark is a main checkout or plain directory, an outlined one a linked worktree. The name always stands beside it.
- **A session is an avatar and a title; a program is a launcher.** A program has a name and no icon: its launcher is the name behind a plus, and starts a session. The avatar is a shape on a coloured disc that follows from the `sessionId`: a rename keeps it, a fork gets its own.
- **VM status stays out of lists:** `idle` and `active` differ in nothing a person acts on. Only a session that cannot run says so.

- **Refs:** [sessions-and-programs.md](./sessions-and-programs.md) · [host-and-audit.md](./host-and-audit.md)
