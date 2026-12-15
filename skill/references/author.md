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
- **Minimal viable UI, full power for the agent:** Only put the controls the person directly manipulates on screen; expose bulk creation, updates, and structured inspection as surface-only handles on the same routes. A minimal surface can be just two files (`src/surface.ts` + `ui/index.tsx`), while richer surfaces can install any npm package in their own `surface/package.json`.

### Deterministic Layout Selection Matrix

| Input signal | Level 1 `Frame.*` | Level 2 `Sidebar.*` / Panel | Level 2 `Content.*` |
|---|---|---|---|
| Spatial / pan-zoom / graph / 2D–3D canvas | **`Frame.Canvas`** (`id`) | `Sidebar.Section` + `Field` + `Scrub` (inspector) or `Sidebar.Tree` | **`Content.Stage`** + `Toolbar.Floating` |
| Singleton artifact or flat list → detail drill-down | **`Frame.Sheet`** | *(none)* | **`Content.Prose`**, **`Content.List`**, **`Content.Table`**, or **`Content.Split`** |
| Multi-item collection needing 1-click switching | **`Frame.Split`** (`id`; `side` auto-follows user preference) | **`Sidebar.Tree`** (real hierarchy) or **`Sidebar.List`** (flat feed) | **`Content.Prose`**, **`Content.Stage`**, **`Content.Split`**, **`Content.Table`**, or **`Content.Grid`** |
| Single artifact + parameter/property tuning | **`Frame.Split`** (`id`, `side="right"` to override) | **`Sidebar.Section` + `Field` + `Scrub`** | **`Content.Stage`** or **`Content.Prose`** |
| Synchronized dual view (code + preview, diff) | *(inside Split or Sheet)* | — | **`Content.Split`** |
| Multi-column structured records (metrics, rows) | *(inside Split or Sheet)* | — | **`Content.Table`** (`priority="secondary"` for 420px collapse) |
| Visual variant / thumbnail comparison | *(inside Split or Sheet)* | — | **`Content.Grid`** |

Read [layouts.md](layouts.md) for every layout's **Good at**, **Bad at**, and **Contract**.

### Storages & State Placement
Every piece of state belongs in exactly one storage tier — never duplicate across tiers and keep repositories git-clean:

| Storage | Location / API | Scope | Convention (what goes here) |
|---|---|---|---|
| **Surface model** | `~/.baba/sessions/<session>/` · `useLive()` + `call()` | Per chat session (git-clean) | Shared live truth **both person and agent** read and mutate (`call()` auto-toasts refusals; pass `{ quiet: true }` to opt out). |
| **Route (`url`)** | Tab path · `useTab().route`, `navigate()`, `matchRoute()` | Per open tab (copyable URI) | Active focal object or lens (`/boards/local/foo`, `/open/:file`). |
| **Worktree prefs** | `~/.baba/projects/<hash>/prefs.json` · `usePref(key, def)` | Shared across sessions & git worktrees (git-clean) | The person's layout/tool habits (sidebar width, snap/grid toggles, view mode). |
| **Machine settings** | `~/.baba/settings.json` · `useConventions()`, `useShell().appearance` | Machine-global (shell-owned) | Appearance (`mode`, preset or dynamic OKLCH theme) and conventions (`scale`, `side`, `motion`). Read-only to surfaces. |
| **Ephemeral UI state** | `useState` / React Context (or `sessionStorage`) | Single browser tab | Transient hover, drag, filter, camera, or breadcrumb state. |
| **World / Repo files** | `BABAVOSS_PROJECT_DIR` (e.g. tracked `canvases/` vs. gitignored `.local/`) | Repo or worktree | Durable domain artifacts that outlive a chat session, watched via a `session` command. |

### Designing Edit Mode Inspectors (`useInspector`)
When the person right-clicks a tab → **Edit mode**, the shell shows two tabs: **Overview** (your mounted `useInspector()` panels, `data-baba-layout` X-Ray overlay stamped automatically by all Kit L1/L2 layouts, live **Route Map**, and active handles/facts) and **Checks** (live `story()` narrative & scenario tree). `useInspector()` (from `babavoss/kit`) preserves `status` cleanly and only snapshots while Edit Mode is active. Treat every `useInspector()` call as a surgical diagnostic & steering panel — **minimal, zero redundancy, high leverage**:

