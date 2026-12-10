# Baba Voss

Give Agent Skills a live UI surface. A surface is a stateful tool an agent works with for a person: the agent reads and acts on it through a command, the person watches and acts on it on a page. Both see the same thing, and both change it. Each UI-capable skill bundles a standalone `surface/` Bun package beside its `SKILL.md`. `babavoss` is one package with two halves: the evergreen **Host** (CLI + per-session shell runtime, run via `bunx babavoss` or global `baba`) and the **SDK** (`core`, `kit`, `shell/ui`, pinned inside each skill's `surface/package.json`).

## Architecture

### The whole

```text
                          person
             talks │                  │ watches, acts
    ┌─ harness ────┴──────┐   ┌─ page ┴───────────────────┐
    │        agent        │   │ shell ui (theme · toasts  │
    │  loads SKILL.md     │   │  modals · settings · rail │
    │  (Northern name)    │   │  launcher · edit mode)    │
    └──┬───────────▲──────┘   │  ├─ iframe: skill surface │
       │ command   │ present  │  └─ iframe: skill surface │
       │ actions   │ net diff └──┬───────────▲────────────┘
    ┌──▼───────────┴─────────────▼───────────┴────────────┐
    │ shell runtime, one per chat session (reverse proxy) │
    │   ├─ supervisor ──► skill/surface process (baba: 1) │
    │   └─ supervisor ──► skill/surface process (singleton)│
    └─────────────────────────────────────────────────────┘
```

```text
person     Asks and decides.
agent      Does the work; discovers capabilities through harness skills (`SKILL.md`). Each session gets a
           deterministic two-word Northern name (e.g. `Jorunn Icebound`) printed by `baba open` and shown in
           the browser footer and tab title so the person can match concurrent chats to their windows.
harness    Hosts the agent: Claude Code, Codex, Antigravity.
session    One conversation of the harness (keyed by harness session ID under `~/.baba/sessions/`).
host       The evergreen `babavoss` CLI and per-session shell runtime (`bunx babavoss` / `baba`): discovers
           skill surfaces, supervises each surface process, proxies HTTP/SSE/UI on one loopback port,
           tracks per-tab generations, and piggybacks net diffs on unlocked calls.
sdk        The surface libraries exported by `babavoss` (`core/index.ts`, `kit/index.ts`, `shell/ui/index.tsx`,
           `shell/ui/styles.css`), pinned in each skill's own `surface/package.json` so skills built against
           different versions coexist safely under one host.
page       Shows the session's open surfaces to the person at one loopback address per session; what another
           site starts there is refused, but a link to the page.
```

### A surface

```text
              ┌─ skill/surface/ (own process + pinned SDK) ─┐
              │  view at /               view at /a/1       │
   agent ─────┤    facts                   facts            ├───── ui (iframe) ── person
   reads,     │    actions                 actions          │      shows, acts,
   calls      │                                             │      useInspector()
   world ─────┤  event: what it heard outside               │
              │                                             │
              │  update ──► notice ─────────────────────────┼──► shell toasts
              └─────────────────────────────────────────────┘
```

```text
surface    What is true now and what can be done now, as an independent Bun package inside a skill's
           `surface/` folder (or any directory passed to `open`). Shared and live.
view       What a surface says at a path: facts, and the actions offered there.
action     Something that can be done now, conceived as if it belonged on the UI: visible actions are wired
           to human controls; hidden (agent-only) actions live on the surface without cluttering the human UI.
fact       What stands: true until the surface says otherwise.
world      What changes outside a surface: a file, a process, a service. A surface hears it by a command
           that lives with the session; the agent sees its net changes as `changed by the surface:`.
notice     What happened: one line an update gives, shown live as a shell toast notification.
ui         A surface's own page, built with the kit's 2-layer layouts, mounted in a same-origin iframe,
           exposing focal widget summaries/controls to Edit Mode via `useInspector()` ports.
```

### The shell

```text
   ┌─ shell (zero built-in surfaces) ───────────────────────┐
   │  tab ── iframe ──► proxy ──► skill/surface process     │
   │  tab ── iframe ──► proxy ──► skill/surface process     │
   │                                                        │
   │  launcher · edit mode · checks · settings · toasts     │
   │  modals · gen · addresses · theme · prefs              │
   └───────▲──────────┬──────────────────────┬──────────────┘
           │          │ present,             │ top rail,
   a surface speaks   │ for the agent        │ for the person
   to the shell:
     handshake    baba: 1, echoed token, loopback URL, /_/health
     bridge       babaBridge: 1 (theme, conventions, shortcuts, confirm, notices, inspector ports)
     facts at /   title, broken
     notices      what happened, toasted live in the shell
```

```text
shell          The session's desktop and process supervisor, with zero built-in surfaces: settings, launcher,
               and per-tab edit mode live as shell features.
discovery      Scans project skills (`.agents/skills/*/surface`, `.claude/skills/*/surface`) and machine-global
               skills (`~/.agents/skills/*/surface`, `~/.claude/skills/*/surface`), project overriding global.
               `open <path>` also mounts any surface directory directly into the live session.
supervisor     Launches each surface package lazily as a singleton in its own POSIX process group (running
               `bun install` once if `node_modules` is missing), verifies its 1-line stdout JSON handshake
               (`baba: 1`) and `/_/health` token, streams SSE changes/notices, and tears down cleanly on close
               or sleep via stdin EOF + PGID signalling on both macOS and Linux.
proxy & iframe Reverse-proxies each surface's HTTP, SSE and UI under `/_s/NAME/` on one loopback port; each
               tab mounts its UI in a same-origin iframe with zero-flash theme injection and `babaBridge: 1`,
               receiving shell SSE updates multiplexed over postMessage.
rail           Top horizontal tab strip: open singleton tabs with hover-to-× icon, inline `Close?` confirmation,
               right-click context menu (`Edit mode`, `Reload`, `Close`), status/unread dots, trailing `+`
               launcher, and right-edge Settings gear. Tabs opened by the person stay visually marked with a
               subtle dashed outline (`unacknowledged: true` in `/`) until the agent runs `baba open <name>`.
edit mode      Per-tab shell feature (persisted per tab in `sessionStorage`, zero iframe remount): shrinks
               the live surface into a left island under a preview toolbar beside a resizable right inspector
               with three tabs: Overview (minimal 4-tier `useInspector()` panels + offered handles), Layouts
               (live L1/L2 hierarchy + interactive mock gallery modal), and Checks (live behavioral story
               narrative and scenario tree from `bun test`).
settings       Compact shell-owned modal opened from the right-edge gear icon (`~/.baba/settings.json`),
               shared across sessions, projects and worktrees: Mode, Neutral/Absolutely/Ocean presets + 2D
               OKLCH Dynamic theme pad (Wash moods & Surprise dice), Text size slider, Sidebar side, Motion.
launcher       The trailing `+` on the rail (`mod+p`): minimal searchable command palette listing discovered
               project and global skill surfaces with their open/unacknowledged state. New skill surfaces are
               scaffolded via `baba new NAME [--global]`.
gen            Per-tab monotonic generation counter (persisted, bumped on every non-quiet change across any
               route, including proxied `POST /_s/<name>/*` edits). Unlocked agent calls succeed immediately
               and prepend any pending person/surface net diffs + new `gen`. Passing `--gen N` guards
               destructive or overwrite writes, refusing with `409`, the net diff, refreshed view, and
               current generation on mismatch. The person never passes a generation and is never blocked.
kit            2-layer layout namespaces (`Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`), shadcn
               primitives, `useInspector()` widget ports, `usePref()`, `createStore()`, and OKLCH theme tokens.
border         A surface imports the SDK only through `babavoss`'s exported entries (`core/index.ts`,
               `kit/index.ts`, `shell/ui/index.tsx`, `shell/ui/styles.css`); nothing else resolves.
```

### A turn

```text
   harness loads SKILL.md ──► agent runs `baba open <name-or-path>` ──► wakes session shell, prints `agent: <Name>`, opens/acknowledges tab

   agent ── baba PATH HANDLE           ──► unlocked: applies immediately ──► pending person/surface diff + own diff + gen: N+1
   agent ── baba --gen N PATH HANDLE   ──► gen matches ──► surface changes ──► diff + gen: N+1
                                       ──► gen stale   ──► refused (409) with net diff + fresh view + current gen

   person ── page action ──► always applies immediately ──► bumps tab gen; agent discovers on next read or call
```

Pull-based diffs, opt-in per-tab generation locks, zero hooks.

```text
baba       The host command (`bunx babavoss` or global `baba`): `open <name-or-path>`, `new <name> [--global]`,
           `start`, `/`, `[--gen N] PATH HANDLE`, `wait`, `restart`, `sleep`, `-e`, `help`.
wake       Every request wakes the session runtime with a strength: agent commands and person actions (including
           proxied surface and settings mutations) strongly (30 min); any connected browser SSE stream keeps it
           awake indefinitely, with a short grace on disconnect so reloads never drop it. It sleeps, state kept,
           once no stream is connected, the furthest lease expires, and nothing runs, or immediately on `sleep`.
```

### A skill with a surface

```text
   .agents/skills/NAME/               (project-local, or ~/.agents/skills/NAME/ for global across all repos)
   ├─ SKILL.md                        description + domain instructions + `baba open NAME`
   └─ surface/                        standalone Bun package:
       ├─ package.json                pins `babavoss` + own UI deps, `"baba": { description, icon, serve }`
       ├─ src/surface.ts              the surface (model, actions, views)
       ├─ src/serve.ts                process entrypoint calling `serveSurface()`
       ├─ ui/index.tsx                its UI (2-layer layouts + focal `useInspector()` ports)
       └─ spec/                       its behavioral `story()` specs (also drives Edit Mode → Checks)

   ~/.baba/                           machine-local runtime state (keeps every project repo git-clean):
   ├─ settings.json                   person's shell settings
   ├─ sessions/<session-id>/          per-chat-session models, generations, and service logs
   └─ projects/<project-id>/          canonical UI preferences shared across git worktrees
```

## Agent, surface, person

```text
shared    both act on the same live surface without locks or forks; unlocked calls piggyback recent diffs,
          opt-in `--gen N` prevents blind overwrites, and a change by the person is a move to take up, never undo
held      the agent pulls state on demand: read whole once, then net diffs of non-agent changes on subsequent
          reads or calls, with its own edits rebased out
learned   a skill's `SKILL.md` teaches domain intent and requires `baba open <name>`; the surface's views teach
          its mechanics; never hard-code policy into the surface
isolated  each skill's surface runs in its own OS process with its own pinned SDK version and UI iframe;
          an evergreen host runs surfaces built across SDK versions without conflict
soft      zero hooks, zero project init, no mandatory locks: guarded stale writes refuse with the diff and fresh
          generation; hard limits stay the person's, in the harness
```
