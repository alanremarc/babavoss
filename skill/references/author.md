# Authoring Baba Voss Surfaces

Baba Voss runs as a **narrow sidekick pane** beside the harness chat (`420px–760px` typical, wider when docked). Every surface is **two dual interfaces over one shared artifact**:
- **For the person (the UI):** a calm, high-signal lens to inspect, steer, and directly manipulate what is awkward in chat.
- **For the operating agent (the surface API):** a steering & execution instrument whose views, `detail()` boundaries, and offered handles shape the agent's next plausible action with minimal round-trips.

Always author surfaces in three phases: **Brief → Composition & Action Table → Implement & Verify**.

---

## Phase 0 — The 6-Input Surface Brief (Before Scaffolding)

Resolve these six inputs from the request and repository (ask 1–2 concise questions only if an unresolved choice would materially change the layout or source of truth):

1. **Intent & Why-Not-Chat:** What specific visual, spatial, comparative, or iterative task is awkward in linear chat? *(If plain chat or a file edit is cleaner, do not build a surface.)*
2. **Focal Object & Cardinality:** What single artifact did the person come to inspect or steer, and what is its shape?
   - **Singleton** (1 report, diff, proposal, preview) · **Flat feed** (`N` runs/checks/drafts) · **Hierarchy** (`N` nested/grouped items) · **Matrix** (`N × M` comparable columns) · **Spatial / Relational** (pan/zoom canvas or node graph).
