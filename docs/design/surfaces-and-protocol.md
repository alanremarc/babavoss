[← System Design (C1/C2)](../DESIGN.md)

# Surfaces & Protocol (C3 / C4)

Daemon discovery, local and remote addressables, stateless 1..N agent concurrency, HTTP + SSE transport, and the browser HUD.

---

## 1. Daemon Lifecycle, Discovery & Remote Addressables

```text
`voss` CLI ──► `--host <url>` or `http(s)://<host>/...`? ──► Remote HTTP(S) + Authorization: Bearer <token>
           └─► local target?                             ──► probe ~/.voss/run/voss.json (GET /__api/ping)
                 ├── responds ──► use running daemon (127.0.0.1:7777 or $VOSS_PORT)
                 └── absent   ──► spawn detached `voss serve` & poll /__api/ping

DISCOVERY SCOPES
  `voss` (in `<workdir>`)         Sessions of `<workdir>` + babas in `<workdir>/.baba/` then `~/.baba/`
  `voss list --all` / `voss babas` All sessions and discovered babas across known workdirs on the machine
  `voss --host <url>`             Sessions and babas advertised by a remote `voss` host
  `voss https://<host>/<session>` Direct read/act against a remote session (zero local `.baba/` required)

SURFACE          ENDPOINT / TRANSPORT                          CAPABILITIES
───────────────  ────────────────────────────────────────────  ─────────────────────────────────────
Voss HUD         http(s)://<host>/<session>, /-/...            Strip, home (⌘K), audit, settings
Session Screen   /__screen/<id>/ (<iframe sandbox>) + SSE      Opaque-origin UI; no `host.*` access
`voss` CLI       HTTP(S) + SSE + Bearer token (local/remote)   Discovery, `--since` diffs, `--gen` CAS
Plain HTTP       GET /__api/sessions/<ref>/view (text/plain)   Self-prompting view and actions over HTTP
```

- **One daemon per data directory:** `voss serve` holds a lock on `~/.voss/run/voss.lock` while running. A second invocation waits for a stopping daemon, exits when one is active, and—as the login service—asks an ephemeral daemon to stop and takes over.
- **Machine-wide opening:** From any directory, an agent or person can inspect running sessions across the machine and open or start any local baba (passing `--workdir <dir>` when targeting another project's `.baba/`).
- **Remote-ready contract:** Because babas are self-prompting, remote `voss` hosts expose the exact same HTTP/SSE API, discovery endpoints, and plain-text views as localhost. Non-loopback bindings enforce Bearer auth and disable local `host.*` calls when untrusted.
- **Install, daemon & self-update:** `curl -fsSL https://babavoss.org/install.sh | sh` installs the static `voss` binary and registers the login service (`voss service install|remove|status` via `systemd` / `launchd`); `voss update` upgrades the binary in place and restarts the daemon. `/-/settings` exposes an auto-start install control when running ephemerally.

---

## 2. Stateless 1..N Concurrency, Diffs & Portability

```text
SCREEN (HTTP + SSE)                    VOSS DAEMON (voss.db)            AGENTS 1..N (Local / Remote)
───────────────────                    ─────────────────────            ────────────────────────────
GET /events (SSE) ───────────────────► view(route) @ gen 4
                                       stateless read ◄──────────────── voss kizi (full @ 4)
                                       ring diff(4)   ◄──────────────── voss kizi --since 4
POST /act (move, ...) ───────────────► CAS commit gen 4 -> 5
  ◄── SSE ViewChange (gen 5) ────────┼── wake SSE waiters ────────────► voss wait kizi --since 4
                                     │
                                     │   ifGen 4 != 5  ◄─────────────── voss kizi link --gen 4
                                     └── 409 + diff(4..5) ────────────► rejected + changes since 4
```

- **Stateless `--since N` ring cache:** The daemon caches recent `(gen, route)` views in memory per session to compute `--since N` diffs; if `gen N` is absent (after restart or eviction), it returns the full view at current `gen`.
- **Addressing & lifecycle:** Locally `<name>` and `<sessionId>` resolve identically; remote sessions take `--host <url>` or `http(s)://<host>/<name>`. Bare `<baba>` names fail on read/act with a pointer to existing sessions or `voss new <baba>`. `voss export <name>` / `voss import` serialize sessions as JSON across local and remote hosts; `voss rm <name>` deletes a session and `voss restore <name>` brings it back within 7 days.

---

## 3. Browser HUD

The HUD discovers and launches **babas** and displays open **sessions**.

```text
ROUTES
  /               Home, with nothing under it
  /<name>         Strip above the session's screen; each takes its own space
  /-/audit        SQLite-backed host call log, event timeline, and friction journal
  /-/settings     Daemon auto-start handle, appearance mode (system/light/dark), strip toggle

STRIP       ⌂  ▪ cl main / deploys / ◐ Slots and release                     ● 1 new   ⌕ ⌘K
            home  place     baba     session                            unseen work     home
              │     │         │         └─ the sessions of this place, and actions on this one
              │     │         └─ the babas of this place, each to start a session
              └─────┴─ the same baba in another place: opened, or started there when labelled so

HOME        ⌕ Find a place, baba, or session
            ▪ cl            4  │  ◐ Slots and release      deploys   2m    sessions of the place
              ▫ fix/login   1  │  ◑ Kizi                 orderscan   1h
            ▪ finance          │  (+ deploys)  (+ orderscan)               launchers of the place
  Keys      Ctrl+K / ⌘K open and close · ↑↓ choose · ←→ place · Enter open · Ctrl+Enter another session
            Delete close session · Shift+Delete delete it · Escape clear the field, then close home
```

- **One launcher:** Home is the only place listing everything. `⌘K` lays it over the active session (including from inside a screen's frame) with the search input focused; the address, strip, and underlying screen stay mounted.
- **Place, baba, and session are three attributes of a session, not a tree.** A session stores a `workdir` and a `baba` name; the HUD groups by them. Rows are the union of saved sessions and the babas a workdir resolves (`<workdir>/.baba/` + `~/.baba/`), so a session stays listed even if its baba or workdir disappears, and reports which.
- **Project vs user babas:** `BabaSummary.local` marks a baba resolved from `<workdir>/.baba/`; home lists project babas and babas already in use in that place first, followed by user-level `~/.baba/` babas.
- **Places listed:** Workdirs with sessions, main checkouts of their repositories, and the last selected place (`GET /__api/workdirs?include=<dir>`). Other worktrees fold under their repo; search matches them and accepts absolute paths.
- **Stable order:** Places by name (main checkout first), sessions by baba and age. Use never reorders lists. Home preselects the previous session so `⌘K` + `Enter` toggles between two.
- **Closed sessions:** `×` removes a session from active lists and counts; trash deletes it. Closed sessions sit behind a single `"N closed"` row per place; search finds them and opening one restores it to the list.
- **Search:** Queries match place, baba, name, and title together, plus FTS5 matches inside session state.
- **Unseen work:** Each browser tracks the last `gen` shown per session; newer sessions show a dot and count in the strip without stealing focus.
- **Visual identity:** Each repository has one hue (filled mark for main checkout or plain directory, outlined for linked worktree). Babas have names and `+` launchers, never icons; sessions have deterministic avatars derived from `sessionId` (stable across rename, distinct on fork).
- **VM status stays out of lists:** `idle` and `active` are hidden; only `error` surfaces in lists.

- **Refs:** [sessions-and-babas.md](./sessions-and-babas.md) · [host-and-audit.md](./host-and-audit.md)
