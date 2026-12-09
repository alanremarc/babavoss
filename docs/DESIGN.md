# Baba Voss

A framework for surfaces. A surface is a tool an agent works with for a person: the agent reads and acts on it through a command, the person watches and acts on it on a page. Both see the same thing, and both change it. A project declares its surface packages in `baba.json`. The shell is the desktop and process supervisor they run on.

## Architecture

### The whole

```text
                          person
             talks │                  │ watches, acts
    ┌─ harness ────┴──────┐   ┌─ page ┴───────────────────┐
    │        agent        │   │ shell ui (theme · toasts  │
    │                     │   │  modals · launcher · rail)│
    └──┬───────────▲──────┘   │  ├─ iframe: surface ui    │
       │ command   │ present  │  └─ iframe: surface ui    │
       │ actions   │ net diff └──┬───────────▲────────────┘
    ┌──▼───────────┴─────────────▼───────────┴────────────┐
    │ shell runtime, one per session (reverse proxy)      │
    │   ├─ supervisor ──► surface process (handshake/SSE) │
    │   └─ supervisor ──► surface process (per-tab gen)   │
    └─────────────────────────────────────────────────────┘
```

```text
person     Asks and decides.
agent      Does the work.
harness    Hosts the agent: Claude Code, Codex, Antigravity.
session    One conversation of the harness.
runtime    The shell process of a session: supervises declared surface packages, proxies their HTTP/SSE/UI on one
           loopback port, and enforces per-tab generation CAS.
page       Shows the same surfaces to the person, at one address per session, opened as it is by a browser of this
           machine; what another site starts there is refused, but a link to the page.
```

### A surface

```text
              ┌─ surface package (own process) ──┐
              │  view at /         view at /a/1  │
   agent ─────┤    facts             facts       ├───── ui (iframe) ── person
   reads,     │    actions           actions     │      shows,
   calls      │                                  │      acts
   world ─────┤  event: what it heard outside    │
              │                                  │
              │  update ──► notice ──────────────┼──► shell toasts + log
              └──────────────────────────────────┘
```

```text
surface    What is true now and what can be done now, as an independent package and process. Shared and live.
view       What a surface says at a path: facts, and the actions offered there.
action     Something that can be done now, conceived as if it belonged on the UI: visible actions are wired to human
           controls; hidden (agent-only) actions live on the surface without cluttering the human UI.
fact       What stands: true until the surface says otherwise.
world      What changes outside a surface: a file, a process, a service. A surface hears it by a command that lives with
           the session, and the log names it as the one who acted.
notice     What happened: one line an update gives, shown as a shell notification and kept in its entry of the log.
ui         A surface's own page, built with the kit's 2-layer layouts and mounted in a same-origin iframe.
```

### The shell

```text
   ┌─ shell ─────────────────────────────────────────────┐
   │  tab ── iframe ──► proxy ──► surface process        │
   │  tab ── iframe ──► proxy ──► surface process        │
   │                                                     │
   │  home · gen · activity · addresses · theme · prefs  │
   │  settings · notifications · modals · states         │
   └───────▲──────────┬──────────────────────┬───────────┘
           │          │ present,             │ rail,
   a surface speaks   │ for the agent        │ for the person
   to the shell:
     handshake    protocol version, token, loopback URL, /_/health
     facts at /   title, broken
     notices      what happened, toasted and kept in the log
```

```text
shell          The root surface, from the framework: the desktop and process supervisor. It holds every surface as a tab.
supervisor     Launches each declared surface package as a separate OS process on first open, verifies its 1-line
               stdout JSON handshake (protocol version, echoed token, loopback URL, /_/health), and tears it down
               on last tab close or sleep. Keeps an open stdin pipe so children self-exit on supervisor death on
               both macOS and Linux, and signals each child's POSIX process group on shutdown.
proxy & iframe The shell reverse-proxies each surface's HTTP, SSE and UI under /_s/NAME/ on its single loopback port;
               each tab mounts the surface UI in a same-origin iframe with zero-flash theme injection and a bridge
               forwarding shortcuts, shell-level notifications and modals.
tab            An open surface; the same surface may be open in several.
rail           Horizontal tab strip at top or bottom of the page: open tabs in open order (or newest first) with
               smooth Close? confirmation, pulsating activity dots, and Home (+) at the end.
gen            Per-tab monotonic generation counter (persisted, bumped on every non-quiet change). Every agent write
               passes `--gen N`; a missing or stale generation is refused with the net diff of what changed, the fresh
               view, and the current generation. The person never passes a generation and is never blocked.
kit            What pages are built with: 2-layer layout namespaces (Frame, Sidebar, Content, Header, Toolbar),
               shadcn primitives, and theming tokens; it follows the conventions unasked.
conventions    How the person wants pages to be, from their settings and the machine: motion, text scale, a sidebar's
               side, where the rail stands, the mode. Handed to every page, which follows them by its own code.
border         What a project or surface package may import: the framework's entries, core/index.ts for a surface,
               kit/index.ts and shell/ui/index.tsx for a page; nothing else resolves.
present        The shell at /: every open tab's facts and actions, each with its command, a list's rows' as one pattern.
```

