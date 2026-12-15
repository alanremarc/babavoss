# Baba Voss

Give Agent Skills a live, stateful UI surface. A surface is a tool an agent works with for a person: the agent reads and acts on it through `baba`, and the person watches and steers it in a browser tab. Both see the same state, and both change it. Each UI-capable skill bundles a standalone `surface/` Bun package beside its `SKILL.md`. `babavoss` is one package with two halves: **Tribe**, the evergreen shell a person and their agents work in, which keeps a session's members and the decisions put to the person (`bin/baba.ts` + per-session tab server & supervisor), and the **SDK**, the framework a surface is built with (`babavoss/core`, `babavoss/kit`, `babavoss/ui`, `babavoss/styles.css`, pinned inside each skill's `surface/package.json`).

Pre-v1 releases install from GitHub (`bun add -g github:alanremarc/babavoss`), with the bundled `tribe` skill installed via `baba skill` (how agents use surfaces, and how root and its members work on them together) and optional skills (`canvas`, `files`, or any GitHub repo) installed on demand via `baba add <name-or-repo>`.

## Architecture

### The whole

```text
                          person
             talks │                  │ watches, acts
    ┌─ harness ────┴──────┐   ┌─ page ┴──────────────────────┐
    │        agent        │   │ shell ui (theme · toasts ·   │
    │  loads SKILL.md     │   │  modals · settings · rail ·  │
    │                     │   │  edit mode)                  │
    └──┬───────────▲──────┘   │  ├─ iframe: skill surface    │
       │ command   │ present  │  └─ iframe: skill surface    │
       │ actions   │ net diff └──┬───────────▲───────────────┘
    ┌──▼───────────┴─────────────▼───────────┴───────────────┐
    │ session tab server over Supervisor (one per session)   │
    │   ├─ supervisor ──► skill/surface process (baba: 1)    │
    │   └─ supervisor ──► skill/surface process (one tab)    │
    └────────────────────────────────────────────────────────┘
```

```text
person     Asks and decides.
agent      Does the work; discovers capabilities through harness skills (`SKILL.md`). Each session's name (see
           session) is printed by `baba open` and shown in the browser tab title and footer so the person can
           match concurrent chats to their windows.
harness    Hosts the agent: Claude Code, Codex, Antigravity.
session    One conversation of the harness (keyed by harness session ID under `~/.baba/sessions/<id>/`), given
           a unique readable name at its first open: a two-word Northern name such as `jorunn-icebound`, the
           next free one where taken, kept for its life. The name is what the person and other agents call it by; its address is its port (see `front door`).
member     A conversation that joined another's session with `baba join <session-name> <member-name>`: its
           commands act on that session's surfaces under its own name, and what it has seen is kept apart
           from the others'. The session's own conversation is its root. Joining is always explicit: the
           agent takes its place in shared work by its own command. Where a harness gives subagents their
           root's conversation, a member joins that conversation's own session, and the conversation is then
           shared: each of its commands names who runs it with `--as <member-name>`, root's `--as root`, and
           one that names nobody is refused. Root ends sharing by joining its own session as root.
           Root enlists a member in Tribe with its identity: a name, a framing and the model that runs it.
           A name is lower case, its words joined by hyphens (`close-reader`): it is the address agents
           type. Wherever the person reads it, the page shows it in Title Case, Close Reader.
           Joining answers with the member's desk. It checks no record: names are taken on trust.
front door One resident process per machine, on loopback only. Lists every session at
           `http://127.0.0.1:<port>/` (default 8677, set in `~/.baba/settings.json`), and gives each session a
           port of its own, kept for the session's life and never given to another. It holds every session's
           port, awake or asleep, sends what arrives there to that session's runtime, and wakes the runtime
           when the person opens the page. An old address, `127.0.0.1:<port>/<session-name>/`, is sent on to
           the session's own. Where another process holds a session's port, the session is given a new one
           and `baba` says so; old links then reach that process. Holds no surface state. Kept up by the
           person's service manager once `baba service` installs it; otherwise started by the first `baba`
           command. The agent never goes through it.
tribe      The shell: the evergreen `baba` CLI (`bin/baba.ts`) and Direct Session Tab Server (`framework/tribe/`) over
           `Supervisor`: discovers skill surfaces, supervises each surface process, reverse-proxies HTTP/SSE/UI
           on one loopback port, tracks per-tab generations, and computes per-route pull-based diffs.
sdk        The pure surface libraries exported by `babavoss` (`babavoss/core`, `babavoss/kit`, `babavoss/ui`,
           `babavoss/styles.css`), pinned in each skill's own `surface/package.json` so skills built against
           different SDK versions coexist safely under one Tribe. `babavoss/core` excludes Tribe's runtime internals;
           `babavoss/ui` excludes Tribe's chrome so surface bundles stay small. The SDK knows no members: a
           call's actor is all a surface is told.
