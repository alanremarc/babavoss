# Baba Voss

Give Agent Skills babas and an interactive workbench. A baba is a live, stateful UI that lives in a skill: a tool an agent works with for a person. It is conceived UI first, each action as a control on the page, and its view is the source the page follows. The agent reads and acts on it through `baba`, and the person watches and steers it in a browser tab. Both see the same state, and both change it. Each UI-capable skill bundles a standalone `baba/` Bun package beside its `SKILL.md`. `babavoss` is one package with two halves: **the host**, the evergreen `baba` command, session tab server, front door, and what runs the shell the person sees around a baba's page (`bin/baba.ts` + `host/`), and the **SDK**, the framework a baba is built with (`babavoss/core`, `babavoss/ui`, `babavoss/styles.css`, pinned inside each skill's `baba/package.json`). Agent orchestration belongs entirely to the user's harness.

The root skill is `babavoss` (the package's `skill/`): it teaches operating babas, authoring and evolving Salience GFM promptware and building babas, and its baba is the shell, which every other skill's baba opens in. The shell has two places of its own, `/skills` (the microscope over the skills' promptware) and `/settings`, and every other skill's baba is a tab inside it. The host is what runs it. The shell's code still lives in `host/shell/`, beside the host's: its place lags these words until the next release moves it into the skill.

Pre-v1 releases install from GitHub (`bun add -g github:alanremarc/babavoss`), with the root skill `babavoss` installed via `baba skill` (operating babas, inspecting and authoring Salience GFM promptware at `/skills`, and building babas) and optional skills (`explorer`, `imagine`, `review`, `verification`, or any GitHub repo) installed on demand via `baba add <name-or-repo>`.

## Architecture

### The whole

```text
                          person
             talks │                  │ watches, acts
    ┌─ harness ────┴──────┐   ┌─ page ┴──────────────────────┐
    │        agent        │   │ shell ui (theme · toasts ·   │
    │  loads SKILL.md     │   │  modals · rail ·             │
    │                     │   │  edit mode)                  │
    └──┬───────────▲──────┘   │  ├─ iframe: a skill's baba   │
       │ command   │ present  │  └─ iframe: a skill's baba   │
       │ actions   │ net diff └──┬───────────▲───────────────┘
    ┌──▼───────────┴─────────────▼───────────┴───────────────┐
    │ session tab server over Supervisor (one per session)   │
    │   ├─ supervisor ──► skill/baba process (the root's)    │
    │   └─ supervisor ──► skill/baba process (one tab)       │
    └────────────────────────────────────────────────────────┘
```

```text
person     Asks and decides.
agent      Does the work; discovers capabilities through harness skills (`SKILL.md`). It has no name of its own:
           the name it reports is its session's, the name of the page (see session).
harness    Hosts the agent: Claude Code, Codex, Antigravity.
session    One conversation of the harness (keyed by harness session ID under `~/.baba/sessions/<id>/`), given
           a unique readable name at its first open: a two-word Northern name such as `jorunn-icebound`, the
           next free one where taken, kept for its life. It names the session's page: `baba` prints it on the
           `page:` line beside the address, and the browser tab's title and footer show it, so the person
           matches each chat to its window by one word, never a port; commands target an explicit session ID
           with `--session <id>` or `BABAVOSS_SESSION`, and a session's name given there is refused with its id,
           never taken for a new session's. Its browser address is its port (see `front door`).
front door One resident process per machine, on loopback only. Lists every session at
           `http://127.0.0.1:<port>/` (default 8677, set in `~/.baba/settings.json`), and gives each session a
           port of its own, kept for the session's life and never given to another. It holds every session's
           port, awake or asleep, sends what arrives there to that session's runtime, and wakes the runtime
           when the person opens the page. An old address, `127.0.0.1:<port>/<session-name>/`, is sent on to
           the session's own. Where another process holds a session's port, the session is given a new one
           and `baba` says so; old links then reach that process. Holds no baba state. Kept up by the
           person's service manager once `baba service` installs it; otherwise started by the first `baba`
           command. The session's own agent never goes through it; an agent by address does, and wakes a
           sleeping session by it.
host       The evergreen `baba` command (`bin/baba.ts`) and the session tab server (`host/`) over
           `Supervisor`: discovers the babas in skills, supervises each baba process, reverse-proxies HTTP/SSE/UI
           on one loopback port, tracks per-tab generations, and computes per-route pull-based diffs.
sdk        The pure libraries a baba is built with, exported by `babavoss` (`babavoss/core`, `babavoss/ui`,
           `babavoss/styles.css`), pinned in each skill's own `baba/package.json` so skills built against
           different SDK versions coexist safely under one host. `babavoss/core` excludes the host's runtime internals;
           `babavoss/ui` excludes the shell's chrome so a baba's bundle stays small. A baba receives the caller's
           actor, `person` or `agent`, never which agent: a baba that wants an agent's identity asks for it
           as an argument.
page       Shows a session's open babas to the person at `http://127.0.0.1:<session-port>/`, an origin of its
           own: a page of one session can list the others' names, but can neither call nor frame them; it is
           answered only at that one address, and cross-origin mutations are refused. Its text, the agent's,
           is answered without the token only to a program: a request with neither Origin nor Sec-Fetch-Site,
           one of which every browser sets and no page can take off (see `address`). That is the whole fence, and it
           leans on browsers sending Fetch Metadata. Cookies are not kept
           apart by port, so nothing that must stay one session's is a cookie. Where the home has no front
           door, the page is at its runtime's own port, which changes when it wakes.
```

### A baba

```text
              ┌─ skill/baba/ (own process + pinned SDK) ────┐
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
baba       What is true now and what can be done now, as an independent Bun package inside a skill's
           `baba/` folder (or any directory passed to `baba open`). Shared and live.
view       What a baba says at a path: facts, and the actions offered there. The source its page follows; the agent
           reads it whole.
action     Something that can be done now, conceived as a control on the page. The agent and the person are offered
           the same, but for an action marked `agentOnly`, which the page has no control for by intent: the person
           is not offered it, and a call of it as the person is refused as any call not offered; the agent is offered
           it, and `baba` says it `(agent only)`. A courtesy between two faces of one state, not a fence: any local
           program can call as either. Actions marked `quiet: true` are UI bookkeeping and never bump `gen` or appear
           in agent diffs.
fact       What stands: true until the baba says otherwise.
world      What changes outside a baba: a file, a process, a service. A baba hears it by a command
           that lives with the session; the agent sees its net changes as `changed by the baba:`.
notice     What happened: one line an update gives, shown live as a shell toast notification.
ui         A baba's own page, built with the kit's 2-layer layouts, mounted in a same-origin iframe,
           exposing focal widget summaries/controls to Edit Mode via `useInspector()` ports. It follows the view:
           it reads only views (`useLive`), and keeps no state of its own that the agent should also know; it calls
           only a handle the view offers at that path, drawn through `useHandle`, a headless control present only
           while the view offers it; and it takes its types from the view (`Pages<typeof routes>`, exported by the
           baba's `src/`), never declared again. What the page leaves undrawn is the agent's superset. It writes
           only from the person's own input: a page that loads, idles or hears a change never calls. What one
           browser tab shows, its route, is its own; it moves when the person moves it or the agent points there,
           so two tabs on one baba never pull each other.
```

### The host

```text
   ┌─ session tab server (one baba of its own) ─────────────┐
   │  tab ── iframe ──► proxy ──► skill/baba process        │
   │  tab ── iframe ──► proxy ──► skill/baba process        │
   │                                                        │
   │  rail · edit mode (xray · promptware · checks) ·       │
   │  baba · toasts · modals · gen · addresses · theme      │
   └───────▲──────────┬──────────────────────┬──────────────┘
           │          │ present,             │ side rail,
   a baba speaks      │ for the agent        │ for the person
   to the host:
     handshake    baba: 1, echoed token, loopback URL, /_/health
     bridge       babaBridge: 1 (theme, conventions, face hues, shortcuts, confirm, notices, inspector ports)
     facts at /   title, broken
     notices      what happened, toasted live in the shell
```

```text
root skill     `babavoss`, the package's `skill/`: its baba is the shell. Its baba's process (`skill/baba/`) serves the
               shell's own places, two, one switch apart in their header: Skills (`/skills`, the microscope over skill
               promptware, `/skills/NAME/…` one of them) and Settings (`/settings`). They are the root's own paths, for
               the agent (`baba /skills/review`, `baba /settings set mode=dark`) as for the person
               (`http://…/settings`); `/` names them as `places`. No one opens or closes them: the process starts when a
               place is first read, stands in no tab, and outlives every closed one. Always served from this package (see
               discovery), so it is never older than the host that runs it and reads its settings.
host           What runs the root skill's baba: the session tab server and front door over `Supervisor`.
shell          The root skill's baba as the person sees it: the eyes first on the rail, leading to the root's places
               (to the one last stood at, `/skills` at first), then every other skill's baba as a tab inside it,
               per-tab Edit Mode (Layout X-Ray, Promptware, the baba's `story()` Tests and health Checks) and toasts. It paints from the settings
               file: first paint reads it, and every open shell repaints when it changes. Its code is in `host/shell/`
               until the next release moves it into the root skill's folder.
discovery      Scans project skills (`.agents/skills/*/baba`, `.claude/skills/*/baba`) and machine-global
               skills (`~/.agents/skills/*/baba`, `~/.claude/skills/*/baba`), project overriding global. The root
               skill's baba is always the package's own `skill/baba`, as a global one: a skill folder named
               `babavoss`, `skills`, `settings`, `baba` or `tribe` is skipped, as those are names no other baba takes
               (the root skill's, its places', the command's and the root skill's former two), and `baba skill`
               installs the root skill's text alone. `baba new` refuses them.
               `baba open <path>` also mounts any baba directory directly into the live session, listed with
               the project's. `/` names the root's places, then lists the babas in the project's order, set with
               `arrange` at `/` (by the person dragging on the rail, or by an agent; the root is in no order) and kept in
               the project's prefs, which every worktree of the repository shares; the rest follow in a fixed order:
               the project's first, then the global ones, alphabetical within each. A new skill with a baba is scaffolded via `baba new NAME [--global]`.
tab            A baba open in the session: one a baba, never two, at `/NAME`. Opening it again, by anyone,
               focuses that tab; closing it stops it, and opening it again starts it afresh.
supervisor     Launches each baba package lazily, once, in its own POSIX process group (running
               `bun install` once if a dependency resolves from neither its real folder nor its workspace; the
               root skill's, in an installed package, linked to the package's SDK instead), verifies its 1-line stdout JSON handshake
               (`baba: 1`) and `/_/health` token, streams SSE changes/notices, and tears down cleanly on close
               or sleep via stdin EOF + PGID signalling on both macOS and Linux.
proxy & iframe Reverse-proxies each baba's HTTP, SSE and UI under `/_s/NAME/` on one loopback port; each
               tab mounts its UI in a same-origin iframe with zero-flash theme injection and `babaBridge: 1`,
               receiving shell SSE updates multiplexed over postMessage, those within a frame told once. The page
               is drawn from the views it was served with and shown once it shows them, at once.
rail           A vertical strip on the side the person sets, beside each baba's own sidebar: every baba as an
               icon, titled on hover, in the order of `/`, open or not, under the root's eyes, which are never dragged
               nor dropped above, the others reordered by dragging one along the rail (Escape puts it back). One not open is
               dimmed, and a click opens it; an open one is closed by middle-click or the right-click context menu
               (`Edit mode`, `Reload`, `Close`), never by a button on it, and its icon dims again; it carries
               status and unread dots. An entry is the active one wherever its tab stands. A tab is drawn
               the same whoever opened it. `mod+k` and `mod+j` step through the open tabs. Where no tab and no place of the
               root's is shown, home, the page at `/`, says to pick a baba on the rail.
edit mode      Per-tab shell workbench (persisted per tab in `sessionStorage`, zero iframe remount): shrinks
               the live baba into a left preview island (UI or Promptware; viewport presets, sidebar side,
               color mode, zoom) beside a resizable right two-tab inspector. Promptware shows what
               the baba's agent reads: it frames the root's `/skills/NAME` over the stage (on the root's own places,
               `/skills/babavoss`), on the same bridge as a tab, at a route of its own kept while Edit Mode stays on
               the tab, so zooming in it never moves the root's own route. The microscope scans the project's skills
               only, and the package's root skill where the project has no copy of it: another global skill's text
               is not found there.
               - Overview, the baba whatever route is shown: its Routes (the open one marked, a click goes
                 there), its Handles (every action `view()` declares, with its inputs and `agentOnly`, else
                 those offered at `/`, titled so), its Tests (the `story()` narrative and scenario tree from
                 `bun test`) and its Checks, its health, one line each, passed or failed with the first reason:
                 its page builds as the shell builds it, its types check against babavoss's entries, it imports
                 only those entries (the border), and the root's microscope finds no warning in its skill.
                 Tests and Checks run once when Overview is first shown, and again on Run.
               - Screen, what is open now: DOM `data-baba-layout` X-Ray tree, with the tools that act on the
                 page beside it (X-Ray outlines, the picker, refresh, reload), mounted `useInspector()`
                 controls/metrics, the handles offered at this route, and its live facts.
settings       The root's second place, `/settings`, one switch away from Skills in its header. The file `~/.baba/settings.json` is the truth, shared across sessions, projects and
               worktrees: the baba mirrors it with a watcher and writes through it, keeping keys it does not know,
               and the shell reads it for first paint. Mode, Neutral/Absolutely/Ocean presets + 2D OKLCH Dynamic
               theme pad (Wash moods & Surprise dice), Text size slider, Side (where the rail and each baba's
               sidebar dock), Motion. The agent reads and sets every one (`set`); a drag sends quiet `preview`s and
               one `set` on release. Its shape and store are `babavoss/core`'s, the host's the same.
gen & diffs    Per-tab monotonic generation counter (persisted, bumped synchronously on every non-quiet write
               across any route, including proxied `POST /_s/<name>/*` browser edits; `quiet: true` writes are
               preserved and do not bump `gen`). Diff baselines are tracked per route—covering root views,
               sub-routes, and `detail()` projections—so reads pull only net non-agent diffs for that route.
               Unlocked agent calls succeed immediately and prepend any pending person/baba net diffs +
               new `gen`. Passing `--gen N` guards destructive or overwrite writes, refusing with `409`, the
               net diff, refreshed view, and current generation on mismatch. The person is never blocked.
kit            2-layer layout namespaces (`Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`), shadcn
               primitives, `useInspector()` widget ports, `usePref()`, and OKLCH theme tokens. One way to draw
               each thing every baba and the shell's own pages share, so a tab never relearns a face: a page's
               title in `Header.Title`, a count or path beside it as `meta` (mono), a phrase as `note` (sans); a
               page's own column `Content.Prose` (`wide` for a list or a map) under its title in `text-title`; a
               row `Content.Row` (hairline in `Content.List`, `quiet` for a short list read in a page); an empty
               region `Content.Empty` (an icon and a title where the page is empty as a whole); Markdown
               `Content.Markdown` (`density="note"` for a note, `inline` for a title), its renderer loaded apart the
               first time Markdown shows, the text shown as written until it is in. Type is by token:
               badge 9px, meta 11px, body 12px, large 13px, title 17px, figure 26px (a counted number), in rem,
               so the person's text size moves them all; a baba writes no `px` size.
face           A deterministic actor/author identicon drawn from a name alone by `Face` in `babavoss/ui`, with
               optional collision-free hue palettes via `Faces` and `hues`.
border         A baba imports the SDK only through `babavoss`'s exported entries (`babavoss/core`,
               `babavoss/ui`, `babavoss/styles.css`); nothing else resolves.
```

### A turn

```text
   harness loads SKILL.md ──► agent runs `baba open <name-or-path>` ──► wakes the host for the session, prints `page: http://127.0.0.1:<session-port>/  <Name>`, opens or fronts the tab

   agent ── baba PATH HANDLE           ──► unlocked: applies immediately ──► pending person/baba diff + own diff + gen: N+1
   agent ── baba --gen N PATH HANDLE   ──► gen matches ──► baba changes ──► diff + gen: N+1
                                       ──► gen stale   ──► refused (409) with net diff + fresh view + current gen

   person ── page action ──► always applies immediately ──► bumps tab gen synchronously (unless quiet: true); agent sees diff on next read/call
```

Pull-based per-route diffs, opt-in per-tab generation locks, zero hooks.

```text
baba       The host's evergreen command (`bun add -g github:alanremarc/babavoss`): `skill`, `add <name-or-repo>`,
           `new <name> [--global]`, `open <name-or-path>`, `start`, `service [remove]`, `/`,
           `[--session ID] [--gen N] PATH HANDLE`, `[--gen N] ADDRESS [HANDLE]`, `wait`, `restart`, `sleep`,
           `follow`, `-e`, `--help`, `--version`.
address    A baba's address: the session's `page:` and a path, `http://127.0.0.1:<session-port>/NAME/…`.
           Any agent that knows it, in any directory or worktree, reads and acts with `baba ADDRESS`, needing
           no session and nothing of the home: it is answered as the session's own agent is, with `gen` and
           actions named by the address, keeps no cursor, and the session's own agent is told what it changed
           as `changed by another agent:`. `wait`, `restart`, `sleep` and programs (`-e`) stay the session's
           own agent's; `open` and `show`, actions at `/`, work by address.
wake       Every request wakes the session runtime with a strength: agent commands and person actions (including
           proxied baba mutations) strongly (30 min); any connected browser SSE stream keeps it
           awake indefinitely, with a short grace on disconnect so reloads never drop it. The person opening a
           sleeping session's address wakes it weakly (5 min). It sleeps, state kept, once no stream is
           connected, the furthest lease expires, and nothing runs, or immediately on `sleep`.
```

### A skill with a baba

```text
   .agents/skills/NAME/               (project-local, or ~/.agents/skills/NAME/ for global across all repos)
   ├─ SKILL.md                        description + domain instructions + `baba open NAME`
   └─ baba/                           standalone Bun package:
       ├─ package.json                pins `babavoss` + own UI deps, `"baba": { icon, serve }`
       ├─ tsconfig.json               strict Bun + React JSX TypeScript config
       ├─ src/baba.ts                 the baba (model, actions, views)
       ├─ src/serve.ts                process entrypoint calling `serveBaba()`
       ├─ ui/index.tsx                its UI (2-layer layouts + focal `useInspector()` ports)
       └─ spec/                       its behavioral `story()` specs (also drives Edit Mode → Overview → Tests)

   ~/.baba/                           machine-local runtime state (keeps every project repo git-clean):
   ├─ settings.json                   person's settings (the root's `/settings`), and the front door's `port`
   ├─ front.json · front.log          the running front door's endpoint, and its log
   ├─ names/<session-name>            the session each name is taken by
   ├─ ports/<port>                    the session each port was given to; never removed
   ├─ sessions/<session-id>/          per-chat-session name, models, tabs, generations, endpoints, and service logs
   ├─ cache/shell-ui · baba-ui/       built pages of the shell and of each baba, by source stamp, shared by every session
   └─ projects/<hash>/                canonical project state shared across git worktrees:
       ├─ prefs.json                  UI preferences
       └─ babas/<name>/               what a baba keeps beyond a session (`BABAVOSS_PROJECT_STATE_DIR`)
```

## Agent, baba, person

```text
shared    both act on the same live baba without locks or forks; unlocked calls piggyback recent diffs,
          opt-in `--gen N` prevents blind overwrites, and a change by the person is a move to take up, never undo
held      the agent pulls state on demand: read whole once per route, then net diffs of non-agent changes on
          subsequent reads or calls, with its own edits rebased out
learned   a skill's `SKILL.md` teaches domain intent and requires `baba open <name>`; the baba's views teach
          its mechanics; never hard-code policy into the baba
authored  a skill is settled top down, a level before the one below: the work it is for (whose moment, what the
          person and the agent each do, a baba or not), then its baba's shape, view and page, then the lines of
          its promptware, cut last against a model that has read the views. Each level takes the one above as
          given. A change enters at the highest level it moves, and below that a level is loaded only where
          what it was given moved; a level that cannot hold what it was given is a climb, never a patch below.
          Entering above the level a request names is said to the person. The ladder ends at the skill's own
          folder: the kit, the SDK and the shell are given. The root skill's references are these
          levels behind one gate, `work.md`, which gates to `shape.md`, `view.md`, `page.md` and
          `promptware.md`; the microscope reads a gate from one reference to another as it reads `SKILL.md`'s
evolved   a skill changes on recorded winces, never on its editor's own reading: one logged from work at the moment
          of a correction, or one a judge records, a subagent the harness schedules, who reads the promptware
          through a single framing and names it in `judge=`. There is a judge to each way promptware fails:
          never loading (`loader`), saying what a model does anyway (`cold-model`), leaving the habit standing
          (`habit`), firing outside its moment (`literal-reader`), not deciding between two goods (`losing-side`).
          The judgement is the judges': a wince names in `kind=` the form its answer takes (cut, mute, leap, taste,
          scope, gate) and gives that form's parts. What fails is the judges' to say; how the skill holds their
          answers is the integrator's, who takes each wince as true and composes under the budget the
          microscope shows: winces of one cause merge into one primitive, an overloaded framing gives up a line
          or splits into a gated reference, and each wince names the primitive that now holds it, so what was
          integrated can be read. A round is integrated in one pass, unless recent context prescribes otherwise.
          A wince from work outweighs a judge's. A failure the skill's own lines give no answer to names no
          kind and stays the person's, as does a taste that would flip or lose its axis. A judge says how the
          text reads to a model, not what an agent then does. A project's rules may name skills to evolve
          during work
isolated  each skill's baba runs in its own OS process with its own pinned SDK version and UI iframe;
          an evergreen host runs babas built across SDK versions without conflict
soft      zero hooks, zero project init, no mandatory locks: guarded stale writes refuse with the diff and fresh
          generation; hard limits stay the person's, in the harness
```
