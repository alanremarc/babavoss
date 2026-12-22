# babavoss — Architecture & Design

> **A baba is living software that you and AI share.**
>
> **babavoss is what keeps it alive.**

- **Living** means it remembers, it can do things, and it belongs to no single mind: a person and any agent can pick it up, and it outlasts every chat.
- **Keeping it alive** means birth (blueprints spawn babas), life (babavoss wakes them, runs each in one place at a time, and updates them safely), and contact (it connects them to people, agents, and the world, and records what passes between them).
- **The test for every feature:** does it help babas be born, live, or make contact? If not, it does not belong here.

One host (`127.0.0.1:7777`) runs the babas, shows them in **Baba Studio**, and gives agents the same babas through the `baba` CLI.

Design leads code. Every module, wire message, and file layout must match the invariants and vocabulary in this document.

## 0. The Model

**A baba is one unit of code and that code's state. A blueprint spawns it, it lives in a home, and a runtime wakes it.**

| Word | Meaning |
| --- | --- |
| **Skill** | What an agent loads: instructions, plus a blueprint if it has a program. |
| **Blueprint** | What spawns babas. It gives a new baba its code and its first state. |
| **Baba** | A living instance: its own code and its own state, under one id. It has a name that says what it is about. |
| **Blueprint state** | State that belongs to the blueprint, shared by all its babas in a home. |
| **Home** | The folder a baba comes from and lives in. A git worktree is its own home. |
| **Runtime** | What runs a baba: a browser tab, or the host without a tab. |
| **Awake, asleep** | A baba is awake while a runtime runs it, and asleep on disk otherwise. |
| **View** | What a baba shows: a screen for the person, text for an agent. |
| **Action** | What a person or an agent can do to a baba. It accepts or refuses. |
| **Change** | An accepted action that altered the state. |

### Rules

1. **Code and state stay together.** A baba is whole on its own: its folder is all a runtime needs to wake it.
2. **One runtime at a time.** A second one asks for the baba and either takes it over or shows what the first one runs. The claim is written beside the baba, so it also holds between two hosts. A claim whose host is gone is free to take.
3. **A baba follows its blueprint, safely.** When the blueprint gets new code, an awake baba takes it at once and a sleeping one when it wakes. If the new code does not start or does not accept the baba's state, the baba keeps its old code and its state untouched, and says so.
4. **A baba is named for its subject**, not for its skill. A person or an agent can rename it.
5. **A baba remembers its last change:** who, what, and when.
6. **A baba is kept once something in it has changed.** One that was only opened leaves nothing behind.
7. **A baba can change its own state while awake, but it never decides.** Judgement belongs to the person and the agents.
8. **State holds the work, not the outside world.** Files, merge requests, and balances are fetched again. The test: delete the state and ask what was lost.
9. **Studio shows babas first.** Blueprints are how a new one is opened.

### On Disk

```text
<home>/.baba/
├── settings.json              # tracked: settings of this home
├── settings.local.json        # ignored: overrides on this computer
├── blueprints/<skill>.json    # tracked: blueprint state
└── babas/<babaId>/            # ignored: one baba, whole
    ├── code/                  #   the program it runs
    ├── state.json             #   what it remembers
    └── runtime.json           #   who runs it now, while awake
```

| | A baba's state | Blueprint state |
| --- | --- | --- |
| **Belongs to** | one baba | the blueprint, for all its babas in one home |
| **Git** | ignored | tracked, so it is reviewed, merged, and cloned like code |
| **Reaches other homes** | only if its folder is moved | through commits: each worktree holds its own copy |
| **Holds** | drafts, choices, work in progress | what the project should keep: boards, use cases, decisions |

- **State is the baba's own by default.** It becomes blueprint state only when the program puts it there on purpose, because it then lands in git for everyone to read.
- **Siblings see it at once.** A change to blueprint state reaches every awake baba of that blueprint in the home.
- **A program reads and writes it through the host:** `host.blueprint.read()` answers `{ state, version }`, `host.blueprint.write({ state, version })` writes the whole state, and `host.blueprint.watch(onChange)` reports every change.
- **An old version is refused.** `version` follows the content. A write that names an older one fails with `E_STALE`, and the program reads again, exactly as an action with an old `gen` does. When git changes the file, awake babas hear of it the same way.
- **Only the host writes these files.** Blueprint state is written in a stable, readable form (sorted keys, one value per line), so a git diff shows what changed.
- **The host ignores its own folder:** `babas/` carries a `.gitignore` of `*`, so no repository has to be edited.
- **A baba shares the fate of its home.** Moving the folder moves its babas, and deleting the worktree deletes them.
- **The data folder (`~/.babavoss`) keeps what belongs to no home:** the person's settings, the list of homes, audit logs, journals, and the daemon's own files.

### Not Built Yet

The model above leads. The sections below describe the code as it is, in its older words: *task* is a baba, *workspace* is a home, *handle* is an action, `gen` counts changes, and a *save* is a baba's state.