What the shell offers, it offers twice: on the page for the person, in the present for the agent.

```text
home            the trailing `+` on the rail (`mod+p`): a command-palette launcher listing declared surfaces
notifications   shell-level toast stack surfacing surface notices, refused actions and shell events
modals          shell-owned confirmations and dialogs rendered once at the shell root, pausing shortcuts while open
states          per-tab surface state in the rail: live, busy, unread, restarting, or broken (with stderr and restart)
addresses       every place has a link, a tab by its surface's name, and the agent can bring it to the front with `show`
activity        a log of actions, for auditing and not replay: who, what was called, with its inputs, outcome and notices
theme           tokens every page uses, derived from a hue: a preset or the person's own, per mode if they wish
settings        the person's own (`~/.baba/settings.json`), shared across every session, project and worktree
prefs           canonical project UI preferences (`<main-worktree>/.baba/.state/prefs.json`), shared across git worktrees
health          what is broken, and why; a page whose runtime sleeps or is lost says so and finds it again
```

### A turn

```text
   skill teaches baba ──► agent reads `/` (or tab, `wait`) ──► net diff of non-agent changes + present + gen

   agent ── baba --gen N PATH HANDLE ──► gen matches ──► surface changes ──► diff + gen: N+1
                                     ──► gen stale   ──► refused (409) with net diff + refreshed view + current gen

   person ── page action ──► always applies immediately ──► bumps tab gen; agent discovers on next read or write
```

Pull-based diffs, per-tab generation CAS, zero hooks.

```text
             on-demand read (`/`, tab, `wait`)              agent's own call             during work
present      whole + net diff of non-agent changes + gen    what it changed + gen: N+1   nothing pushed
```

```text
baba       The command the agent reads and acts with, one call at a time or as one program of many, answered by one
           summary.
skill      The one `baba` skill synced into `.claude/skills/baba` and `.agents/skills/baba`: `SKILL.md` teaches
           running the shell; `references/author.md` (with 2-layer layouts, primitive sets and surface mechanics)
           is opened on demand when creating or editing a surface package. No hooks.
wake       Every request wakes the runtime with a strength: the agent's command and the person's action strongly, half
           an hour; a visible page with an open stream keeps it awake while watched. It sleeps, its state kept, once the
           furthest lease is spent and nothing runs, or at once when the agent says `sleep`. Any command wakes it; the
           page never does.
```

### A project

```text
   project/
   ├─ baba.json                   declares the project's title, dev mode, and surface packages (local paths now;
   │                              github/npm specifiers later)
   ├─ .baba/
   │   ├─ surfaces/NAME/          a local surface package (may also live anywhere outside the repo):
   │   │   ├─ package.json        own dependencies and `"baba"` metadata (description, icon, serve command)
   │   │   ├─ src/surface.ts      the surface
   │   │   ├─ src/serve.ts        process entrypoint calling serveSurface()
   │   │   ├─ ui/index.tsx        its ui, built with the kit's 2-layer layouts
   │   │   └─ spec/               its rules
   │   └─ .state/                 gitignored session state (models, generations, logs, archive) and canonical
   │                              main-worktree UI preferences (`prefs.json`) shared across git worktrees
   └─ .claude/skills/baba · .agents/skills/baba   synced from the package version, with no hook files
```

```text
baba.json  Declares a project's surface packages by name and source specifier. Readable by a local or global runtime.
surface    Each surface is a standalone package with its own dependencies and runtime process, verified by handshake.
```

## Agent, surface, person

```text
shared    both act on the same live surface without locks or forks; per-tab generation CAS prevents blind overwrites,
          and a change by the person is a move to take up, never to undo
held      the agent pulls state on demand: read whole once, then net diffs of non-agent changes on subsequent reads,
          with its own edits rebased out
learned   a surface is all an agent learns of how it works: its description to choose it, its views to work it; never
          what to do, which the person and their instructions say
isolated  each surface package runs in its own supervised OS process with its own dependencies and UI iframe; one
          broken surface never crashes the shell or another tab
soft      zero hooks and no locks: stale agent writes are refused with the diff and fresh generation so the agent
          re-orients before acting; hard limits stay the person's, in the harness
```

## Later

```text
sources    resolving remote surface packages in `baba.json` (github:owner/repo#ref, npm:@scope/pkg@version)
systems    the mode of the machine is read on macOS only; an adapter each for the others
```