- **Attach only to focal components (1–3 per screen):** Register an inspector only where Edit Mode adds real diagnosis, lens switching, or recovery controls (e.g. `Studio Wall`, `Explorer Tree`, `File Reader`). Never register a noisy card that merely echoes visible chrome (such as a tab strip with a count and no controls).
- **Respect the 4-tier visual hierarchy (omit any tier that doesn't earn its line):**
  1. **Identity + status (`name`, `slot`, optional `status: "ok" | "warn" | "error"`):** Short 2–3 word noun phrase. Set `status` only when something merits attention (overlaps, compile error, truncated output).
  2. **One-line state (`summary`):** One calm phrase saying *what* is loaded or active (`relPath`, active board + source) — never repeat metrics from `facts`.
  3. **Compact metrics (`facts`):** At most 2–4 short key/value pairs (`Widgets`, `Overlaps`, `Lines`, `Size`) rendered inline. Never dump raw JSON or duplicate a toggle's boolean state.
  4. **Thoughtful controls (`controls` — Settings first, Actions second):**
     - **Bias toward what belongs in an inspector, not primary toolbar clones:** surface authoring/diagnostic toggles (`Pinboard grid`, `Magnet guides`, `Show dotfiles`, `Word wrap`, `Preview/Code`) and recovery/layout actions (`Fix overlaps`, `Reset view`, `Collapse all`, `Reload`).
     - Keep it to **1–4 high-leverage controls** per widget. Pass `disabled: true` when an action's precondition isn't met (e.g. `Fix overlaps` when `overlaps === 0`) instead of unpredictably hiding it; use `tone: "destructive"` for clear/reset actions; add `hint` only when a setting's effect isn't self-evident.
- **Skip `handles` unless scoping a sub-widget:** The Overview panel already has a collapsible `Handles` section for the active route — don't repeat every handle name inside every widget inspector.
- **Pass `element: ref.current`** whenever the widget has a clear DOM container so hovering its inspector highlights that exact region on the live surface.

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
# 1. Scaffold a skill with a minimal live surface (`.agents/skills/NAME/` or `--global` for `~/.agents/skills/NAME/`):
baba new NAME

# 2. Write surface/src/surface.ts (from Brief & Action Table), surface/ui/index.tsx (from Matrix), and story() specs in surface/spec/
#    Update SKILL.md so any agent loading the skill knows when and how to open its surface (`baba open NAME`).

# 3. Verify types and stories inside the skill's surface/ package:
cd .agents/skills/NAME/surface && bun test

# 4. Open live (via `baba open` so the agent acknowledges the tab; the person can also open discovered skills via `+`):
baba open NAME
```

The shell ships with **zero built-in surfaces**: the Settings page (the gear at the rail's foot), the rail of surfaces, and per-tab Edit Mode (right-click tab → Edit mode) belong to the shell. Each skill surface is a self-contained Bun package inside `<skill>/surface/` (`package.json` pinning its own `babavoss` SDK version + `"baba": { description, icon, serve }`, `src/surface.ts`, `src/serve.ts` calling `serveSurface()`, `ui/index.tsx`, `spec/`). The evergreen Host discovers skills automatically (project overrides global), lazily installs missing deps on first launch, passes `BABAVOSS_PROJECT_DIR` so global skills operate on the active repo, and spawns each surface in its own isolated OS process after verifying its handshake (`IFF` valid).

## Reference map

| Step / Need | Read |
|---|---|
| **Level 1 & Level 2 layouts** (`frame/*`, `content/*`, `sidebar/*`, `header/*`, `toolbar/*` — Good at, Bad at, Contract) | [layouts.md](layouts.md) |
| **Primitive sets library** (kit/shadcn controls, visual craft tokens, domain renderer libraries) | [primitives.md](primitives.md) |
| **Surface mechanics & agent efficiency** (skill `surface/` packages, `BABAVOSS_PROJECT_DIR`, `serveSurface()`, `src/surface.ts`, surface-only handles, `detail()`, world commands, `story()` specs) | [surface.md](surface.md) |
| **Operating surfaces at runtime** (`baba open`, `--gen`, `show`, `-e` scripts) | [../SKILL.md](../SKILL.md) |
