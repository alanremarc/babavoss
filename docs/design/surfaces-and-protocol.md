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
Baba Voss HUD   http(s)://<host>/<name>, /-/...               Floating bar, ⌘K launcher, audit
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
- **Addressing & lifecycle:** Locally `<name>` and `<sessionId>` resolve identically; remote sessions take `--host <url>` or `http(s)://<host>/<name>` (bare `<skill>` names fail on read/act with a pointer to existing sessions or `babavoss new <skill>`). `babavoss export <name>` / `babavoss import` serialize sessions as JSON; `babavoss rm <name>` deletes a session from `babavoss.db`.

---

## 3. Browser HUD & FTS5 Launcher (`Ctrl+K` / `⌘K`)

```text
ROUTES
  /               Landing palette across active workdirs and sessions
  /<name>         Active session screen + bottom-left bar (hideable, error indicator dot)
  /-/audit        SQLite-backed host call log, event timeline, and friction journal
  /-/settings     Daemon auto-start handle, appearance mode (system/light/dark), bar toggle

`Ctrl+K` / `⌘K` PALETTE (SQLite FTS5 search across names, titles, state JSON, and skills)
  1. Active sessions in current workdir   (previous session preselected for ⌘K -> Enter toggle)
  2. Idle sessions & compiled skills      ($BABAVOSS_DIST/<skill>/ + <skill>/dist/)
  3. Sibling git worktrees                (grouped by repository root, badged by branch)
  4. Full-text matches & workdir paths    (queries babavoss.db FTS5 index across all sessions)
```

- **Refs:** [sessions-and-programs.md](./sessions-and-programs.md) · [host-and-audit.md](./host-and-audit.md)