page       Shows a session's open surfaces to the person at `http://127.0.0.1:<session-port>/`, an origin of its
           own: a page of one session can list the others' names, but can neither call nor frame them; it is
           answered only at that one address, and cross-origin mutations are refused. Cookies are not kept
           apart by port, so nothing that must stay one session's is a cookie. Where the home has no front
           door, the page is at its runtime's own port, which changes when it wakes.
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
              │  update ──► notices ────────────────────────┼──► shell toasts
              └─────────────────────────────────────────────┘
```

```text
surface    What is true now and what can be done now, as an independent Bun package inside a skill's
           `surface/` folder (or any directory passed to `baba open`). Shared and live.
view       What a surface says at a path: facts, and the actions offered there.
action     Something that can be done now, conceived as if it belonged on the UI: visible actions are wired
           to human controls; hidden (agent-only) actions live on the surface without cluttering the human UI.
           Actions marked `quiet: true` are UI bookkeeping and never bump `gen` or appear in agent diffs.
fact       What stands: true until the surface says otherwise.
world      What changes outside a surface: a file, a process, a service. A surface hears it by a command
           that lives with the session; the agent sees its net changes as `changed by the surface:`.
notice     What happened: one line an update gives, shown live as a shell toast notification.
ui         A surface's own page, built with the kit's 2-layer layouts, mounted in a same-origin iframe,
           exposing focal widget summaries/controls to Edit Mode via `useInspector()` ports.
```

### Tribe

```text
   ┌─ session tab server (zero built-in surfaces) ──────────┐
   │  tab ── iframe ──► proxy ──► skill/surface process     │
   │  tab ── iframe ──► proxy ──► skill/surface process     │
   │                                                        │
   │  members · rail · edit mode · checks · settings        │
   │  toasts · modals · gen · addresses · theme · prefs     │
   └───────▲──────────┬──────────────────────┬──────────────┘
           │          │ present,             │ side rail,
   a surface speaks   │ for the agent        │ for the person
   to Tribe:
     handshake    baba: 1, echoed token, loopback URL, /_/health
     bridge       babaBridge: 1 (theme, conventions, face hues, shortcuts, confirm, notices, inspector ports)
     facts at /   title, broken
     notices      what happened, toasted live in the shell
```

```text
tribe          The Direct Session Tab Server over `Supervisor`, with zero built-in surfaces: members, settings,
               the rail, and per-tab Edit Mode live as Tribe's own features.
members        Who works with root in the session, kept by Tribe for the session's life: each member's name,
               framing, model and task, how it stands (working, waiting on whom, done, stopped) and since when,
               its last note, and the mail between members. Root enlists, wakes and retires members at
               `/members`, which also lists who needs root; a member reads its desk and rests at
               `/members/NAME`. `/` says only how many there are.
decisions      What waits on the person, kept by Tribe: a question root raises with two to four options, each
               shown by an exhibit, each member's stance in a line, the person's pick, and root's close. The
               person picks on root's page; a pick by an agent is refused. An exhibit's page is drawn in
               a frame that cannot reach the session.
presence       Who is acting, shown on the page and never kept: the tab an agent call landed in shows a dot that
               pulses in the caller's colour, holds while they keep acting there, and fades once they stop; its
               tooltip names who acts. Each call a member makes pulses its face on the rail once. A face is
               drawn from a name alone, and no two in a session share a colour. Root has a face as members do.
               The person's own actions and refused calls show nothing.
discovery      Scans project skills (`.agents/skills/*/surface`, `.claude/skills/*/surface`) and machine-global
               skills (`~/.agents/skills/*/surface`, `~/.claude/skills/*/surface`), project overriding global.
               `baba open <path>` also mounts any surface directory directly into the live session, listed with
               the project's. `/` lists the surfaces in the project's order, set with `arrange` at `/` (by the
               person dragging on the rail, or by an agent) and kept in the project's prefs, which every worktree
               of the repository shares; the rest follow in a fixed order: the project's first, then the global
               ones, alphabetical within each. New skill surfaces are scaffolded via `baba new NAME [--global]`.
tab            A surface open in the session: one a surface, never two, at `/NAME`. Opening it again, by anyone,
               focuses that tab; closing it stops it, and opening it again starts it afresh.
supervisor     Launches each surface package lazily, once, in its own POSIX process group (running
               `bun install` once if `node_modules` is missing), verifies its 1-line stdout JSON handshake
               (`baba: 1`) and `/_/health` token, streams SSE changes/notices, and tears down cleanly on close
               or sleep via stdin EOF + PGID signalling on both macOS and Linux.
