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

The model above leads. Sections 2.1, 2.2, 4, 5, 7, 8, and 9 still use older words: *task* is a baba, *workspace* is a home, *handle* is an action, `gen` counts changes, and a *save* is a baba's state.

| Model | Code today |
| --- | --- |
| Blueprint, and rule 1 | a task has state only; its code is whatever the skill's `dist/` holds now |
| Rule 2 | one leader per task inside one daemon (§4); two daemons do not see each other |
| Rule 3 | open tasks reload on new code, with no old code to fall back to |
| Rules 4 and 5 | a skill's view gives the title, and the last change is not kept |
| Rule 6 | a task is saved when it is closed or left, even if nothing in it changed |
| Rule 9 | the home page lists skills and an audit score |
| Babas in the home | state lies in `~/.babavoss/state/tasks/saves/` |

---

## 1. The Host and the Babas

A script is invisible to the person. An app is invisible to the agent. A baba is one program that both use, so the system has two sides with one narrow boundary between them.

| Side | What it is | What it may do | What it does |
| --- | --- | --- | --- |
| **Host** | one Go binary on `127.0.0.1:7777` (`CGO_ENABLED=0`), with Studio embedded | everything the person's account may do | finds skills, serves Studio and each baba's page, decides which runtime runs a baba, saves state, keeps blueprint state, executes `host.*` calls under the person's controls, records the audit log, and answers the CLI |
| **Baba** | a skill's built program (`dist/blueprint.js` and an optional `dist/ui.js`) in a browser tab or in QuickJS | nothing by itself | holds its state, answers `view(route)`, accepts or refuses `act(action, payload)`, hands its state over with `dump()` and takes it back with `load(state)`, and reaches the machine only through `host.*` |

### Without a Tab

When no tab runs a baba, the host runs it behind the `HeadlessRuntime` port (`backend/internal/contracts/`). Its one adapter is QuickJS-NG inside a WebAssembly sandbox (`fastschema/qjs` on `wazero`, pure Go). It loads only `dist/blueprint.js`, sets `window.__BABA_HEADLESS = true`, stubs the browser globals, and needs no Node, no Bun, and no other binary.

---

## 2. Addresses & Origins (`*.localhost:7777`)

Browsers resolve every `*.localhost` name to this computer (RFC 6761), so each baba gets an origin of its own without any setup.

| URL | What it serves |
| --- | --- |
| `http://localhost:7777/` | **Home picker:** every home by name, with git worktrees under their repository, and the folders on this computer that can be added. No baba runs here. |
| `http://localhost:7777/<home>/…` | **Baba Studio** for one home. `…/babas/<babaId>` shows one baba in a frame; the other pages are described in 2.2. |
| `http://<skill>.<babaId>.localhost:7777/` | **One baba's page:** the skill's `dist/`, served at the root `/`. Its CSP lets only Studio frame it (`frame-ancestors http://localhost:7777`) and lets it connect only to itself (`connect-src`). |
| `ws://<skill>.<babaId>.localhost:7777/__baba/rpc?token=<launchToken>` | **The line between a baba and the host:** the host asks for `view`, `act`, `dump`, and `load`, and the baba makes its `host.*` calls. |

### 2.1 One Browser Tab, One Workspace

- **The URL alone decides the workspace.** The first path segment is always the workspace name (its `slug`), and nothing else picks one: no cookie, no last-used fallback. `/` shows the picker. An unknown name shows the picker and says so. A git worktree is its own workspace.
- **One shared daemon, isolated tabs.** A tab asks the daemon only for its own workspace (`?project=<slug>` on events, tasks, projects, and calls) and receives only its tasks and events, plus a count of calls waiting elsewhere, shown as a dot on the workspace's tab and on `Exit`. Two browser tabs can host two workspaces at once.
- **Switching suspends.** `Exit`, in the top bar of the workspace's own pages, leads back to the picker in the same tab. Before leaving, `POST /__api/suspend` writes each live task's `save.json`; then the page unloads and its tasks with it. They stay recorded in `open-tasks.json`, so the task bar comes back when the person returns, and an agent can go on with them headless meanwhile. If a held call would be lost, the person confirms first. Modifier-click opens the picker in another browser tab and suspends nothing.
- **One exception:** `Audit` of the home folder's workspace (`~`) can show all workspaces.

### 2.2 Studio Today