3. **Source of Truth:** **World-backed** (repo files, git, DB, external process — watched via a `session` command and written back without echo loops) vs. **Session-owned** (drafts, explorations, generated variants).
4. **Human Loop (Direct Manipulation):** The *few* controls the person actually wants to touch with mouse/keyboard (scrub a parameter, toggle a lens, sort a table, click a node, copy a URI to paste into chat, confirm a delete). Everything else stays off the screen.
5. **Agent Loop (Operating Efficiency):** How an operating agent populates, updates in bulk, inspects, and verifies the artifact — plus what **browser/world truth** the agent lacks unless the surface reports it back (e.g., WebGL/JS compile errors with line numbers, viewport dimensions, render status).
6. **State Invariants:** Which actions are valid only in specific states (so omitting a handle enforces the rule and steers the agent's next plausible move).

---

## Phase 1 — Composition & Action Table

### Standing UI & Interaction Preferences
- **75–85% focal artifact:** No marketing pages, no bloated CRUD dashboards, and **no chat/handoff ceremony** (never add *"Submit for review"* or *"Send to agent"* buttons — discussion lives in chat, anchored by 2-click `<Header.Copy />` URIs).
- **Sidekick responsiveness:** Sidebars collapse to overlay drawers below `640px`; dual panes switch to icon segments (`Content.Split`); secondary table columns hide below `640px` (`priority="secondary"`). Never stack cramped columns vertically.
- **Minimal hairline craft:** 3 planes (`bg-background`, recessed `bg-sidebar`/`bg-foreground/[0.04]`, floating `bg-popover`), 1px hairlines, zero nested card boxes, compact `<Button variant="ghost" size="icon-sm" tip="…">`, `useShell().confirm(...)` for confirmations.
- **Commit-on-release:** Continuous controls (`Slider`, `Sidebar.Scrub`, inline text) preview at 60fps via `onChange`/`onValueChange` and commit **once** via `onCommit`/`onValueCommit` so drags never churn `--gen`.
- **Inspector ports on custom widgets:** Every custom widget that clicks into a layout slot should declare `useInspector({ id, name, slot, summary, facts, handles, controls, element }, onControl)` from `babavoss/kit/index.ts`. While mounted, it renders one concise summary card in the Shell's Edit Mode sidebar and cleans up automatically on unmount.

### Deterministic Layout Selection Matrix

| Input signal | Level 1 `Frame.*` | Level 2 `Sidebar.*` / Panel | Level 2 `Content.*` |
|---|---|---|---|
| Spatial / pan-zoom / graph / 2D–3D canvas | **`Frame.Canvas`** (`id`) | `Sidebar.Section` + `Field` + `Scrub` (inspector) or `Sidebar.Tree` | **`Content.Stage`** + `Toolbar.Floating` |
| Singleton artifact or flat list → detail drill-down | **`Frame.Sheet`** | *(none)* | **`Content.Prose`**, **`Content.List`**, **`Content.Table`**, or **`Content.Split`** |
| Multi-item collection needing 1-click switching | **`Frame.Split`** (`id`, `side={useConventions().side}`) | **`Sidebar.Tree`** (real hierarchy) or **`Sidebar.List`** (flat feed) | **`Content.Prose`**, **`Content.Stage`**, **`Content.Split`**, **`Content.Table`**, or **`Content.Grid`** |
| Single artifact + parameter/property tuning | **`Frame.Split`** (`id`, `side="right"`) | **`Sidebar.Section` + `Field` + `Scrub`** | **`Content.Stage`** or **`Content.Prose`** |
| Synchronized dual view (code + preview, diff) | *(inside Split or Sheet)* | — | **`Content.Split`** |
| Multi-column structured records (metrics, rows) | *(inside Split or Sheet)* | — | **`Content.Table`** (`priority="secondary"` for 420px collapse) |
| Visual variant / thumbnail comparison | *(inside Split or Sheet)* | — | **`Content.Grid`** |

Read [layouts.md](layouts.md) for every layout's **Good at**, **Bad at**, and **Contract**.

### State Placement (4-Tier Rule)
- **Both person and agent must see it** → surface model (`useLive()` + `call()`; `call()` auto-toasts refusals by default, pass `{ quiet: true }` to opt out).
- **One addressable place or object** → `route` (`useTab().route`, `navigate()`, `matchRoute(route, "/items/:id")`).
- **The person's layout habit** → `usePref("my-surface.key", defaultValue)` (persisted across sessions and git worktrees in `prefs.json`).
- **Ephemeral UI state** → `useState` inside one component, or `createStore(initial)` (selector-based `useSyncExternalStore` hook from `babavoss/kit/index.ts`) when multiple slots share local state (active tool, filter query, camera/zoom) without prop-drilling.

### Action Table (Human + Agent vs. Surface-Only Handles)
Every action on `src/surface.ts` must make sense on that UI, then split cleanly before writing code:

| Handle class | Audience | Design goal |
|---|---|---|
| **Creation / bulk replacement** (`upsert`, `seed`, `revise`) | **Agent-only** (no human form) | Coarse-grained, atomic inputs with stable slugs so an agent writes in 1 call, not 6. |
| **Direct manipulation** (`tune`, `toggle`, `rename`, `remove`) | **Human + Agent** | Minimal UI controls wired to commit-on-release (`onCommit` / `onValueCommit`) and `useShell().confirm(...)`. |
| **Browser telemetry** (`report_*`) | **UI → Agent (`quiet: true`)** | Feeds browser-only truth (compile errors, viewport size, runtime failure) back as view facts without bumping `--gen`. |

---

## Phase 2 — Implement, Package & Verify

```sh
# 1. Scaffold a clean-slate surface via the shell (`create_surface` on /, or "New surface…" in the launcher), or CLI:
.baba/node_modules/.bin/baba / create_surface name=NAME description="What it does. Use when …"
# or from .baba/: bun run baba new NAME

# 2. Write src/surface.ts (from Brief & Action Table), ui/index.tsx (from Matrix), and story() specs in spec/

# 3. Verify types and stories inside .baba/
cd .baba && bun check && bun test surfaces/NAME

# 4. Open live (right-click any tab on the rail for Edit Mode: zoomed-out viewport island, X-Ray, live Fiber tree & handles)
.baba/node_modules/.bin/baba / open surface=NAME
```

The shell ships with **zero built-in surfaces**: Settings (right-edge gear icon), Edit Mode (right-click any tab), and surface creation/deletion (`create_surface` / `delete_surface` on `/`, plus **New surface…** in the launcher) are shell features. Each project surface is a standalone Bun package (`package.json` with `"baba": { description, icon, serve }`, `src/surface.ts`, `src/serve.ts` calling `serveSurface()`, `ui/index.tsx`, `spec/`) declared in root `baba.json`. The shell spawns each surface lazily in its own process after verifying its handshake (`IFF` valid).

## Reference map

| Step / Need | Read |
|---|---|
| **Level 1 & Level 2 layouts** (`frame/*`, `content/*`, `sidebar/*`, `header/*`, `toolbar/*` — Good at, Bad at, Contract) | [layouts.md](layouts.md) |
| **Primitive sets library** (kit/shadcn controls, visual craft tokens, domain renderer libraries) | [primitives.md](primitives.md) |
| **Surface mechanics & agent efficiency** (`baba.json`, standalone packages, `serveSurface()`, `src/surface.ts`, surface-only handles, `detail()`, world commands, `story()` specs) | [surface.md](surface.md) |
| **Operating surfaces at runtime** (`--gen`, `show`, `-e` scripts) | [../SKILL.md](../SKILL.md) |
| **Upgrading `babavoss`** | `.baba/node_modules/babavoss/CHANGELOG.md` |