proxy & iframe Reverse-proxies each surface's HTTP, SSE and UI under `/_s/NAME/` on one loopback port; each
               tab mounts its UI in a same-origin iframe with zero-flash theme injection and `babaBridge: 1`,
               receiving shell SSE updates multiplexed over postMessage, those within a frame told once. The page
               is drawn from the views it was served with and shown once it shows them, at once. A page is split
               into parts where its code imports one late: the shell's settings, members' pages and Promptware
               load when first shown, or ahead once the person heads for them (gear, face, Edit Mode).
rail           A vertical strip on the side the person sets, beside each surface's own sidebar. At its top,
               every surface as an icon, titled on hover, in the order of `/`, open or not, reordered by dragging
               one along the rail (Escape puts it back): one not open is dimmed, and a click opens it; an open one is closed by middle-click or the right-click context
               menu (`Edit mode`, `Reload`, `Close`), never by a button on it, and its icon dims again; it carries
               status/unread dots and the faces of who acts on it. At its foot, a face for each member, stacked
               up from root at the bottom; root's face carries the count of decisions that wait on the person,
               and a face opens that member's own page (`/members/NAME`): its name and how it stands in the
               `Header.Bar` every tab has, a lean profile under it (its face, its framing as who it is, its task
               and what it left) over two feeds, Inbox on the left and Outbox on the right, newest on top, each message whole as Markdown, which
               stack when the page is narrow, or one quiet line where neither holds mail, and where a
               retired member is drawn in grey, opening nothing, a tooltip saying why; root's page, at
               `/members`, holds the open decisions between its profile and its feeds. Below root, the Settings gear, the rail's last item, which shows the settings page. A tab is
               drawn the same whoever opened it. `mod+k` and `mod+j` step through the open tabs. Where no
               tab is shown, home, the page at `/`, says to pick a surface on the rail.
edit mode      Per-tab shell workbench (persisted per tab in `sessionStorage`, zero iframe remount): shrinks
               the live surface into a left preview island (UI or Promptware; X-Ray, picker, viewport presets,
               sidebar side, color mode, zoom) beside a resizable right two-tab inspector. Promptware shows,
               over the still-mounted page, what the surface's agent reads: its skill's `SKILL.md`, then each
               `references/*.md`, rendered read-only with each file's length in lines (`GET /_/skill/NAME`,
               which reads only files inside the skill's directory).
               - Overview: DOM `data-baba-layout` X-Ray tree, mounted `useInspector()` controls/metrics,
                 live Route Map, and live handles & facts.
               - Checks: live behavioral `story()` narrative and scenario tree from `bun test`.
settings       The shell's own page at `/settings`, shown in the content area as a member's page is (no surface:
               no process, no discovery), reached from the gear, the rail's last item (`~/.baba/settings.json`),
               shared across sessions, projects and worktrees: Mode, Neutral/Absolutely/Ocean presets + 2D
               OKLCH Dynamic theme pad (Wash moods & Surprise dice), Text size slider, Side (where the rail and
               each surface's sidebar dock), Motion. `settings`, like `members`, is no surface's name.
gen & diffs    Per-tab monotonic generation counter (persisted, bumped synchronously on every non-quiet write
               across any route, including proxied `POST /_s/<name>/*` browser edits; `quiet: true` writes are
               preserved and do not bump `gen`). Diff baselines are tracked per route—covering root views,
               sub-routes, and `detail()` projections—so reads pull only net non-agent diffs for that route.
               Unlocked agent calls succeed immediately and prepend any pending person/surface net diffs +
               new `gen`. Passing `--gen N` guards destructive or overwrite writes, refusing with `409`, the
               net diff, refreshed view, and current generation on mismatch. The person is never blocked.
kit            2-layer layout namespaces (`Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`), shadcn
               primitives, `useInspector()` widget ports, `usePref()`, and OKLCH theme tokens. One way to draw
               each thing every surface and the shell's own pages share, so a tab never relearns a face: a page's
               title in `Header.Title`, a count or path beside it as `meta` (mono), a phrase as `note` (sans); a
               page's own column `Content.Prose` (`wide` for a list or a map) under its title in `text-title`; a
               row `Content.Row` (hairline in `Content.List`, `quiet` for a short list read in a page); an empty
               region `Content.Empty` (an icon and a title where the page is empty as a whole); Markdown
               `Content.Markdown` (`density="note"` for a note, `inline` for a title), its renderer loaded apart the
               first time Markdown shows, the text shown as written until it is in. Type is by token:
               badge 9px, meta 11px, body 12px, large 13px, title 17px, figure 26px (a counted number), in rem,
               so the person's text size moves them all; a surface writes no `px` size.
face           A member drawn from a name alone, by `Face` in `babavoss/ui`: the shell keeps the session's hues so
               no two share a colour, and sends them to each surface's page over the bridge (`faces` on sync), so
               a name is one face on the rail and in every surface.
border         A surface imports the SDK only through `babavoss`'s exported entries (`babavoss/core`,
               `babavoss/kit`, `babavoss/ui`, `babavoss/styles.css`); nothing else resolves.