- **Task bar:** a pill floating over the bottom left of the page. At rest it shows only the workspace's avatar and, in a task, that task's avatar; hover, keyboard focus, or a first touch unfolds every open task with its name. The home tab comes first and cannot be closed, then one tab per live task of the workspace, with its avatar (circles mirrored around the centre in half-steps of one hue, derived from the `taskId`) and skill name.
- **Tab menu** (right-click; it opens above the tab, left-aligned): reset, undo reset, reload, pop out, copy, close, delete, `Show in babavoss`, `New tab`. A right click on the workspace's avatar opens `Audit`, `Settings`, `Copy path`, and `Exit`.
- **Home tab:** the workspace's skills page, one list of every skill with its open and saved tasks counted. A row opens the skill's Promptware, play continues its latest task or starts the first, and unfolding a row lists its tasks and `New task`. Above the list, an audit widget shows the clean rate and opens the `Audit` page.
- **Top bar:** breadcrumbs (`<workspace> / <skill> / …`), the page's own tools, `Settings`, and `Exit` back to the picker, where `Remove workspace` lives. `Settings` is the one modal, for the workspace or, on a skill's page, for that skill.
- **Keyboard:** `Cmd/Ctrl+K` goes home, and from home back to the last task.
- **Several tasks per skill:** each `(workspace, skill)` pair supports `1..N` tabs with an explicit `taskId` (`baba open <skill> [--id <taskId>]`, `baba <taskId> … --gen N`). A bare skill name fails and lists the available tabs.
- **Reset and undo:** `reset` keeps the state it clears in `resets/<taskId>.save.json`, one per task, and `undo` puts it back, keeping any work done since in its place. Both advance `gen` strictly monotonically (`409 Conflict` for stale callers).
- **Skill settings:** a skill with `"settings": true` in `surface.json` registers a `Settings` component via `mountBabaUi(Task, { settings })`, rendered in a lease-free cross-origin iframe (`?__view=settings`) and backed by `skills.<name>` in the 3-layer `settings*.json` files.

### Why Each Baba Has Its Own Origin

- **Everything resolves at `/`:** libraries, modules, fonts, WASM, workers, and routers work without rewriting a path.
- **The browser keeps babas apart:** `localStorage`, IndexedDB, caches, and cookies belong to one baba, and no baba can use another's launch token.
- **Skills build themselves:** `scripts/build-skills.ts` builds the bundled ones, and any other tool may build yours. The host serves, hashes, watches, and runs `dist/`. It never compiles.

---

## 3. Skills, Blueprints & Programs

A skill with a screen and a skill without one follow the same contract. The second just has no `ui/`.

```text
<skill-dir>/
├── SKILL.md           # for the agent: when to use the skill, and how to judge
├── blueprint.json     # name, entry, dist, description, and the file paths it reaches
├── blueprint.ts       # the program: state and window.__baba (required)
├── ui/                # the person's screen (optional; React, Three.js, Canvas, anything)
└── dist/              # what the host runs, built from the above
```

A skill built before blueprints keeps working: the host also reads `surface.json`, `dist/surface.js`, `window.__surface`, and `handles` in a view.

### How a Program Starts

1. **The program, always.** The runtime evaluates `dist/blueprint.js`, which sets one global. If the baba has state, the host then calls `load(state)`.
   ```ts
   window.__baba = {
     view(route: string): BabaView | Promise<BabaView>
     act(action: string, payload?: unknown, context?: { route?: string }): ActResult | Promise<ActResult>
     dump(): unknown | Promise<unknown>
     load(state: unknown): void | Promise<void>
   }
   ```
2. **The screen, only in a browser.** `dist/index.html` loads `dist/ui.js` as a second script, and it mounts only when `window.__BABA_HEADLESS` is not set. `blueprint.js` never imports it. The screen shows only `facts` from the view, enables a control only while its action is offered, acts only on a person's gesture, and keeps no copy of the state.

### Views & Actions

- **`view(route)`** says what is true now and changes nothing in the baba:
  - `route` and `title`: where this is, and a short name for it.
  - `facts`: what matters here, kept small. The audit log measures the size.
  - `actions`: what can be done now, each with a `name`, a `description`, and its `params`. An action that cannot succeed is not offered.
  - `links` (optional): the routes one step further.
- **`act(action, payload, context)`** tries one action:
  - **Accepted (`200`):** `{ ok: true, quiet?, route?, summary? }`. The change advances `gen` and is saved. `quiet: true` marks something not worth saving, such as switching a tab, and does neither.
  - **Refused (`422`):** `{ ok: false, status: 422, reason }`. The state and `gen` stay as they were.