| Model | Code today |
| --- | --- |
| The words above | `task`, `workspace`, and `handle` in the code, the CLI, and Studio |
| Blueprint, and rule 1 | a task has state only; its code is whatever the skill's `dist/` holds now |
| Rule 2 | one leader per task inside one daemon (§4); two daemons do not see each other |
| Rule 3 | open tasks reload on new code, with no old code to fall back to |
| Rules 4 and 5 | a skill's view gives the title, and the last change is not kept |
| Rule 6 | a task is saved when it is closed or left, even if nothing in it changed |
| Babas in the home | state lies in `~/.babavoss/state/tasks/saves/` |
| Blueprint state | missing; `imagine` and `verification` each built their own, with tracked and `.local/` folders |

---

## 1. Core Thesis & Architectural Split

Traditional agent tooling forces a false choice between brittle headless scripts (invisible to humans) and heavyweight framework-coupled UIs (privileged, hard to sandbox, locked to one frontend stack).

Baba Studio splits the system across a strict kernel/user-space boundary:

| Plane | Component | Authority | Responsibility |
| --- | --- | --- | --- |
| **Kernel** | **Baba Studio Host** (`127.0.0.1:7777`, single static Go binary, `CGO_ENABLED=0`) | Full host OS access (brokered via `host.*`) | Embedded Studio SPA (`//go:embed`, `/skills`, `/tasks/<taskId>`, `/audit`), `<skill>.<taskId>.localhost` routing with `frame-ancestors` and `connect-src` CSP, conventional `SkillWatcher` (`SKILL.md`, `references/`, `dist/` live reload `dump → reload → load`), `TaskRegistry` (`taskId`), auto-checkpoint `saves/<taskId>.save.json`, Host Capability RPC with per-call controls, append-only `audit/<taskId>.jsonl`, CLI net-diff state, `HeadlessRuntime` lifecycle. |
| **User Space** | **Task VM** (Real Browser Tab/Frame or Headless QuickJS-NG) | **Zero ambient authority** (browser / WASM sandbox) | Runs a skill's split bundle (`dist/surface.js` + optional `dist/ui.js`). Holds live domain state, computes `view(route)`, validates & executes `act(handle, payload)`, serializes `dump()` / hydrates `load(snapshot)`, reaches the host only through `host.*` RPC. |

### Pluggable `HeadlessRuntime` Port

When a `taskId` runs headless (or when an agent reads a closed checkpointed `taskId`), the daemon runs the Task VM behind a `HeadlessRuntime` port (`backend/internal/contracts/`). Its one adapter is **embedded QuickJS-NG** (`fastschema/qjs` via `wazero`, pure Go, `CGO_ENABLED=0`): it runs Phase 1 `dist/surface.js` inside an isolated WebAssembly JS sandbox (with browser globals stubbed and `window.__SURFACE_HEADLESS = true`, zero host/WASI/OS authority exposed to skill code), and needs no external binary and no Node/Bun runtime.

---

## 2. Origin Isolation & URL Topology (`*.localhost:7777`)

Baba Studio uses RFC 6761 `*.localhost` loopback resolution (native in Chromium, Firefox, and Safari with zero `/etc/hosts` or DNS configuration).

