# Baba Voss

A framework for surfaces. A surface is a tool an agent works with for a person: the agent reads and acts on it through a command, the person watches and acts on it on a page. Both see the same thing, and both change it. A project's surfaces are code in `.baba/`. The shell is the desktop they run on.

## Architecture

### The whole

```text
                          person
             talks │                  │ watches, acts
    ┌─ harness ────┴──────┐   ┌─ page ┴─────────────────┐
    │        agent        │   │ shell ui                │
    │                     │   │  ├─ surface ui          │
    └──┬───────────▲──────┘   │  └─ surface ui          │
       │ command   │ present  └──┬───────────▲──────────┘
       │ actions   │ net diff    │ actions   │ views
    ┌──▼───────────┴─────────────▼───────────┴──────────┐
    │ runtime, one per session                          │
    │   shell ─┬─ surface  (per-tab gen)                │
    │          └─ surface                               │
    └───────────────────────────────────────────────────┘
```

```text
person     Asks and decides.
agent      Does the work.
harness    Hosts the agent: Claude Code, Codex, Antigravity.
session    One conversation of the harness.
runtime    Holds the surfaces of a session: one state, changed by either side.
page       Shows the same surfaces to the person, at one address per session, opened as it is by a browser of this
           machine; what another site starts there is refused, but a link to the page.
```

### A surface

```text
              ┌─ surface ───────────────────────┐
              │  view at /         view at /a/1 │
   agent ─────┤    facts             facts      ├───── ui ───── person
   reads,     │    actions           actions    │      shows,
   calls      │                                 │      acts
   world ─────┤  event: what it heard outside   │
              │                                 │
              │  update ──► notice ─────────────┼──► the log
              └─────────────────────────────────┘
```

```text
surface    What is true now and what can be done now, as a program. Shared and live.
view       What a surface says at a path: facts, and the actions offered there.
action     Something that can be done now, offered alike to the agent and the person: a name, a clause on what the name
           does not say, and inputs that each say what they mean.
fact       What stands: true until the surface says otherwise.
world      What changes outside a surface: a file, a process, a service. A surface hears it by a command that lives with
           the session, and the log names it as the one who acted.
notice     What happened: one line an update gives, kept in its entry of the log; in no view.
ui         A surface's part of the page: its views, shown to the person.
```

### The shell

```text
   ┌─ shell ─────────────────────────────────────────────┐
   │  tab ── surface        ┐                            │
   │  tab ── surface        ├─ each with its ui,         │
   │  tab ── surface        ┘  built with the kit        │
   │                                                     │
   │  home · gen · activity · addresses · theme          │
   │  settings · health                                  │
   └───────▲──────────┬──────────────────────┬───────────┘
           │          │ present,             │ rail,
   a surface speaks   │ for the agent        │ for the person
   to the shell:
     facts at /   title, broken
     notices      what happened, kept in the log
```

```text
shell      The root surface, from the framework: the desktop. It holds every other surface as a tab.
tab        An open surface; the same surface may be open in several.
rail       Horizontal tab strip at top or bottom of the page: open tabs in open order (or newest first) with hover close
           confirmation, pulsating notification dots and a 1s action bubble on background tabs when the agent acts,
           and Home (+) at the end.
gen        Per-tab monotonic generation counter (persisted, bumped on every non-quiet change). Every agent write passes
           `--gen N`; a missing or stale generation is refused with the net diff of what changed, the fresh view, and
           the current generation. The person never passes a generation and is never blocked.
kit        What pages are built with: primitives and theming tokens; it follows the conventions unasked.
conventions  How the person wants pages to be, from their settings and the machine: motion, text scale, a sidebar's side,
           where the rail stands, the mode. Handed to every page, which follows them by its own code; expected, never enforced.
border     What a project may import: the framework's entries, core/index.ts for a surface, kit/index.ts and
           shell/ui/index.tsx for a page; nothing else resolves.
present    The shell at /: every open tab's facts and actions, each with its command, a list's rows' as one pattern.
```

What the shell offers, it offers twice: on the page for the person, in the present for the agent.

```text
home            the trailing `+` on the rail: a desktop of the surfaces, or the project's own home.tsx
turn            per-tab activity indicator: a pulsating corner dot and 1s action bubble on background tabs naming the
                action, disappearing immediately on tab select
addresses       every place has a link, a tab by its surface's name, and the agent can bring it to the front with `show`
activity        a log of actions, for auditing and not replay: who, the person, the agent or the world; what was called,
                with its inputs; done, or refused and why; the surface's lines about it. Kept with each tab in its own
                log, read on demand by the agent; a closed tab's, read only, at /activity/closed
theme           tokens every page uses, derived from a hue: a preset or the person's own, per mode if they wish
settings        the person's own, the same in every session and project: appearance, where the rail stands (top or bottom),
                the preferences pages follow by convention, shortcuts, how long closed tabs are kept; and clearing them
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
skill      The words that teach the agent `baba`, provisioned in the harness's project skill folder — no hooks.
adapter    The one place that knows a harness: how to set up its skill (and optional sandbox config), start a session
           in it, and read its stream.
wake       Every request wakes the runtime with a strength: the agent's command and the person's action strongly, half
           an hour; a visible page with an open stream keeps it awake while watched. It sleeps, its state kept, once the
           furthest lease is spent and nothing runs, or at once when the agent says `sleep`. Any command wakes it; the
           page never does.
```

### A project

```text
   project/
   ├─ .baba/                      the surfaces' package: it names the framework
   │   ├─ surfaces/NAME/
   │   │   ├─ src/surface.ts      the surface
   │   │   ├─ ui/index.tsx        its ui
   │   │   └─ spec/               its rules
   │   ├─ baba.config.ts          which harnesses are set up, named when it is made, and how; the project's title
   │   └─ .state/                 what sessions keep, ignored by git: each tab's state and log, closed tabs read only,
   │                              cleared by a rolling window; the command; a copy of any file baba changed
   └─ .claude/ · .codex/ · .agents/ …  the harnesses named when .baba/ was made, each set up with baba's skill (and
                                       optional `.codex/config.toml` loopback network access), with no hook files

```

```text
.baba/     A project's surfaces. One command makes it; the shell is not in it.
framework  One version, named in .baba/. The agent is told of a later one, takes it, and adapts the surfaces.
```

## Agent, surface, person

```text
shared    both act on the same live surface without locks or forks; per-tab generation CAS prevents blind overwrites,
          and a change by the person is a move to take up, never to undo
held      the agent pulls state on demand: read whole once, then net diffs of non-agent changes on subsequent reads,
          with its own edits rebased out
learned   a surface is all an agent learns of how it works: its description to choose it, its views to work it; never
          what to do, which the person and their instructions say
dynamic   a surface made, changed or removed runs once the shell restarts: at once in dev mode, else when the agent
          restarts it, the present saying the code changed until then
soft      zero hooks and no locks: stale agent writes are refused with the diff and fresh generation so the agent
          re-orients before acting; hard limits stay the person's, in the harness
```

## Lab

A surface of this repository. An agent that built something drives an agent that uses it, on a copy of the project as it is now, and reads everything that entered its context. The person watches both.

Beside it, the rig: the same tasks given to a real agent on two checkouts, several times each, scored on whether the surface ended as asked, on what the agent was told and on what it did. A change to how a surface is shown is decided by it.

## Later

```text
wrapper    a harness the page can start a turn in, through the adapter
codex      its adapter is written from Codex's documents; run it against the real one
systems    the mode of the machine is read on macOS only; an adapter each for the others
```
