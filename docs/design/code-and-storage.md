[← System Design (C1/C2)](../DESIGN.md)

# Code & Storage (C4)

On-disk layouts, `babavoss.db` SQLite tables, and hexagonal package map.

---

## 1. Skill Source, `$BABAVOSS_DIST` Bundles & `~/.babavoss/` Layout

```text
SKILL SOURCE (<skill>/)                          BABAVOSS DATA (~/.babavoss/ or $BABAVOSS_DATA)
├── SKILL.md       standalone promptware         ├── config/settings.json mode & bar visibility
├── babavoss.d.ts  optional (`babavoss types`)   ├── dist/<skill>/        (default $BABAVOSS_DIST)
├── package.json   optional (React/Tailwind…)    │   ├── program.js       compiled __babavossProgram
├── program.ts     TypeScript / JS source        │   └── screen/          optional index.html + UI
├── ui/            optional UI source            ├── state/babavoss.db    SQLite database (WAL mode)
├── avatar.svg     optional static mark          │   ├── sessions         metadata + JSON1 state
└── dist/          optional pre-built fallback   │   ├── snapshots        newest 10 per session
DIST RESOLUTION ORDER FOR `<skill>`              │   ├── events           views, acts, calls, vm
  1. $BABAVOSS_DIST/<skill>/ (~/.babavoss/dist/) │   ├── journals         repo-scoped friction notes
  2. <skill>/dist/           (workdir / global)  │   └── sessions_fts     FTS5 over name/title/
                                                 │                        skill/workdir/state
                                                 └── run/babavoss.{json,log,lock}
```

- **Build boundary:** Any JS toolchain compiles `<skill>/` into `$BABAVOSS_DIST/<skill>/`; the daemon loads only built `program.js` and `screen/` assets.

---

## 2. C4 Hexagonal Package Architecture

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ SKILLS & TESTS   skills/babavoss/ · examples/canvas/ · site/ · scripts/ · tests/             │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ COMPOSITION      host/cmd/babavoss/ (main.go, wire.go, daemon_unix.go)                       │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ ADAPTERS         inbound:  host/internal/adapters/inbound/{httpapi,cli}/                     │
│                  outbound: host/internal/adapters/outbound/{sqlite,quickjs,hostio,           │
│                            skilldist,gitrepo,service,updater}/   (CGO_ENABLED=0)             │
│                  hud:      hud/{contracts -> core -> adapters,ui -> views}                   │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ APPLICATION      host/internal/app/ (session engine, view-ring, CAS, snapshots)              │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ DOMAIN & PORTS   host/internal/domain/ · host/internal/ports/ (`babavoss.d.ts`)              │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Transport boundaries:** `cli/` communicates with `httpapi/` over HTTP + SSE + Bearer token; `app/` drives QuickJS via the `VMRunner` port; browser screens connect to `httpapi/` over HTTP + SSE via `window.__babavossScreen`.
- **Refs:** [AGENTS.md](../../AGENTS.md) · [sessions-and-programs.md](./sessions-and-programs.md)
