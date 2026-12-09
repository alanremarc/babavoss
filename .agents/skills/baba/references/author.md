# Authoring Baba Voss Surfaces

Baba Voss runs as a **narrow sidekick pane** beside the harness chat (`420px–760px` typical, wider when docked). Always author surfaces **UI-first**: design the screen the person will look at and interact with, then derive `src/surface.ts` directly from those UI constraints.

## Core authoring principle: UI first, surface follows

1. **One focal intent per screen:** Decide the single artifact or object the person came to inspect or manipulate, and give **75–85% of the viewport** to it. No marketing pages, no bloated CRUD dashboards, and **no chat/handoff ceremony** (never add *"Submit for review"* or *"Send to agent"* buttons — the conversation already lives in chat).
2. **Compose UI in 2 strict levels:**
   - **Level 1 — `Frame.*` (`frame/*`):** Pick the outer shell (`Frame.Split`, `Frame.Canvas`, or `Frame.Sheet`).
   - **Level 2 — Slot layouts:** Fill each slot of that frame from its own namespace (`Sidebar.*`, `Content.*`, `Header.*`, `Toolbar.*`).
   Read [layouts.md](layouts.md) for every layout's **Good at**, **Bad at**, and **Contract**.
3. **Derive `src/surface.ts` from the UI constraints:**
   - Every visible/selectable domain object on the UI gets a clean route (`at: "/items/12"`) so `<Header.Copy />`, refresh, and `show` address it verbatim.
   - **UI-coherent actions (visible vs. hidden agent-only):** Every action on the surface is designed *as if it belonged on that UI* — acting on the same visible objects, states, and invariants.
     - **Human-visible actions** are wired to minimal UI controls the person actually needs (tweaks, scrubs, toggles, focused reviews).
     - **Hidden (agent-only) actions** are conceptually valid actions on that same UI, **intentionally not built as human UI controls** — they live only on the agent's surface (e.g. seeding items, pushing generated drafts, batch updates, reporting build/compile telemetry). Never bloat the UI with forms just because the agent needs to write.
4. **Place state cleanly (4-tier rule):**
   - **Both person and agent must see it** → surface model (`useLive()` + `call()`; `call()` auto-toasts refusals by default, pass `{ quiet: true }` for silent bookkeeping; use `onCommit` / `onValueCommit` on drags so you never spam writes or churn `--gen`).
   - **One addressable place or object** → `route` (`useTab().route`, `navigate()`, `matchRoute(route, "/items/:id")`).
   - **The person's layout habit** → `usePref("my-surface.key", defaultValue)` (persisted across sessions and git worktrees in `prefs.json`).
   - **Ephemeral UI state** → `useState` inside one component, or `createStore(initial)` (selector-based `useSyncExternalStore` hook from `babavoss/kit/index.ts`) when multiple slots share local state (active tool, filter query, camera/zoom) without prop-drilling.
5. **Build with the primitive library:** Use `babavoss/kit/index.ts` (bundled shadcn primitives including `Button` with `tip`, `Switch`, `Checkbox`, `Slider`, `Select`, plus 2-layer layout namespaces) and `lucide-react` icons first; install specialized domain renderers only when needed. Use `useShell().notify(...)` and `useShell().confirm(...)` for shell-level notifications and modals. Read [primitives.md](primitives.md).
6. **Package & declare in `baba.json`:** Each surface is a standalone Bun package (`package.json` with `"baba": { description, icon, serve }`, `src/surface.ts`, `src/serve.ts` calling `serveSurface()`, `ui/index.tsx`, `spec/`) declared in root `baba.json`. The shell spawns each surface lazily in its own process after verifying its handshake (`IFF` valid).
7. **Verify:** Write `story()` specs in `spec/`, run `bun check` and `bun test surfaces/NAME` in `.baba/`, then restart (`baba restart` or `dev: true`) and open the tab (`baba / open surface=NAME`).

## Authoring workflow

```sh
# 1. Scaffold inside .baba/
cd .baba && bun run baba new NAME

# 2. Design UI (Frame.* + slot layouts) -> derive src/surface.ts -> build ui/index.tsx -> write spec/

# 3. Verify types and stories inside .baba/
bun check && bun test surfaces/NAME

# 4. Run live from project root
.baba/node_modules/.bin/baba restart
.baba/node_modules/.bin/baba / open surface=NAME
```

## Reference map

| Step / Need | Read |
|---|---|
| **Level 1 & Level 2 layouts** (`frame/*`, `content/*`, `sidebar/*`, `header/*`, `toolbar/*` — Good at, Bad at, Contract) | [layouts.md](layouts.md) |
| **Primitive sets library** (kit/shadcn controls, visual craft tokens, domain renderer libraries) | [primitives.md](primitives.md) |
| **Surface mechanics** (`baba.json`, standalone packages, `serveSurface()`, `src/surface.ts`, visible vs. hidden actions, `detail()`, world commands, `story()` specs, shell notifications/modals) | [surface.md](surface.md) |
| **Operating surfaces at runtime** (`--gen`, `show`, `-e` scripts) | [../SKILL.md](../SKILL.md) |
| **Upgrading `babavoss`** | `.baba/node_modules/babavoss/CHANGELOG.md` |
