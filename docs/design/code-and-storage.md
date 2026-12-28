[← System Design (C1/C2)](../DESIGN.md)

# Code & Storage (C4)

On-disk `.baba/` and `~/.voss/` layouts, `voss.db` SQLite tables, and hexagonal package map.

---

## 1. `.baba/` Bundles & `~/.voss/` Daemon Data

```text
BABA ROOTS (flat built bundles; source optional)     VOSS DATA (~/.voss/ or $VOSS_DATA)
  <workdir>/.baba/<baba>/  (project, takes priority) ├── config/{settings.json, token}
  ~/.baba/<baba>/          (user, or $VOSS_BABA_DIR) │
    ├── program.js         compiled __vossBaba       ├── state/voss.db       SQLite database (WAL mode)
    ├── screen/            optional index.html + UI  │   ├── sessions        metadata + JSON1 state
    └── src/               optional, ignored by voss │   ├── snapshots       newest 10 per session
                                                     │   ├── events          views, acts, calls, vm
BABA RESOLUTION ORDER FOR `<baba>`                   │   ├── journals        workdir-scoped friction notes
  1. <workdir>/.baba/<baba>/  (when workdir is set)  │   └── sessions_fts    FTS5 over name/title/
  2. ~/.baba/<baba>/          (user-level fallback)  │                       baba/workdir/state
                                                     └── run/voss.{json,log,lock}
PARALLEL SKILLS (decoupled pure promptware)
  <workdir>/.agents/skills/<skill>/  (or ~/.agents/skills/)
    ├── SKILL.md           structured promptware
    └── references/        freeform docs + scripts
```

- **Build boundary:** Any JS toolchain compiles baba source (whether inside `.baba/<baba>/src/` or elsewhere) into `<root>/.baba/<baba>/program.js` and optional `screen/`. `voss` never compiles and reads only built bundle files.

---

## 2. C4 Hexagonal Package Architecture

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ BABAS, SKILLS & TESTS  examples/canvas/ · .baba/ · skills/ · scripts/ · tests/               │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ COMPOSITION            host/cmd/voss/ (main.go, wire.go, daemon_unix.go)                     │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ ADAPTERS               inbound:  host/internal/adapters/inbound/{httpapi,cli}/               │
│                        outbound: host/internal/adapters/outbound/{sqlite,quickjs,hostio,     │
│                                  babadist,gitrepo,service,updater}/   (CGO_ENABLED=0)        │
│                        hud:      hud/{contracts -> core -> adapters,ui -> views}             │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ APPLICATION            host/internal/app/ (session engine, view-ring, CAS, snapshots)        │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ DOMAIN & PORTS         host/internal/domain/ · host/internal/ports/ (`voss.d.ts`)            │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Transport boundaries:** `cli/` talks to `httpapi/` over HTTP(S) + SSE + Bearer token (local or remote); `app/` drives QuickJS via the `VMRunner` port; browser screens connect to `httpapi/` over HTTP(S) + SSE via `window.__vossScreen`.
- **Refs:** [AGENTS.md](../../AGENTS.md) · [sessions-and-babas.md](./sessions-and-babas.md)