```

### A turn

```text
   harness loads SKILL.md ──► agent runs `baba open <name-or-path>` ──► wakes Tribe for the session, prints `agent:` + `page: http://127.0.0.1:<session-port>/`, opens or fronts the tab

   agent ── baba PATH HANDLE           ──► unlocked: applies immediately ──► pending person/surface diff + own diff + gen: N+1
   agent ── baba --gen N PATH HANDLE   ──► gen matches ──► surface changes ──► diff + gen: N+1
                                       ──► gen stale   ──► refused (409) with net diff + fresh view + current gen

   person ── page action ──► always applies immediately ──► bumps tab gen synchronously (unless quiet: true); agent sees diff on next read/call
```

Pull-based per-route diffs, opt-in per-tab generation locks, zero hooks.

```text
baba       Tribe's evergreen CLI (`bun add -g github:alanremarc/babavoss`): `skill`, `add <name-or-repo>`,
           `new <name> [--global]`, `open <name-or-path>`, `join <session-name> <member-name>`, `start`,
           `service [remove]`, `/`,
           `[--gen N] [--as NAME] PATH HANDLE`, `wait`, `restart`, `sleep`, `follow`, `-e`, `--help`, `--version`.
wake       Every request wakes the session runtime with a strength: agent commands and person actions (including
           proxied surface and settings mutations) strongly (30 min); any connected browser SSE stream keeps it
           awake indefinitely, with a short grace on disconnect so reloads never drop it. The person opening a
           sleeping session's address wakes it weakly (5 min). It sleeps, state kept, once no stream is
           connected, the furthest lease expires, and nothing runs, or immediately on `sleep`.
```

### A skill with a surface

```text
   .agents/skills/NAME/               (project-local, or ~/.agents/skills/NAME/ for global across all repos)
   ├─ SKILL.md                        description + domain instructions + `baba open NAME`
   └─ surface/                        standalone Bun package:
       ├─ package.json                pins `babavoss` + own UI deps, `"baba": { icon, serve }`
       ├─ tsconfig.json               strict Bun + React JSX TypeScript config
       ├─ src/surface.ts              the surface (model, actions, views)
       ├─ src/serve.ts                process entrypoint calling `serveSurface()`
       ├─ ui/index.tsx                its UI (2-layer layouts + focal `useInspector()` ports)
       └─ spec/                       its behavioral `story()` specs (also drives Edit Mode → Checks)

   ~/.baba/                           machine-local runtime state (keeps every project repo git-clean):
   ├─ settings.json                   person's shell settings, and the front door's `port`
   ├─ front.json · front.log          the running front door's endpoint, and its log
   ├─ names/<session-name>            the session each name is taken by
   ├─ ports/<port>                    the session each port was given to; never removed
   ├─ sessions/<session-id>/          per-chat-session name, models, tabs, members with their mail and decisions, generations, endpoints, and service logs
   ├─ sessions/<session-id>/joined    the session this conversation joined, and its name there; its own session where shared
   ├─ cache/shell-ui · surface-ui/    built pages of the shell and of each surface, by source stamp, shared by every session
   └─ projects/<hash>/prefs.json      canonical UI preferences shared across git worktrees
```

## Agent, surface, person

```text
shared    both act on the same live surface without locks or forks; unlocked calls piggyback recent diffs,
          opt-in `--gen N` prevents blind overwrites, and a change by the person is a move to take up, never undo
held      the agent pulls state on demand: read whole once per route, then net diffs of non-agent changes on
          subsequent reads or calls, with its own edits rebased out
          each member holds its own reads; another member's change shows as `changed by <member>:`
learned   a skill's `SKILL.md` teaches domain intent and requires `baba open <name>`; the surface's views teach
          its mechanics; never hard-code policy into the surface
isolated  each skill's surface runs in its own OS process with its own pinned SDK version and UI iframe;
          an evergreen Tribe runs surfaces built across SDK versions without conflict
soft      zero hooks, zero project init, no mandatory locks: guarded stale writes refuse with the diff and fresh
          generation; hard limits stay the person's, in the harness
```