| URL | Served Content | Purpose |
| --- | --- | --- |
| `http://localhost:7777/` | **Workspace picker** | One panel with one field: every registered workspace by name, git worktrees nested under their repository, with open-task and waiting-call counts. The same field finds projects on this computer that are not listed yet, and a typed path (`~/…`) browses folders. `Add workspace` lists only the projects not added yet. No task runs here, and there is no task bar. |
| `http://localhost:7777/<workspace>` (`…/skills/<skill>`, `…/skills/<skill>/{audit,settings}`, `…/tasks/<taskId>`, `…/audit`, `…/settings`) | **Baba Studio Viewer** (browser-model SPA) of one workspace | Floating task bar (the workspace's avatar as the fixed home tab, then one tab per live task of this workspace); the home tab (every route except `…/tasks/<taskId>`) with the workspace's skills and their tasks, a skill's Promptware, or `Audit` for the workspace or one skill, with `Settings` as a modal over any of them; Daemon status inside `Settings`; and cross-origin framed stages for single-subject tabs and lease-free registered skill Settings panels. |
| `http://<skill>.<taskId>.localhost:7777/` | Skill's packed `dist/` (or live-rebuilt dev cache) | Serves the skill web app at **root `/`**. Full browser origin isolation per `taskId` with `Content-Security-Policy: frame-ancestors http://localhost:7777; connect-src` limited to its own origin. |
| `ws://<skill>.<taskId>.localhost:7777/__surface/rpc?token=<launchToken>` | **Host Capability & Task RPC** | Per-launch authenticated WebSocket carrying task handshakes, daemon→VM `view`/`act`/`dump`/`reload` calls, follower sync, and VM→daemon `host.*` capability syscalls. |

### 2.1 One Browser Tab, One Home

- **The URL alone decides the home.** The first path segment is always the home's name (its `slug`), and nothing else picks one: no cookie, no last-used fallback. `/` shows the picker. An unknown name shows the picker and says so. A git worktree is its own home.
- **One shared daemon, one home per tab.** A browser tab asks the daemon only for its own home (`?home=<slug>` on events, babas, and calls) and receives only that home's babas and events, plus a count of calls waiting elsewhere, shown as a dot on the home's avatar and on `Exit`. Two browser tabs can host two homes at once.
- **Leaving a home puts its babas to sleep.** `Exit`, in the top bar of the home's own pages, leads back to the picker in the same tab. Before leaving, `POST /__api/suspend` writes the state of each baba awake in the tab; then the page unloads and its babas with it. They stay recorded in `open-babas.json`, so the baba bar comes back when the person returns, and an agent can go on with them without a tab meanwhile. If a held call would be lost, the person confirms first. A modified click opens the picker in another browser tab and leaves nothing.
- **One exception:** `Audit` of the user's own folder (`~`) can show every home.

### 2.2 Studio Today

- **Home page: the babas of the home, newest change first.** One row each: avatar, name, its skill where the name does not already say it, the last change in words (`You changed the window`, or `An agent: select file` when the program gave no summary), and how long ago. A row opens its baba. An awake baba has a dot and full colour, a sleeping one is dimmed. A second line appears only when it is needed: the baba runs its old code because the new one failed, with `Try again`, or another host runs it now.
- **Waiting calls** stand above the list with `Approve` and `Decline` in place. On a baba's or a skill's page they float over it.
- **New baba:** under the list, every skill whose blueprint has a screen. A click always opens a new baba, never an existing one. `Other skills` unfolds the rest, and each leads to its own page. In a home without babas, `New baba` with a line about each skill is the page. A home without skills says how to add one.
- **Names.** A baba is called by the name the person or an agent gave it, else by its program's title, else by its skill. `Rename` edits it in place; an empty name returns it to the title.
- **Baba bar:** a pill floating over the bottom left of the page. At rest it shows only the home's avatar and, in a baba, that baba's avatar; hover, keyboard focus, or a first touch unfolds every open baba with its name. The home comes first and cannot be closed. A baba's avatar is circles mirrored around the centre in half-steps of one hue, derived from the `babaId`.
- **Baba menu** (right-click on a row or in the bar): rename, new baba of its skill, show skill, reset, undo reset, reload, pop out, copy id, close, delete. A right click on the home's avatar opens `Audit`, `Settings`, `Copy path`, and `Exit`.
- **Skill page:** the skill's promptware, with its own `Audit` and `Settings`, and a way to open its latest baba.
- **Top bar:** breadcrumbs (`<home> / <skill> / …`), the page's own tools, `Settings`, and `Exit` back to the picker, where a home can be removed from the list. The home page adds a plain `Audit` link. `Settings` is the one modal, for the home or, on a skill's page, for that skill.
- **Keyboard:** `Cmd/Ctrl+K` goes home, and from home back to the last baba. On the home page the arrow keys move over babas and skills and `Enter` opens. Past twelve babas the list folds the older ones and gains a search field, and typing anywhere finds.
- **Several babas per skill:** each `(home, skill)` pair supports `1..N` babas with an explicit `babaId` (`baba open <skill> [--id <babaId>]`, `baba <babaId> … --gen N`). A bare skill name fails and lists the babas there are.
- **Reset and undo:** `reset` keeps the state it clears in `resets/<babaId>.save.json`, one per baba, and `undo` puts it back, keeping any work done since in its place. Both advance `gen` strictly monotonically (`409 Conflict` for stale callers).
- **Skill settings:** a skill with `"settings": true` in `surface.json` registers a `Settings` component via `mountBabaUi(Baba, { settings })`, rendered in a lease-free cross-origin iframe (`?__view=settings`) and backed by `skills.<name>` in the 3-layer `settings*.json` files.

### Why Subdomain Origins Matter

- **Root-relative everything**: vendor libraries, ES modules, CSS, fonts, WASM binaries, Web Workers, and SPA routers all resolve cleanly at `/` with zero path-rewriting hacks.
- **True origin boundary**: browser `localStorage`, IndexedDB, caches, and cookies are isolated per `(session, skill)` — one skill cannot read another skill's origin storage or forge another skill's RPC token.
- **Decoupled skill builds**: skills own their own build (`scripts/build-skills.ts` for bundled skills, or any toolchain matching project preferences), compiling split `dist/surface.js` (Phase 1) and optional `dist/ui.js` (Phase 2). The Go host only serves, hashes, watches (`SKILL.md`, `references/`, `dist/`), and executes `dist/`.

---

## 3. Uniform Skill Model & Two-Phase Boot

Interactive visual skills and headless automation scripts share **one uniform contract**.

### Skill Directory Shape

```text
<skill-dir>/
├── SKILL.md           # Agent-facing intent, taste, and when to invoke
├── surface.json       # Manifest: name, entry, dist, capabilities, description
├── surface.ts         # Phase 1: domain state + window.__surface (required)
├── ui/                # Phase 2: optional browser UI (React, Three.js, Canvas, vanilla...)
└── dist/              # Packed production bundle (hashed to mark reloads and stale journal entries)
```

A **script-only skill** simply omits `ui/`. It still declares `surface.json`, boots `surface.ts` in V8/headless, calls declared `host.*` capabilities, exposes `view`/`act` handles to `baba`, checkpoints state if needed, and is tested black-box via `story()`.

### Two-Phase Boot Sequence

Every skill entry HTML/JS executes two explicit phases inside the browser engine:

1. **Phase 1 — Logic (`dist/surface.js`, unconditional; runs in QuickJS-NG/`wazero` and Real Browser)**:
   - Evaluates `surface.ts`.
   - Connects the daemon lease/RPC channel (when launched by the daemon) and awaits initial `load(snapshot)` if a `save.json` checkpoint exists.
   - Registers the required global contract:
     ```ts
     window.__surface = {
       view(route: string): ViewSnapshot | Promise<ViewSnapshot>
       act(handle: string, payload?: unknown): ActResult | Promise<ActResult>
       dump(): unknown | Promise<unknown>
       load(snapshot: unknown): void | Promise<void>
     }
     ```
   - Signals ready to the Host Daemon.

2. **Phase 2 — Visual UI (`dist/ui.js`, browser-only)**:
   - Guarded strictly by `if (!window.__SURFACE_HEADLESS)` and loaded via `<script type="module" src="/ui.js"></script>` in `dist/index.html` (never imported from Phase 1 `surface.js`).
   - Mounts `ui/` (arbitrary vendor libraries, frameworks, WebGL/Three.js, Canvas, SVG, or vanilla DOM).
   - Obeys **UI-follows-View**: renders only `facts` from `view()`, enables controls only for offered `handles`, dispatches mutations exclusively through `act()` on explicit user gestures, and holds zero shadow domain state.

### View & Action Contract

- **`view(route)`** returns a deterministic, serializable `ViewSnapshot`:
  - `route`: canonical route string (e.g. `"/"`, `"/items/42"`).
  - `title`: short human/agent title for the current route.
  - `facts`: structured, high-signal current truth (kept concise — view byte size is audited).
  - `handles`: explicit map/list of currently valid actions (`name`, `description`, optional input schema/hint). If an action is not valid in the current state, it MUST NOT be offered.
  - `links` (optional): navigable sub-routes from this view.
- **`act(handle, payload)`** attempts one domain transition:
  - **Success (`200`)**: mutates state. Returns `{ ok: true, quiet?: boolean, route?: string, summary?: string }`. Non-quiet mutations increment `gen` and trigger write-through checkpointing.
  - **Refusal (`422`)**: domain invariant or unknown/unoffered handle rejected the action. State is unchanged, `gen` does NOT increment, returns `{ ok: false, status: 422, reason: string }`.
- **`dump()` / `load(snapshot)`**: pure JSON-serializable state snapshot used for write-through checkpointing, lease handoff, crash recovery, and portable "Load Save" transfers.

### The Agent's Side of a Task

§0 defines a baba and what belongs in its state. This section is about how it reads to an agent.

The agent reads the world through the task and attempts every change through it. A **skill** (`SKILL.md`) is a thin harness adapter that brings an agent to the right task, and `ui/` is an optional human window composed from primitives and complexified only on demand. Baba VOSS owns the opinionated contract for how a surface communicates with agents (both in the host/SDK and in `skills/babavoss/references/authoring.md`), so humans steer *what the job does and what they want to see* rather than hand-crafting wire text.

- **Reads**: one read per route, each scoped to the role and altitude standing there (in `review`: `/` every review in one line, `/N` one review, `/N/perspectives/NAME` a reviewer's desk holding only its own findings, `/N/findings/K` one finding whole). A read never carries what its reader must not act on, repeats nothing another fact says, and names an unknown route's neighbours instead of failing silently.
- **Attempts & route context**: a read offers only handles valid for its state and role. `act(handle, payload, context?)` receives `{ route }` when acted from a route (`baba <taskId> /1/perspectives/lean finding ... --gen N`), so handles inherit route-fixed identifiers automatically while still accepting explicit payload arguments.
- **Answers**: a `200` returns a concise `summary` naming what changed and what stands now plus canonical `route`. A `422` refusal names every gap at once (`finding needs where=, summary=`) or the exact legal set (`review #1 has no perspective "clean" — it has: lean, testing`).
- **Opinionated host presentation**: `FormatViewSnapshot` / `FormatViewDiff` (mirrored identically in `sdk/core/diff.ts` for `story()` specs) renders structured arrays/objects line-by-line instead of one-line JSON walls, sorts required handle parameters before optional (`?`), includes full handle signatures on diff additions/changes, and omits prior blobs on large fact edits.
- **Browser UI decoupling**: tasks with scoped agent reads serve full UI state on `/ui` (or any dedicated UI route). `useSurface(route)` stays pinned to its own route automatically: when an agent pushes a view for a different route, the UI refreshes its own route rather than flashing or losing state.

---

## 4. Single Active Leader Lease

For any task (`taskId`), the Host Daemon enforces a **Single Active Leader Lease**. Exactly one VM instance owns mutation authority at any moment.

```text
                ┌─────────────────────┐
                │        IDLE         │  (state on disk in save.json)
                └──────────┬──────────┘
                           │
         ┌─────────────────┴─────────────────┐
         │ baba CLI request                  │ person opens browser tab
         ▼                                   ▼
┌─────────────────────┐             ┌─────────────────────┐
│   HEADLESS LEADER   │ ──tab opens─▶│   BROWSER LEADER    │
│     (QuickJS)       │  drain+stop │   (Real Browser)    │
└──────────┬──────────┘             └──────────┬──────────┘
           │ idle timeout /                    │ ▲
           │ shutdown                          │ │ 2nd tab: follower
           ▼                                   │ │ (or steals lease,
┌─────────────────────┐                        │ │  demoting prior
│        IDLE         │◀── last tab closes ────┘ │  leader)
└─────────────────────┘                          ▼
                                    ┌─────────────────────┐
                                    │   BROWSER FOLLOWER  │
                                    │ (renders live view, │
                                    │  proxies gestures)  │
                                    └─────────────────────┘
```

### Lease Transitions

1. **Cold start (CLI first)**: Daemon starts `HeadlessRuntime` for `taskId`, passes `save.json` via `load()`, grants leader lease, serves `view`/`act`.
2. **Human takes over (tab opens while headless is leader)**:
   - Daemon pauses incoming mutations for `taskId` (brief single-flight queue).
   - Drains in-flight `act`, calls `dump()`, writes `save.json`, and terminates the headless runtime instance.
   - Issues a fresh `launchToken` and leader lease to the real browser tab; hydrates it from the flushed `save.json`.
   - Resumes queued requests against the real browser tab (the human sees agent actions animate live in real time).
3. **Second browser tab opens**:
   - By default connects as a **follower**: receives pushed `view` updates and forwards user gestures (`act`) through the daemon to the current leader.
   - May explicitly request **lease steal**: daemon demotes the prior tab to follower, flushes `dump()` → `save.json`, and promotes the requesting tab to leader.
4. **Last browser tab closes**:
   - Daemon already holds the latest write-through `save.json` from the last non-quiet `gen++` (and accepts a final best-effort flush on `beforeunload`/socket close).
   - Lease returns to `IDLE`. The next `baba` call boots `HeadlessRuntime` from `save.json` seamlessly.
5. **Human-first opening (tab opens before agent touches the skill)**:
   - Person opens a skill from its workspace's skills page (`http://localhost:7777/<workspace>`).
   - Browser tab becomes leader immediately; daemon records a pending notice `opened by person: <skill> (<taskId>)` (and similarly `closed by person: <skill> (<taskId>)` on tab close).
   - On the agent's very next `baba` call, the daemon attaches the notice to the response envelope so the agent learns immediately what the person opened.

---

## 5. Write-Through Checkpointing (`save.json`)

Every non-quiet mutation executes an atomic write-through sequence before the daemon returns `200`:

1. Leader executes `act(handle, payload)` and returns `{ ok: true, quiet: false }`.
2. Daemon increments `gen` (`gen = gen + 1`).
3. Daemon calls `dump()` on the leader.
4. Daemon writes `{ schemaVersion, taskId, skill, gen, savedAt, state }` atomically (`write temp → fsync → rename`) to:
   ```text
   ~/.babavoss/state/tasks/saves/<taskId>.save.json
   ```
5. Daemon acknowledges the `act` with the new `gen` and pushes updated views to any followers.

### Properties

- **Crash safety**: killing a browser tab or the daemon never loses an acknowledged mutation.
- **Quiet actions**: explicitly ephemeral interactions (`quiet: true`, e.g., switching an inspection tab or toggling a local fold) do not increment `gen` and do not rewrite `save.json`.
- **Names from before the rename**: tasks were called pages through v0.92. Stored records still read: a checkpoint, journal entry or audit event carrying `pageId` (or the audit kind `page`) decodes as a task, and is written back under `taskId`. Skill bundles built against the older SDK keep working: the host also sets `__SURFACE_PAGE_ID`, and the Studio also accepts `baba:page:ready`.
- **"Load Save" portability**: a `save.json` file is self-contained JSON. Copying it into another session (or importing it via CLI/launcher) restores the exact skill state via `load()` — enabling reproducible bug reports, branching experiments, and handoffs between sessions.

---

## 6. Host Calls: Labelled, Measured, and Held on Request

A Task VM reaches the machine only through `host.*` calls. The person trusts the tasks they run, so this boundary is not a security gate. It exists so that every call can be categorized, labelled, measured, and, where the person wants it, held for their answer.

### Capability Surface

Skills declare the file paths they reach in `surface.json`, and a path outside them fails with `E_CAPABILITY_DENIED`. That catches path mistakes and symlink escapes. `host.exec` and `host.net` need no declaration: labels, the audit log, and the person's controls cover them.

| Capability | Purpose | Scope Constraints |
| --- | --- | --- |
| `host.fs.read` | Read files / list directories | Allowed path roots / globs (workspace-relative or explicit paths) |
| `host.fs.write` | Write / create / remove files | Allowed path roots / globs |
| `host.fs.watch` | Subscribe to filesystem change events | Allowed path roots / globs |
| `host.exec` | Execute external binaries | None. One executable name plus an argv array, never a shell string |
| `host.net` | Outbound HTTP/fetch proxied by daemon | None. Absolute `http` or `https` URL |

### Labels

Every host call accepts three optional fields, written by the task's author:

- **`label`**: a short human name, such as `"Post MR comment"`.
- **`kind`**: `read` | `change` (alters something local) | `send` (others will see it) | `run` (starts something).
- **`sensitive: true`**: keeps the call's arguments and URL query out of the audit log.

The host never guesses a kind and has no argument pattern rules. A call without these fields still works and is recorded as unlabelled.

### Cause

Each call is linked to the operation that caused it: the actor, and the act handle or view route. The daemon stamps the cause on the `view`/`act` it sends to the VM, and the injected bridge returns it on every `host.*` call made while that operation runs, so older bundles are linked too. A call made after a timer or another untracked wait has no known cause. It is recorded with actor `system`, never with a guess.

### Controls (`settings.calls`)

The person decides which calls need them. Controls live in the 3-layer settings hierarchy:

```json
{
  "calls": {
    "kinds": { "run": { "agent": "ask" } },
    "labels": { "Post MR comment": { "agent": "auto", "person": "off" } }
  }
}
```

- **Values**: `auto` runs, `ask` holds the call for the person, `off` never runs it. Studio names them `Automatic`, `Ask me`, and `Off`.
- **Two values per rule**: `agent` applies to calls an agent caused, `person` to every other call. While an agent's operation is in flight, a call of unknown cause follows the `agent` value.
- **Precedence**: the label's value, then the kind's value, then the default. Labels are shared by all skills.
- **Defaults**: everything is `auto`, except a `send` caused by an agent, which is `ask`. A call with neither label nor kind is always `auto`.

### Held Calls

1. The daemon keeps a held call in memory and pushes `calls_changed` to Studio, which shows its label, target, and cause with `Approve` and `Decline` above every view of its workspace. Other workspaces show only a dot.
2. Waiting does not count against the call's own timeout and is recorded apart from its latency (`waitMs`). The task stays usable meanwhile.
3. The agent whose act waits gets `202 Waiting` (CLI exit code `4`) naming the call and where to approve it. It must not repeat the act. Its next `baba` command reports how the act ended.
4. `Decline` rejects the call in the task with `E_DECLINED`; a call turned off rejects with `E_OFF`.
5. If the daemon restarts or the task closes, the held call is dropped and never runs. A daemon restart also loses the notice of how the act ended.

`GET /__api/calls` lists held calls; `POST /__api/calls/<id>` with `{ approve }` answers one.

### Browser Boundary

The task page's CSP sets `connect-src` to its own origin, including the RPC WebSocket. Page code reaches anything else through `host.net`, so measurement is complete.

### Per-Launch-Token WebSocket RPC

1. When assigning a lease, the Host Daemon mints a cryptographically random `launchToken` bound to `(taskId, skill, leaseId)`.
2. The Skill VM opens `ws://<skill>.<taskId>.localhost:7777/__surface/rpc?token=<launchToken>`.
3. Every `host.*` RPC request includes `{ id, method, params, cause? }`.
4. The Host Daemon checks the lease, checks file paths against the declared scope (canonicalized `realpath` inside allowed roots, no symlink escape), and then applies the person's control.
5. The Host Daemon records the outcome in `audit/<taskId>.jsonl` and returns the result or a typed error.

---

## 7. Agent CLI (`baba`), Net Diffs & Optimistic Concurrency

The agent interacts with Baba Studio strictly through the `baba` CLI (built from `backend/cmd/baba` + `backend/internal/cli`, talking to the Go Host Daemon on `127.0.0.1:7777`).

### Pull-Based Per-Route Net Diffs

- The Host Daemon maintains a per-agent cursor keyed by `(taskId, route)`: `{ lastGen, lastView }`.
- **First read of a route** (or with `--full`): returns the full `ViewSnapshot` (`gen`, `route`, `facts`, `handles`, `links`).
- **Subsequent reads of the same route**: returns a compact **net diff** against `lastView` (changed/added/removed `facts`, changed `handles`, current `gen`). If nothing changed, returns `unchanged (gen N)`.
- This keeps agent context windows lean without relying on brittle push streams.

### `--gen N` Optimistic Concurrency

- Every mutating command carries `--gen N` — the generation the agent last observed.
- Before dispatching `act` to the leader, the daemon checks `currentGen === N`.
- If `currentGen !== N` (for instance, the person edited the state in their browser tab), the daemon does **not** execute the action. It returns **`409 Conflict`** along with the current `gen` and the net diff since `N`.
- The agent reads what the human did and decides whether to re-apply, adapt, or defer.

### `-e` Batching

- `baba -e "..." -e "..."` executes a sequence of read/act operations in a single CLI round-trip.
- Within a batch, each successful non-quiet `act` advances the batch's expected `gen` automatically from the starting `--gen N`.
- Execution stops immediately on the first `409` (stale conflict) or `422` (domain refusal), reporting completed steps plus the stopping error.

### Human-First Notices

- Any person-initiated open/close event since the agent's previous `baba` call is prepended to the next `baba` output (`notice: opened by person: <skill> (<taskId>)` / `closed by person: <skill> (<taskId>)`).
- `baba tasks` / `baba /` lists active tasks (including human-opened ones) alongside their runtime (`browser` | `headless` | `closed`) and `gen`.

---

## 8. Append-Only Audit Log & Self-Diagnostics

Every task maintains an append-only JSONL ledger at:

```text
~/.babavoss/state/audit/<taskId>.jsonl
```

### Recorded Event Schema

Every line is a self-contained JSON record with `ts`, `taskId`, `skill`, `actor` (`agent` | `person` | `system`), `kind`, and metrics:

- `view`: `route`, `gen`, `viewBytes`, `diffBytes`, `latencyMs`.
- `act`: `handle`, `genBefore`, `genAfter`, `status` (`200` | `422` | `409`), `quiet`, `reason` (on `422`), `latencyMs`.
- `syscall`: `capability` (`host.fs.read`, etc.), `target` (sanitized), `label`, `callKind`, `outcome` (`ok` | `failed` | `declined` | `off`), `code`, `exitCode` or `httpStatus`, `resultBytes`, `latencyMs`, `waitMs`, and its cause (`actor`, `handle`, `route`).
  - A labelled `host.exec` records its executable and arguments, truncated. An unlabelled one records only the executable and first two arguments.
  - Obvious credentials are redacted. Headers, bodies, stdout, and stderr are never recorded.
  - Events written before labels existed, with `decision` (`allow` | `deny`), still read.
- `task`: `from`, `to`, `reason` (`cli_wake` | `tab_open` | `tab_steal` | `tab_close` | `idle_evict`).

### Built-In Self-Diagnostics Analyzer

A pure analyzer in `backend/internal/core/` reads `audit/<taskId>.jsonl` (with optional `bundleSha256` and lightweight view/act structural metrics stamped by the daemon — never raw payloads) and flags concrete health and surface-quality signals:

- **View bloat (`view_bloat`)**: routes whose `viewBytes` exceed budget (causing agent context drag).
- **Unstructured facts (`unstructured_fact`)**: non-`/ui` agent routes with a single fact exceeding `1 KB` or nesting depth `> 3`.
- **Unscoped routes (`unscoped_route`)**: distinct non-`/ui` agent routes at the same `gen` returning identical `factsHash` (dumping whole state instead of scoping reads).
- **Diff amplification (`diff_amplification`)**: a single `act` rewriting `≥ 75%` of a `≥ 1 KB` view in one diff (monolithic facts defeating net-diff).
- **Refusal loops (`refusal_loop`) & lying handles (`offered_handle_refused`)**: repeated `422` refusals, distinguishing unoffered handles (agent mistake) from **offered** handles that still refuse (surface lied about legality).
- **Undocumented handles (`undocumented_handle`)**: offered handles missing descriptions or refusing without declared `params`.
- **Vague answers (`vague_answer`)**: `422` refusals with blank/`< 12`-char reasons or `200` acts repeatedly omitting `summary`.
- **Noisy gen churn (`noisy_gen_churn`)**: non-quiet `200` acts advancing `gen` with an empty view diff (missing `quiet: true`).
- **Read storms (`read_storm`)**: 3+ agent reads at the same `gen` without acting, or repeated `--full` fallbacks on one route.
- **Conflict churn (`conflict_churn`)**, **slow paths (`slow_path`)**, and **capability friction (`capability_denied`)**.

### Agent Journal

Telemetry is exhaust; the journal is testimony. It holds what only the agent knows: what it expected a skill to do, and what happened instead.

- **One verb**: `baba <taskId|skill> journal "<text>"` writes an entry; `baba [taskId|skill] journal` reads them back. A skill needs no open task, and no surface: plain promptware takes entries too. The agent supplies only text (one line, at most 600 runes). There are no categories, no severity, no threads, no edit, no delete.
- **The rest is stamped**: `ts`, `skill`, `taskId`, `gen`, `actor`, `projectDir` (the checkout), `session` (`claude:<id>`, `codex:<id>`, or `t3:<id>`, read from the environment, so a reader can open the transcript), `bundleSha256`, and `after` — the last `422`, `409`, or scope denial on that task within 15 minutes — so an entry joins the audit trail without the agent describing it.
- **Invited at the moment of friction**: when an agent's refusal streak on one handle, or its conflict streak on one task, reaches the analyzer's threshold (`refusalLoopCount`, `conflictChurnCount`), that one `act` response carries `journalInvite: true` and the CLI prints the verb. A `200` resets the streak. No invite is sent while audit recording is paused.
- **No resolved state**: an entry is `stale` — derived on read, never stored — when its `bundleSha256` differs from the skill's current bundle in the checkout it was written in. Rebuilding the skill is what answers the journal.
- **One journal per project**: `~/.babavoss/state/journals/<repo>-<hash>.json`, shared by every worktree of the repository, so an entry outlives its worktree and never dirties a repository. Work outside a project goes to `~/.babavoss/state/journal.json`. Each file is schema-versioned and holds the newest 500 entries.
- **API**: `POST /__api/journal` (`{ target, text, projectDir, session }`), `GET /__api/journal?target=`, and `journal` on the `/__api/audit` response.

### Studio Audit Screen

The Audit page (`/audit`, `/skills/<skill>/audit`) is the record of what happened. It gives no score and no verdict. In this order:

- **Waiting calls**, with `Approve` and `Decline` in place.
- **Host calls**: grouped by kind and label, with count, failures, and typical duration, and the person's control for agent-caused and other calls beside each row. A change is written to the layer the view edits.
- **Journal**: the agent's entries, newest first, each with the trouble it followed. Entries written before the last rebuild are dimmed.
- **Worth a look**: the analyzer's findings as one-line rows, the most serious first.
- **Events**: one plain line per event under its day: which baba, who did what, when, and its trouble in words (`Out of date`, `Refused`, `Failed`, `Not allowed`, `Slow`, `Large`). Equal neighbours fold into one line with a count; so do a baba's own repeated calls when a few other lines stand between them. The list filters by changes, by trouble, and by typing.

A time window (all, 24 hours, 1 hour) applies to host calls, the journal, and events. Recording, its limits, and the layer they are written to are in one menu of the top bar.

---

## 9. Runtime State Layout (`~/.babavoss/`)

**Stopping the OS service stops only the daemon** (`KillMode=process`, `AbandonProcessGroup`): a process a task launched in the background, like a dev server, outlives a restart or an update of Studio.

All runtime state lives outside project repositories so git working trees stay clean. The root path defaults to `~/.babavoss` and is overridable via `BABAVOSS_HOME`, or the older `SURFACE_HOME` (mandatory in tests: `BABAVOSS_HOME=$(mktemp -d) SURFACE_PORT=0`).

```text
~/.babavoss/
├── config/
│   ├── settings.json                        # User-level studio appearance & preferences
│   ├── audit.json                           # User-level audit settings
│   └── projects.json                        # Registered workspace projects
├── state/
│   ├── tasks/
│   │   ├── open.json                        # Open tasks per workspace (persisted across daemon restarts)
│   │   ├── saves/<taskId>.save.json         # Atomic write-through checkpoints
│   │   └── resets/<taskId>.save.json        # What the last reset of a task cleared, for one undo
│   ├── audit/<taskId>.jsonl                 # Append-only audit & telemetry ledger
│   ├── journals/<repo>-<hash>.json          # Agent journal per project, shared by its worktrees
│   └── journal.json                         # Agent journal for work outside a project
└── runtime/
    ├── daemon.json                          # Active daemon pid, port, version, local auth token
    └── logs/daemon.log
```

---

## 10. Black-Box Skill Testing (`story()`)

Skills are verified exclusively through their public contract using the `story()` harness:

- Boots the skill's `surface.ts` in V8/headless (`window.__SURFACE_HEADLESS = true`) against **mock `host.*` capability handlers**.
- Actors (`agent`, `person`) only call `view()`, `act()`, `dump()`, and `load()` — **internal skill state is never imported or inspected directly**.
- Verifies:
  1. Offered `handles` match valid state transitions (invalid actions return `422` and leave `gen` unchanged).
  2. Stale `--gen` returns `409`.
  3. `dump()` → fresh VM → `load()` reproduces identical `view()` output.
  4. Undeclared `host.*` calls are denied cleanly.

---

## 11. Repository & Hexagonal Layer Map

```text
backend/
├── cmd/baba/                     # Static Go binary entrypoint (CGO_ENABLED=0)
└── internal/
    ├── contracts/                # Layer 0: Go protocol schemas, error codes, port interfaces
    ├── core/                     # Layer 1: Pure Go domain logic (lease machine, scopes and call controls, net-diff, concurrency, diagnostics)
    ├── salience/                 # Layer 1: Salience GFM 5-level microscope parser, analyzer, promptware workspace scanner
    ├── adapters/
    │   ├── stores/               # Layer 2: ~/.babavoss & 3-layer .baba/ file adapters, skill discovery, dist/ SHA-256 hasher
    │   ├── capabilities/         # Layer 2: host.* executors, symlink-safe scopes, and audit targets
    │   ├── headless/             # Layer 2: HeadlessRuntime adapters (QuickJS-NG via wazero)
    │   ├── watcher/              # Layer 2: Conventional fsnotify SkillWatcher (SKILL.md, references/, dist/)
    │   ├── service/              # Layer 2: OS user-service adapters (systemd --user / launchd)
    │   └── fspicker/             # Layer 2: Git repo/worktree discovery, folder browser, OS picker wrapper
    ├── daemon/                   # Layer 2: Host Daemon HTTP/WS/SSE server (127.0.0.1:7777, *.localhost router)
    │   └── studioembed/          # Layer 2: //go:embed pre-built Studio UI assets & HTML bootstrapper
    └── cli/                      # Layer 3: Thin `baba` CLI parser, commands, and formatting
frontend/                         # Layer 3: React + Tailwind v4 Baba Studio SPA (built into backend/internal/daemon/studioembed/assets/)
└── skills/salience/              # Frontend Salience 5-level zoom grammar & view types
sdk/
├── contracts/                    # Layer 0 (TS SDK): Protocol & manifest types for skills & browser client
├── core/                         # Layer 1 (TS SDK): `story()` black-box test harness, net-diff & policy helpers
├── client/                       # Layer 3 (TS SDK): Browser helper SDK (boot, host.* RPC client, follower bridge)
└── ui/                           # Layer 3 (TS SDK): Opt-in Tailwind v4 + shadcn UI kit (`babavoss/ui`)
scripts/                          # Studio embed & split skill dist builders (`build-studio.ts`, `build-skills.ts`)
skills/                           # Layer 4: Bundled skills (`babavoss`, `explorer`, `imagine`, `review`, `verification`)
site/                             # Public landing site (`babavoss.org`)
docs/                             # Architecture and protocol design documentation (`DESIGN.md`)
tests/                            # Layer 4: TS SDK, story(), frontend zoom, and black-box ./dist/baba E2E specs
.agents/skills/                   # Repo-local skill symlinks into `skills/`
```