- **`dump()` and `load(state)`** move the whole state as JSON: to disk, to another runtime, and back.

### The Agent's Side

The agent reads and changes the work through the baba. `SKILL.md` brings it to the right one. The person decides what the baba does and what they want to see, and never has to design the text an agent reads. These rules cover that text, and `skills/babavoss/references/authoring.md` teaches them.

- **One read per route,** for one role and one level of detail. In `review`, `/` is every review in one line, `/N` is one review, `/N/perspectives/NAME` holds only that reviewer's own findings, and `/N/findings/K` is one finding whole. A read leaves out what its reader must not act on, says nothing twice, and answers an unknown route with the routes that exist.
- **The route fills in the rest.** An action taken at a route (`baba <babaId> /1/perspectives/lean finding … --gen N`) gets that route in `context`, so its ids need not be repeated.
- **Answers teach the next call.** A `200` says what changed and what stands now. A `422` names every gap at once (`finding needs where=, summary=`) or every legal value (`review #1 has no perspective "clean" — it has: lean, testing`).
- **The host formats the text,** the same in Go and in `sdk/core/diff.ts` for `story()` specs: lists line by line, required params first, and whole signatures for actions that appear or change.
- **The screen has its own route.** A baba whose agent reads are split by role serves the full picture on `/ui`. `useBaba(route)` stays on its route when an agent looks at another one.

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

A baba reaches the machine only through `host.*` calls. The person trusts the babas they run, so this boundary is not a security gate. It exists so that every call can be labelled, measured, and, where the person wants it, held for their answer.

| Call | What it does | Limit |
| --- | --- | --- |
| `host.fs.read` | reads a file or lists a folder | paths declared in `blueprint.json` |
| `host.fs.write` | writes, creates, or removes a file | paths declared in `blueprint.json` |
| `host.fs.watch` | reports file changes | paths declared in `blueprint.json` |
| `host.exec` | runs a program | one executable and its arguments, never a shell string |
| `host.net` | makes an HTTP request from the host | an absolute `http` or `https` URL |
| `host.blueprint.read`, `write`, `watch` | reads, writes, and follows the blueprint state of the baba's own skill in its own home (§0) | always this one file |

A path outside the declared ones fails with `E_CAPABILITY_DENIED`, symlinks resolved. That catches mistakes. The other calls need no declaration.

### Blueprint State

- The host labels these calls itself: `Read blueprint state` and `Watch blueprint state` are a `read`, `Change blueprint state` is a `change`. They are recorded and controlled like every other call.
- `version` is a hash of the content, and empty while there is no file. Writing what is already there changes nothing.
- `watch` reports `{ version }` after the file has settled, whoever wrote it: another baba, git, or an editor. The host then asks a baba in a browser for its view again, so its screen follows without further code.
- A file that is not valid JSON, for example with an unresolved merge conflict, fails to read with `E_BROKEN_STATE` and the line. The host refuses to write over it until somebody repairs it.

### Labels

Every host call accepts three optional fields, written by the skill's author:

- **`label`**: a short human name, such as `"Post MR comment"`.
- **`kind`**: `read` | `change` (alters something local) | `send` (others will see it) | `run` (starts something).
- **`sensitive: true`**: keeps the call's arguments and URL query out of the audit log.

The host never guesses a kind and has no argument pattern rules. A call without these fields still works and is recorded as unlabelled.

### Cause

Each call is linked to what caused it: who, and through which action or view. The host sends this cause along with every `view` and `act`, and the injected bridge returns it on each `host.*` call made while that operation runs, so older bundles are linked too. A call made after a timer or another untracked wait has no known cause. It is recorded with actor `system`, never with a guess.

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

1. The host keeps a held call in memory. Studio shows its label, target, and cause with `Approve` and `Decline` above every page of its home. Other homes show only a dot.
2. Waiting does not count against the call's own timeout and is recorded apart from its latency (`waitMs`). The baba stays usable meanwhile.
3. The agent whose action waits gets `202 Waiting` (CLI exit code `4`), naming the call and where to approve it. It must not repeat the action. Its next `baba` command reports how it ended.
4. `Decline` rejects the call in the program with `E_DECLINED`. A call that is turned off rejects with `E_OFF`.
5. If the host restarts or the baba closes, the held call is dropped and never runs. A restart also loses the notice of how the action ended.

`GET /__api/calls` lists held calls; `POST /__api/calls/<id>` with `{ approve }` answers one.

### How a Call Travels

1. When a runtime takes a baba, the host creates a random `launchToken` bound to that baba, its skill, and this one launch. The page uses it to open its WebSocket.
2. The page's CSP allows no other connection, so everything that leaves it is a `host.*` call and is measured.
3. A call is `{ id, method, params, cause? }`. The host checks that the sender still runs the baba, checks file paths, and applies the person's control.
4. The host runs the call, records the outcome in the baba's audit log, and answers with the result or a typed error.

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

The Audit page (`/audit`, `/skills/<skill>/audit`) reads as one figure built on one metric, **clean rate**: the share of operations (`view`, `act`, `syscall`) that went through without trouble (`409` conflict, scope denial, `422` refusal, slow, heavy view).

- **Verdict**: the clean rate, a status dot with a three-word verdict, and the change between the earlier and later half of the window.
- **Pulse**: operations are folded oldest → newest into up to 36 equal-count columns (activity order, so idle gaps never flatten the picture). A single rolling clean-rate line sits above one status strip per skill (per handle / capability / view route when skill-scoped). Clean cells stay neutral; colour is reserved for trouble (`friction` amber, `blocked` red). Reload markers show where a rebuilt skill landed, so improvement after feedback is visible as trouble fading to the right of a marker. Journal markers show where the agent spoke up; hovering the column quotes it.
- **Vitals**: speed, payload, and activity as plain numbers with a neutral sparkline.
- **Host calls**: grouped by kind and label, with count, failures, and typical duration, and the person's control for agent-caused and other calls beside each row. A change is written to the layer the view edits.
- **Journal**: the agent's entries, newest first, each with the trouble it followed. Entries written before the last rebuild are dimmed.
- **Worth a look**: the analyzer's findings as one-line rows. The raw event trace stays collapsed underneath.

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

## 10. Testing a Skill (`story()`)

`story()` from `babavoss/core` tests a blueprint through its public contract only. A spec never imports or inspects the program's inner state.

- It runs the program without a browser, against **mock `host.*` handlers**.
- `agent` and `person` can only `view()` and `act()`. The harness itself can `dump()` and `load()`.
- `mockBlueprintState()` stands in for blueprint state. Pass one to several stories to test babas that share it, `set()` it to play git, or `break()` it.

A spec shows that:

1. offered actions work, and others are refused with `422` and leave `gen` alone;
2. an old `gen` gets `409`;
3. `dump()` into a fresh program and `load()` gives the same view;
4. a file path that was not declared is denied.

---

## 11. Repository Map

A layer imports only from layers with a lower number. `AGENTS.md` holds the exact rule.

```text
backend/
├── cmd/baba/                     # the binary's entry point
└── internal/
    ├── contracts/                # Layer 0: wire and file types, error codes, port interfaces
    ├── core/                     # Layer 1: pure rules: leases, path scopes, call controls, blueprint state format, diffs, diagnostics
    ├── salience/                 # Layer 1: reads and checks promptware
    ├── adapters/                 # Layer 2
    │   ├── stores/               #   files in the data folder and in .baba/, skill discovery, dist/ hashes
    │   ├── capabilities/         #   runs host.* calls, blueprint state among them
    │   ├── headless/             #   QuickJS runtime
    │   ├── watcher/              #   watches each skill's SKILL.md, references/, and dist/
    │   ├── service/              #   auto-start service (systemd, launchd)
    │   └── fspicker/             #   finds repositories and worktrees, browses folders
    ├── daemon/                   # Layer 2: the host's HTTP, WebSocket, and event server
    │   └── studioembed/          #   the built Studio, embedded
    └── cli/                      # Layer 3: the `baba` command
frontend/                         # Layer 3: Baba Studio (React, Tailwind v4)
sdk/
├── contracts/                    # Layer 0: types of the program, its manifest, and the wire
├── core/                         # Layer 1: defineBlueprint(), story(), diffs, call rules
├── client/                       # Layer 3: connects a page to the host
└── ui/                           # Layer 3: the optional UI kit (`babavoss/ui`)
scripts/                          # builds Studio and the bundled skills
skills/                           # Layer 4: babavoss, explorer, imagine, review, verification
tests/                            # Layer 4: SDK and frontend specs, and end-to-end specs against ./dist/baba
site/                             # babavoss.org
docs/                             # this document
.agents/skills/, .claude/skills/  # links into skills/, for agents working on this repository
```

Each SDK entry has a `legacy.ts` with the names it had before babas, all deprecated, so skills in other projects still compile.
