# babavoss — Architecture & Design

> **A baba is living software that you and AI share.**
>
> **A voss is what keeps it alive.**

babavoss is the two together: babas, and the voss that runs them.

- **Living** means it remembers, it can do things, and it belongs to no single mind: a person and any agent can pick it up, and it outlasts every chat.
- **Keeping it alive** means birth (blueprints spawn babas), life (the voss wakes them, runs each in one place at a time, and updates them safely), and contact (it connects them to people, agents, and the world, and records what passes between them).
- **The test for every feature:** does it help babas be born, live, or make contact? If not, it does not belong here.

A voss (`127.0.0.1:7777`) runs the babas of one machine, shows them to a person in **Baba Studio**, and gives agents the same babas through the `baba` CLI.

Design leads code. Every module, wire message, and file layout must match the invariants and vocabulary in this document.

## 0. The Model

**A baba is a stateful program: code and that code's state, kept together as one thing.** It is the core. Everything else makes it, runs it, or connects someone to it.

**A voss is the stateful program that runs babas on one machine.** It stands between them and that machine.

```text
 agent  ── skill + baba CLI ──┐
                              ├──▶  VOSS  ──runs──▶  BABA  (code + state)  ◀── a blueprint makes it
 person ── Baba Studio ───────┘      │               in its home
                                     ▼
                         machine: files, programs, network
```

| Word | Meaning |
| --- | --- |
| **Baba** | One instance: its own code and its own state, under one id. It has a name and an avatar from its birth. |
| **State** | What a baba remembers. |
| **View** | What a baba shows: a screen for the person, text for an agent. Any number of browser tabs can show the screen at once. |
| **Action** | What a person or an agent can do to a baba. It accepts or refuses. |
| **Change** | An accepted action that altered the state. |
| **Blueprint** | What makes babas. It gives a new one its code, its first state, its name, and its avatar. |
| **Blueprint state** | State that belongs to the blueprint, shared by all its babas in a home. |
| **Home** | The folder a baba lives in. A git worktree is its own home. |
| **Voss** | What keeps babas alive on one machine: it wakes them, saves them, updates them, and connects them to people, agents, and the machine. |
| **Awake, asleep** | A baba is awake while the voss runs its code, and asleep on disk otherwise. A browser tab never runs it. |
| **Skill** | The agent's adapter. It tells an agent when to make a baba and how to use it well. |
| **Baba Studio** | The person's adapter, and the voss's own screen: it shows babas and takes clicks. |
| **`baba` CLI** | The voss's side for agents: the same babas and actions as text. |

- **Adapters know the baba, and the baba knows no adapter.** It wakes, shows itself, and lists its actions in a home that has neither its skill nor its blueprint.
- **A blueprint is delivered in its skill's folder,** because that is where harnesses look. That is packaging: the skill is the agent's side, and the blueprint is the baba's.
- **A baba is a machine, not a bot.** People and agents operate it. It never acts on a judgement of its own.

### The Voss

A voss has the shape of a baba, one level up: one continuous state, owned by the code that runs.

| | Baba | Voss |
| --- | --- | --- |
| **State** | its work | its homes, what is open, the person's settings, logs |
| **For the person** | its screen | Baba Studio |
| **For an agent** | its text view | the `baba` CLI |
| **Actions** | its own | open, rename, reset, close, delete |
| **Runs on** | a voss | a machine |
| **Moves** | to any home, on any machine | never: it belongs to its machine |

- **A baba's identity says who it is, and a voss's says where things are.** A baba takes its id, name, and avatar along. A voss has a name and an address, either can change, and no baba depends on them. The voss's name is the first part of every address on it (§2.2).
- **A baba owns its state, and the voss does not judge it.** The baba's code decides what is accepted. The voss runs that code, saves the result, and knows nothing about the work.
- **A baba asks the voss for everything outside itself.** In a program, the voss is `host`: `host.exec`, `host.fs.read`, and the other host calls (§6). So a baba need not know what machine it is on.
- **Losing a voss loses no baba.** A new one that is shown the same homes wakes the same babas. Only what the voss itself remembered is gone.

### Rules

1. **Code and state stay together.** Both change over a baba's life, and only as a pair that fits. Its folder is all a voss needs to wake it.
2. **A baba runs once.** One voss runs its code, and every browser tab shows that one run. The claim is written beside the baba, so a second voss does not run it. A claim whose voss is gone is free to take.
3. **A baba follows its blueprint, safely.** When the blueprint gets new code, an awake baba takes it at once and a sleeping one when it wakes. If the new code does not start or does not accept the baba's state, the baba keeps its old code and its state untouched, and says so.
4. **A name says who a baba is, and a title says what it is about now.** A baba is born with a name and an avatar, and it normally keeps both for life. A person or an agent can change them. The title comes from its program and changes with the work.
5. **A baba remembers its last change:** who, what, and when.
6. **A baba is kept once something in it has changed.** One that was only opened leaves nothing behind.
7. **A baba can change its own state while awake, but it never decides.** Judgement belongs to the person and the agents.
8. **State holds the work, not the outside world.** Files, merge requests, and balances are fetched again. The test: delete the state and ask what was lost.
9. **Studio shows babas first.** Blueprints are how a new one is opened.
10. **A baba is portable.** Move its folder to another home, and it goes on there under its id. Copy the folder, and the copy is a baba of its own: it starts with the same code and state, and gets an id, a name, and an avatar of its own.

### Birth

- **The seed is the baba's id.** The blueprint's optional rule, `birth({ seed, taken })`, answers with a `name`, an `avatar`, both, or neither. The voss fills in the rest: a short, soft name that no other baba of the home has, and a rosette of circles in one hue.
- **It happens once.** The voss asks before the baba first wakes and keeps the answer with its state. A later rule is for later babas.
- **A bad rule never stops a birth.** It runs in a sandbox without the voss and has three seconds. If it fails, or answers with a name that is taken or an image that is none, the default is used and the voss's log says why.
- **An avatar is a square SVG** of at most 16 KB, shown only as an image, so it can run nothing.
- **A blueprint has an avatar too:** `avatar.svg` beside `blueprint.json`. Without one, the voss draws a flat mark from the skill's name. The baba's code folder keeps a copy, so the image goes where the baba goes.
- **Together they are one pill:** the blueprint's image on the left, the baba's on the right. Babas with the same left half have the same blueprint.
- **A baba from before births** gets its name and avatar the same way when the voss first sees it. A name somebody gave it stays.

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
| **Reaches other homes** | only if its folder is moved or copied | through commits: each worktree holds its own copy |
| **Holds** | drafts, choices, work in progress | what the project should keep: boards, use cases, decisions |

- **State is the baba's own by default.** It becomes blueprint state only when the program puts it there on purpose, because it then lands in git for everyone to read.
- **Siblings see it at once.** A change to blueprint state reaches every awake baba of that blueprint in the home.
- **A program reads and writes it through the voss:** `host.blueprint.read()` answers `{ state, version }`, `host.blueprint.write({ state, version })` writes the whole state, and `host.blueprint.watch(onChange)` reports every change.
- **An old version is refused.** `version` follows the content. A write that names an older one fails with `E_STALE`, and the program reads again, exactly as an action with an old `gen` does. When git changes the file, awake babas hear of it the same way.
- **Only the voss writes these files.** Blueprint state is written in a stable, readable form (sorted keys, one value per line), so a git diff shows what changed.
- **The voss ignores its own folder:** `babas/` carries a `.gitignore` of `*`, so no repository has to be edited.
- **A baba shares the fate of its home.** Moving the folder moves its babas, and deleting the worktree deletes them.
- **The data folder (`~/.babavoss`) keeps what belongs to no home:** the person's settings, the list of homes, audit logs, journals, and the voss's own files.

### Not Built Yet

- **Whole babas (rule 1):** a program can still run scripts from its skill's folder through `host.exec`. Such a baba wakes in another home, but those scripts are missing there. The code it needs has to travel with it.
- **A voss with an identity:** today a voss is known only by its port and process. It should have an id and a name of its own, at first the machine's name.
- **Vosses that connect:** a person or an agent talks to the voss on their own machine, and it passes requests on to the voss where the baba lives. Three rules hold:
  1. **A baba lives in one place.** It is reached from anywhere or moved, and never kept as synced copies.
  2. **It lives where its work is,** beside the files it is about. Reaching it is the normal case, and moving it is rare.
  3. **Existing tools carry the trust,** such as SSH or Tailscale. A baba can run programs as the person, so a voss never opens itself to a network.

  This is about reaching babas. Babas do not call each other.
- **The name in the code:** the code, its files, and its commands still say `host` and `daemon` for the voss. `host.*` stays, because it is what programs call.

---

## 1. The Voss and the Babas

A script is invisible to the person. An app is invisible to the agent. A baba is one program that both use, so the system has two sides with one narrow boundary between them.

| Side | What it is | What it may do | What it does |
| --- | --- | --- | --- |
| **Voss** | one Go binary on `127.0.0.1:7777` (`CGO_ENABLED=0`), with Studio embedded | everything the person's account may do | finds skills, runs each baba's program, serves Studio and each baba's page, saves state, keeps blueprint state, executes `host.*` calls under the person's controls, records the audit log, and answers the CLI |
| **Baba** | a skill's built program (`dist/blueprint.js`) in a VM of the voss, with an optional screen (`dist/ui.js`) in browser tabs | nothing by itself | holds its state, answers `view(route)`, accepts or refuses `act(action, payload)`, hands its state over with `dump()` and takes it back with `load(state)`, and reaches the machine only through `host.*` |

### Where a Program Runs

The voss runs every baba behind the `HeadlessRuntime` port (`backend/internal/contracts/`). Its one adapter is QuickJS-NG inside a WebAssembly sandbox (`fastschema/qjs` on `wazero`, pure Go). It loads only `dist/blueprint.js`, sets `window.__BABA_HEADLESS = true`, stubs the browser globals, and needs no Node, no Bun, and no other binary.

- **Cost:** a program computes four to eight times slower there than in a browser. Babas in real use answer a click in 10 to 50 ms, and ten awake babas take about 60 MB.

---

## 2. Addresses & Origins (`*.localhost:7777`)

Browsers resolve every `*.localhost` name to this computer (RFC 6761), so each baba gets an origin of its own without any setup.

| URL | What it serves |
| --- | --- |
| `http://localhost:7777/` | **The voss's own page:** its sheet alone. Every home by name with the babas awake in it, git worktrees under their repository, and the folders on this computer that can be added. |
| `http://localhost:7777/<home>/…` | **Baba Studio** for one home. `…/babas/<babaId>` shows one baba in a frame; the other pages are described in 2.2. |
| `http://<skill>.<babaId>.localhost:7777/` | **One baba's page:** the skill's `dist/`, served at the root `/`. Its CSP lets only Studio frame it (`frame-ancestors http://localhost:7777`) and lets it connect only to itself (`connect-src`). |
| `ws://<skill>.<babaId>.localhost:7777/__baba/rpc?token=<launchToken>` | **The line to the voss.** The baba's VM answers `view`, `act`, `dump`, and `load` on it and makes its `host.*` calls. A tab asks for views and sends the person's actions on it. |

### 2.1 One Browser Tab, One Home

- **The URL alone decides the home.** The first path segment is always the home's name (its `slug`), and nothing else picks one: no cookie, no last-used fallback. `/` shows the sheet of the voss. An unknown name shows it too and says so. A git worktree is its own home.
- **One shared voss, one home per tab.** A browser tab asks the voss only for its own home (`?home=<slug>` on events and babas) and receives only that home's babas and events. Two things reach every tab: every waiting call, and, while the voss's sheet is open, every home with its awake babas. Two browser tabs can show two homes at once.
- **Leaving a home leaves its babas running.** Another home, or a baba in it, opens from the voss's sheet as a new page in the same tab; a modified click opens it in another browser tab. The babas stay awake in the voss, a held call keeps waiting, and an agent goes on with them.
- **The voss's own `Audit` and `Settings` show from inside a home** (`/<home>/audit/voss`, `/<home>/settings/voss`): the events of every home, and the settings every home starts from. From the voss's own page at `/`, its menu shows them in the home used last.

### 2.2 Studio Today

Studio is one HUD over the baba in view. It exists to open the screens of running babas.

**Four objects, one face each.** Studio shows the voss, a home, a skill, and a baba. Each looks the same wherever it shows, and a click on it does the same thing everywhere.

| Object | Its face | A click | Shown only in its menu | Never shown |
| --- | --- | --- | --- | --- |
| **Voss** | its mark and its name | lists its homes | its address, its version, `Audit`, `Settings` | port, token, the words host and daemon |
| **Home** | its avatar, its name, and its branch | lists its babas and skills | its address, its folder, `Audit`, `Settings`, `Copy path`, `Remove` | its slug as a name, dates, counts |
| **Skill** | the left half of the pill, and its name | starts a new baba | what it is for, `Show skill`, `Audit`, `Settings` | version, bundle hash |
| **Baba** | its pill, and what it is about | shows its screen | its name, its address, what changed last, and every action | its `babaId`, `gen`, route |

- **A baba's face has no name.** Its pill says which baba it is, and the text beside it says what it is about: its program's title, or its skill until it has one. The name is in its menu and in the hint of its pill. A sleeping baba's pill is dimmed.
- **A home's avatar is the letters of its name.** A git worktree wears its repository's letters and a badge in a colour that follows from its branch.
- **A menu is the same wherever its object shows.** A right click, a long press, or the dots beside a face open it. It says who the object is, lists its addresses, and holds everything that can be done to it. A click on what is in view already opens its menu too.
- **A waiting call has no menu.** It shows the pill of the baba that asks, which opens that baba, and `Approve` and `Decline`.

**Two sheets, one inside the other:** the voss and the home. A sheet lists what is inside its object. Of the voss's sheet, one line stays above the home's, and a click on it opens that sheet.

- **At rest** the HUD is a pill at the bottom left with the faces of the voss, the home, and the baba in view. Their words unfold beside the marks on hover or keyboard focus, never between them. A click on the voss or the home opens its sheet over the dimmed baba; a click outside or `Escape` closes it.
- **With nothing under it, the sheet is the page:** the voss's at `/`, the home's at `/<home>`, in the middle near the top.
- **Voss sheet:** every home, git worktrees under their repository, each with the pills of its awake babas. A row opens the home, a pill opens that baba with one click. `Add home` lists the folders found on this computer, browses to one, or asks the system dialog. Typing finds a home, and a path browses folders.
- **Home sheet:** its babas under `Running` and `Asleep`, newest change first. One row each: the baba's face and how long ago it changed; the baba in view says `in view`. A row opens its baba. A second line appears only when it is needed: the baba runs its old code because the new one failed, with `Try again`, or another voss runs it now. Past five, the sleeping ones fold; past twelve babas, the sheet gains a search field and typing anywhere finds, by name too.
- **New baba:** in the home's sheet, every skill whose blueprint has a screen. A click always opens a new baba, never an existing one. `Other skills` unfolds the rest, and a click on one shows its page. In a home without babas, `New baba` with a line about each skill is the sheet. A home without skills says how to add one.
- **Baba menu:** its name, what it is about, and whether it is awake; what changed last (`You changed the window`, or `An agent: select file` when the program gave no summary) and when; its addresses; and its actions: `Open`, `Rename`, `New avatar`, `Restart`, `Reset`, `Undo reset`, `Put to sleep`, `Pop out`, `Show skill`, `Delete`. `Delete` and a home's `Remove` ask once more before they run. A baba of another home offers `Open` and `Pop out` only: the rest is done in a tab of its own home.
- **Waiting calls** float above the HUD in every tab, whichever home their baba lives in, with `Approve` and `Decline` in place.
- **Names and avatars.** `Rename` edits the name in place, and an empty one brings back the name from birth. `New avatar` draws another one, as often as the person likes. Neither is a change to the work, so the baba keeps its place in the list.
- **Pages under the HUD:** an audit, and a skill's page with its promptware and its own `Audit` and `Settings`. A page has one slim bar: its name, deeper steps, and its own tools. `Settings` is the one modal, for the voss, the home, or one skill.
- **Keyboard:** `Cmd/Ctrl+K` opens the home's sheet and closes it; with the sheet alone on the page, it leads back to the last baba. In a sheet the arrow keys move, `Enter` opens, `→` opens the menu of the baba or skill, and `Escape` closes. In a menu the arrow keys move too.
- **Several babas per skill:** each `(home, skill)` pair supports `1..N` babas with an explicit `babaId` (`baba open <skill> [--id <babaId>]`, `baba <babaId> … --gen N`). A bare skill name fails and lists the babas there are.
- **A baba has an address:** `voss/home/baba`, such as `rocinante/cl/foru`. The voss is its name and the baba its name, each in lowercase with a hyphen for whatever is not a letter or a digit. The home is its slug, and a git worktree is `repository@branch` (`cl@feat-hud/foru`); its slug works too. The front parts can be left out: `cl/foru` names it on this voss, and `foru` in the home the command runs from. The `baba` CLI takes an address wherever it takes a `babaId`, and `baba list` shows it. Two babas of one home with one name go by their `babaId` in the last part, and that name alone names neither. An address with another voss in front is refused: a voss does not reach another yet.
- **Reset and undo:** `reset` keeps the state it clears in the baba's `reset.json`, one per baba, and `undo` puts it back, keeping any work done since in its place. Both advance `gen` strictly monotonically (`409 Conflict` for stale callers).
- **Skill settings:** a skill with `"settings": true` in `blueprint.json` registers a `Settings` component via `mountBabaUi(Baba, { settings })`, rendered in a lease-free cross-origin iframe (`?__view=settings`) and backed by `skills.<name>` in the 3-layer `settings*.json` files.

### Why Each Baba Has Its Own Origin

- **Everything resolves at `/`:** libraries, modules, fonts, WASM, workers, and routers work without rewriting a path.
- **The browser keeps babas apart:** `localStorage`, IndexedDB, caches, and cookies belong to one baba, and no baba can use another's launch token.
- **Skills build themselves:** `scripts/build-skills.ts` builds the bundled ones, and any other tool may build yours. The voss serves, hashes, watches, and runs `dist/`. It never compiles.

---

## 3. Skills, Blueprints & Programs

A skill with a screen and a skill without one follow the same contract. The second just has no `ui/`.

```text
<skill-dir>/
├── SKILL.md           # for the agent: when to use the skill, and how to judge
├── blueprint.json     # name, entry, dist, description, and the file paths it reaches
├── blueprint.ts       # the program: state and window.__baba (required)
├── avatar.svg         # its square image (optional)
├── ui/                # the person's screen (optional; React, Three.js, Canvas, anything)
└── dist/              # what the voss runs, built from the above
```

A skill built before blueprints keeps working: the voss also reads `surface.json`, `dist/surface.js`, `window.__surface`, and `handles` in a view.

### How a Program Starts

1. **The program, in the voss.** A VM evaluates `dist/blueprint.js`, which sets one global. If the baba has state, the voss then calls `load(state)`.
   ```ts
   window.__baba = {
     view(route: string): BabaView | Promise<BabaView>
     act(action: string, payload?: unknown, context?: { route?: string }): ActResult | Promise<ActResult>
     dump(): unknown | Promise<unknown>
     load(state: unknown): void | Promise<void>
     birth?(input: { seed: string, taken: string[] }): { name?: string, avatar?: string } | Promise<…>
   }
   ```
2. **The screen, in a browser tab.** `dist/index.html` loads `dist/ui.js`. In place of `blueprint.js` the voss serves the page an empty module, so a tab never runs the program, and `blueprint.js` never imports the screen. The screen asks the voss for the view and sends actions (`useBaba`, or `window.__babaBridge`). It shows only `facts` from the view, enables a control only while its action is offered, acts only on a person's gesture, and keeps no copy of the state.

### Views & Actions

- **`view(route)`** says what is true now and changes nothing in the baba:
  - `route` and `title`: where this is, and a short name for it.
  - `facts`: what matters here, kept small. The audit log measures the size.
  - `actions`: what can be done now, each with a `name`, a `description`, and its `params`. An action that cannot succeed is not offered.
  - `links` (optional): the routes one step further.
- **`act(action, payload, context)`** tries one action:
  - **Accepted (`200`):** `{ ok: true, quiet?, route?, summary? }`. The change advances `gen` and is saved. `quiet: true` marks something not worth saving, such as switching a tab, and does neither.
  - **Refused (`422`):** `{ ok: false, status: 422, reason }`. The state and `gen` stay as they were.
- **`dump()` and `load(state)`** move the whole state as JSON: to disk, and back into the next VM.

### The Agent's Side

The agent reads and changes the work through the baba. `SKILL.md` brings it to the right one. The person decides what the baba does and what they want to see, and never has to design the text an agent reads. These rules cover that text, and `skills/babavoss/references/authoring.md` teaches them.

- **One read per route,** for one role and one level of detail. In the `review` skill of 0.94.0, `/` is every review in one line, `/N` is one review, `/N/perspectives/NAME` holds only that reviewer's own findings, and `/N/findings/K` is one finding whole. A read leaves out what its reader must not act on, says nothing twice, and answers an unknown route with the routes that exist.
- **The route fills in the rest.** An action taken at a route (`baba <babaId> /1/perspectives/lean finding … --gen N`) gets that route in `context`, so its ids need not be repeated.
- **Answers teach the next call.** A `200` says what changed and what stands now. A `422` names every gap at once (`finding needs where=, summary=`) or every legal value (`review #1 has no perspective "clean" — it has: lean, testing`).
- **The voss formats the text,** the same in Go and in `sdk/core/diff.ts` for `story()` specs: lists line by line, required params first, and whole signatures for actions that appear or change.
- **The screen has its own route.** A baba whose agent reads are split by role serves the full picture on `/ui`. `useBaba(route)` stays on its route when an agent looks at another one.

---

## 4. Awake, Shown, Asleep

The voss runs a baba's program in one VM. Browser tabs show it. A tab runs none of the program and holds none of its state.

```text
┌──────────────┐   an agent's request, or a tab opens   ┌──────────────────────┐
│    ASLEEP    │ ─────────────────────────────────────▶ │        AWAKE         │
│ (its folder  │                                        │  one VM in the voss  │
│ holds all)   │ ◀───────────────────────────────────── │                      │
└──────────────┘   close, 15 min unused on no tab,      └──────────┬───────────┘
                   or the voss stops                               │ views and actions
                                                        ┌──────────┴───────────┐
                                                        │  0..N browser tabs   │
                                                        │  show its screen     │
                                                        └──────────────────────┘
```

| A baba is | Lists say | Meaning |
| --- | --- | --- |
| asleep | `closed` | Only its folder exists. |
| awake on no tab | `headless` | Its VM runs, and nobody looks. |
| awake and shown | `browser` | Its VM runs, and at least one tab shows it. |

1. **Any request wakes a baba:** an agent's `view` or `act`, or a tab that opens its page. The voss claims it, starts its code in a `HeadlessRuntime`, and passes its state through `load()`. A program that refuses its own state is stopped, because its next action would write over that state.
2. **A tab is a screen.** It asks for the view, sends the person's actions, and receives every new view, also those an agent caused. Any number of tabs show one baba, and each of them can act. A tab that opens or closes does not restart the program, move its state, or interrupt an action or a held call.
3. **A tab keeps only what belongs to that one screen,** such as the scroll position or half-typed text. What an agent should know, or what should outlive the tab, belongs in the baba's state.
4. **An agent hears of the person.** After the first tab opened, the agent's next `baba` call starts with `opened by person: <skill> (<babaId>)`, and with `closed by person: …` after the last one closed. Loading the page again in the browser counts as neither.
5. **A baba falls asleep** when somebody closes it, when the voss stops, or after 15 minutes on no tab with nothing asked of it and no call held. The voss saves its state first, quiet changes included, and takes it off the open babas. A baba that a tab shows stays awake.
6. **A program that ends by itself** leaves its baba asleep and its tabs connected. The next request starts it again from the last save.
7. **New code restarts the VM only.** The voss stops the VM, starts one on the new code with the saved state, and tells the tabs to load the page again.
8. **A tab that loses the voss** waits until a voss answers, then loads again, which wakes the baba.

### Between Hosts

Two vosses can run on one computer, such as the installed service and a build under test.

- **The claim is `runtime.json`** beside the state: `{ pid, startedAt, port }` of the voss that runs the baba. It is written before the VM starts and removed when the baba sleeps.
- **A claim is free when its voss is gone:** the process has ended, or `GET /__api/ping` on that port does not answer with the same `startedAt`. A voss that is too busy to answer still holds it.
- **The second voss does not run the baba.** It lists it with `runsElsewhere`, and answers every request to open, read, change, rename, reset, or delete it with `423`, `E_LEASE_LOST`, and one sentence that says where the baba runs.
- **This is a courtesy between vosses, not a lock.** Two vosses that wake the same baba within the same milliseconds can both get it.

### Following the Blueprint

The voss runs and serves only the code in the baba's own `code/`, never the skill's `dist/`.

1. **When:** an awake baba compares its code with its blueprint's on every new build and every edit of `blueprint.json`. A sleeping one does so when it wakes.
2. **Try:** the new code is copied beside the old and started in a VM of its own, with the baba's state. It must start, accept the state in `load()`, and show its first view. Host calls are refused during the trial, so nothing outside the VM changes. A view that asks the voss for something is not judged.
3. **Take:** the new folder takes the place of the old, and an awake baba starts again on it with its state and `gen`.
4. **Or keep:** if the trial fails, the baba keeps its old code and its state. Its row carries `updateFailed`, a sentence that says why. That code is not tried again by itself: the next different build is, and so is the same one when somebody runs `baba reload`.

- **A baba outlives its skill.** With its own code, it wakes after the skill was deleted, or while its `dist/` is being rebuilt.
- **The copy is a real copy, never a hard link,** because build tools rewrite files in place. On file systems that share blocks (btrfs, xfs) it takes no extra space.
- **The settings page of a skill** belongs to no baba, so it comes from the skill's `dist/`.

---

## 5. The Folder of a Baba

Every accepted action that is not quiet is on disk before the voss answers `200`:

1. The program runs `act(action, payload)` and returns `{ ok: true, quiet: false }`.
2. The voss raises `gen` by one and notes the change: `{ by, action, summary, at }`.
3. The voss calls `dump()` on the program.
4. The voss writes the state (temp file, fsync, rename) and only then answers with the new `gen` and shows the new view on every tab.

```text
<home>/.baba/babas/
├── .gitignore               # "*", written with the first baba
└── <babaId>/
    ├── code/                # its copy of the skill's dist/, with .baba.json: the code's hash and its manifest
    ├── state.json           # { schemaVersion, babaId, skill, name, avatar, title, chosen, homeDir, gen, savedAt, change, state }
    ├── reset.json           # what the last reset cleared, for one undo
    ├── runtime.json         # which voss runs it, only while awake
    └── update-failed.json   # which new code it refused, and why
```

- **The place decides.** The folder's name is the id and the folder's home is the home. `homeDir` inside `state.json` is only a note, so a moved home takes its babas along once it is opened in its new place.
- **Ids are unique across homes.** The voss finds a baba through the registered homes and the open list. When a copied folder brings the same id into two homes, the one that was last saved where it lies keeps the id, and the other gets a new one.
- **A crash loses nothing acknowledged.** Quiet actions (`quiet: true`, such as switching an inspection tab) do not raise `gen` and are not written.
- **Kept once changed.** A baba counts as changed when its `gen` is above 0 or somebody picked its name or avatar (`chosen`). Any other baba leaves no folder when it is closed or left. What a crashed voss left of one is cleared at the next start.
- **The name and the avatar** are there from birth. Changing one does not raise `gen`.
- **A reset** writes a clean state (`state: null`) at the next `gen`, and keeps the name and the avatar. The undo brings the state and its last change back.
- **A state that cannot be read is an error,** never an empty baba, and the voss leaves it as it is.

### Older Saves

Older versions kept every state in `~/.babavoss/state/{babas,tasks}/saves/`. At start, the voss writes each one into its home, reads it back, and then moves the old file to `state/migrated/`. It deletes nothing. A save in which nothing changed goes there without becoming a baba. A save whose home no longer exists stays where it is, and the log says so. Records with `taskId`, `pageId`, or `projectDir` still read.

---

## 6. Host Calls: Labelled, Measured, and Held on Request

A baba reaches the machine only through `host.*` calls. The person trusts the babas they run, so this boundary is not a security gate. It exists so that every call can be labelled, measured, and, where the person wants it, held for their answer.

| Call | What it does | Limit |
| --- | --- | --- |
| `host.fs.read` | reads a file or lists a folder | paths declared in `blueprint.json` |
| `host.fs.write` | writes, creates, or removes a file | paths declared in `blueprint.json` |
| `host.fs.watch` | reports file changes | paths declared in `blueprint.json` |
| `host.exec` | runs a program | one executable and its arguments, never a shell string |
| `host.net` | makes an HTTP request from the voss | an absolute `http` or `https` URL |
| `host.blueprint.read`, `write`, `watch` | reads, writes, and follows the blueprint state of the baba's own skill in its own home (§0) | always this one file |

A path outside the declared ones fails with `E_CAPABILITY_DENIED`, symlinks resolved. That catches mistakes. The other calls need no declaration.

### Blueprint State

- The voss labels these calls itself: `Read blueprint state` and `Watch blueprint state` are a `read`, `Change blueprint state` is a `change`. They are recorded and controlled like every other call.
- `version` is a hash of the content, and empty while there is no file. Writing what is already there changes nothing.
- `watch` reports `{ version }` after the file has settled, whoever wrote it: another baba, git, or an editor. The voss then asks a baba in a browser for its view again, so its screen follows without further code.
- A file that is not valid JSON, for example with an unresolved merge conflict, fails to read with `E_BROKEN_STATE` and the line. The voss refuses to write over it until somebody repairs it.

### Labels

Every host call accepts three optional fields, written by the skill's author:

- **`label`**: a short human name, such as `"Post MR comment"`.
- **`kind`**: `read` | `change` (alters something local) | `send` (others will see it) | `run` (starts something).
- **`sensitive: true`**: keeps the call's arguments and URL query out of the audit log.

The voss never guesses a kind and has no argument pattern rules. A call without these fields still works and is recorded as unlabelled.

### Cause

Each call is linked to what caused it: who, and through which action or view. The voss sends this cause along with every `view` and `act`, and the injected bridge returns it on each `host.*` call made while that operation runs, so older bundles are linked too. A call made after a timer or another untracked wait has no known cause. It is recorded with actor `system`, never with a guess.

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

1. The voss keeps a held call in memory. Studio shows its label, target, and cause with `Approve` and `Decline` above every page of its home. Other homes show only a dot.
2. Waiting does not count against the call's own timeout and is recorded apart from its latency (`waitMs`). The baba stays usable meanwhile.
3. The agent whose action waits gets `202 Waiting` (CLI exit code `4`), naming the call and where to approve it. It must not repeat the action. Its next `baba` command reports how it ended.
4. `Decline` rejects the call in the program with `E_DECLINED`. A call that is turned off rejects with `E_OFF`.
5. If the voss restarts or the baba closes, the held call is dropped and never runs. A restart also loses the notice of how the action ended.

`GET /__api/calls` lists held calls; `POST /__api/calls/<id>` with `{ approve }` answers one.

### How a Call Travels

1. When the voss starts a VM or serves a page, it creates a random `launchToken` bound to that baba, its skill, and this one launch. The VM or the page uses it to open its WebSocket.
2. The VM has no network of its own, and the page's CSP allows no other connection, so everything that leaves a baba is a `host.*` call and is measured.
3. A call is `{ id, method, params, cause? }`. The voss checks that the sender still runs the baba, checks file paths, and applies the person's control.
4. The voss runs the call, records the outcome in the baba's audit log, and answers with the result or a typed error.

---

## 7. Agent CLI (`baba`), Net Diffs & Optimistic Concurrency

The agent interacts with Baba Studio strictly through the `baba` CLI (built from `backend/cmd/baba` + `backend/internal/cli`), which talks to the voss on `127.0.0.1:7777`.

### Pull-Based Per-Route Net Diffs

- The voss maintains a per-agent cursor keyed by `(babaId, route)`: `{ lastGen, lastView }`.
- **First read of a route** (or with `--full`): returns the full `ViewSnapshot` (`gen`, `route`, `facts`, `actions`, `links`).
- **Subsequent reads of the same route**: returns a compact **net diff** against `lastView` (changed/added/removed `facts`, changed `actions`, current `gen`). If nothing changed, returns `unchanged (gen N)`.
- This keeps agent context windows lean without relying on brittle push streams.

### `--gen N` Optimistic Concurrency

- Every command that changes a baba carries `--gen N` — the generation the agent last observed.
- Before passing `act` to the program, the voss checks `currentGen === N`.
- If `currentGen !== N` (for instance, the person edited the state in their browser tab), the voss does **not** execute the action. It returns **`409 Conflict`** along with the current `gen` and the net diff since `N`.
- The agent reads what the human did and decides whether to re-apply, adapt, or defer.

### `-e` Batching

- `baba -e "..." -e "..."` executes a sequence of read/act operations in a single CLI round-trip.
- Within a batch, each successful non-quiet `act` advances the batch's expected `gen` automatically from the starting `--gen N`.
- Execution stops immediately on the first `409` (stale conflict) or `422` (domain refusal), reporting completed steps plus the stopping error.

### Human-First Notices

- When a person opened a baba's first tab or closed its last one since the agent's previous `baba` call, that is prepended to the next `baba` output (`notice: opened by person: <skill> (<babaId>)` / `closed by person: <skill> (<babaId>)`).

### Lists, Names, and Changes

- `baba list` shows the awake babas with `browser` while a tab shows them and `headless` otherwise, and their `gen`. `--all` adds the sleeping ones (`closed`).
- A second line says its name, its title in quotes, and its last change: action, who, how long ago, and the program's own summary. More lines follow only when the baba runs in another voss or refused new code.
- `baba rename <babaId> "<name>"` changes its name. `""` brings back the one from birth.
- `baba avatar <babaId> [file.svg]` draws it a new avatar, or gives it a square SVG.
- `baba reload <babaId>` starts a baba again on its blueprint's newest code, also on code it refused before, and prints why if it refuses it again.

---

## 8. Append-Only Audit Log & Self-Diagnostics

Every baba has one append-only log, in the data folder, so it outlives the baba:

```text
~/.babavoss/state/audit/<babaId>.jsonl
```

### Recorded Event Schema

Every line is a self-contained JSON record with `ts`, `babaId`, `skill`, `actor` (`agent` | `person` | `system`), `kind`, and metrics:

- `view`: `route`, `gen`, `viewBytes`, `diffBytes`, `latencyMs`.
- `act`: `action`, `genBefore`, `genAfter`, `status` (`200` | `422` | `409`), `quiet`, `reason` (on `422`), `latencyMs`.
- `syscall`: `capability` (`host.fs.read`, etc.), `target` (sanitized), `label`, `callKind`, `outcome` (`ok` | `failed` | `declined` | `off`), `code`, `exitCode` or `httpStatus`, `resultBytes`, `latencyMs`, `waitMs`, and its cause (`actor`, `action`, `route`).
  - A labelled `host.exec` records its executable and arguments, truncated. An unlabelled one records only the executable and first two arguments.
  - Obvious credentials are redacted. Headers, bodies, stdout, and stderr are never recorded.
  - Events written before labels existed, with `decision` (`allow` | `deny`), still read.
- `baba`: `from`, `to`, `reason` (`open_headless` | `open_browser` | `tab_close` | `close` | `reload` | `idle_evict` | `stopped` | `shutdown` | `reset` | `undo_reset`).

### Built-In Self-Diagnostics Analyzer

A pure analyzer in `backend/internal/core/` reads `audit/<babaId>.jsonl` (with optional `bundleSha256` and lightweight view/act structural metrics stamped by the voss — never raw payloads) and flags concrete health and program-quality signals:

- **View bloat (`view_bloat`)**: routes whose `viewBytes` exceed budget (causing agent context drag).
- **Unstructured facts (`unstructured_fact`)**: non-`/ui` agent routes with a single fact exceeding `1 KB` or nesting depth `> 3`.
- **Unscoped routes (`unscoped_route`)**: distinct non-`/ui` agent routes at the same `gen` returning identical `factsHash` (dumping whole state instead of scoping reads).
- **Diff amplification (`diff_amplification`)**: a single `act` rewriting `≥ 75%` of a `≥ 1 KB` view in one diff (monolithic facts defeating net-diff).
- **Refusal loops (`refusal_loop`) & lying actions (`offered_action_refused`)**: repeated `422` refusals, distinguishing unoffered actions (agent mistake) from **offered** actions that still refuse (the program lied about what it accepts).
- **Undocumented actions (`undocumented_action`)**: offered actions missing descriptions or refusing without declared `params`.
- **Vague answers (`vague_answer`)**: `422` refusals with blank/`< 12`-char reasons or `200` acts repeatedly omitting `summary`.
- **Noisy gen churn (`noisy_gen_churn`)**: non-quiet `200` acts advancing `gen` with an empty view diff (missing `quiet: true`).
- **Read storms (`read_storm`)**: 3+ agent reads at the same `gen` without acting, or repeated `--full` fallbacks on one route.
- **Conflict churn (`conflict_churn`)**, **slow paths (`slow_path`)**, and **capability friction (`capability_denied`)**.

### Agent Journal

Telemetry is exhaust; the journal is testimony. It holds what only the agent knows: what it expected a skill to do, and what happened instead.

- **One verb**: `baba <babaId|skill> journal "<text>"` writes an entry; `baba [babaId|skill] journal` reads them back. A skill needs no awake baba, and no blueprint: plain promptware takes entries too. The agent supplies only text (one line, at most 600 runes). There are no categories, no severity, no threads, no edit, no delete.
- **The rest is stamped**: `ts`, `skill`, `babaId`, `gen`, `actor`, `homeDir` (the checkout), `session` (`claude:<id>`, `codex:<id>`, or `t3:<id>`, read from the environment, so a reader can open the transcript), `bundleSha256`, and `after` — the last `422`, `409`, or scope denial on that baba within 15 minutes — so an entry joins the audit trail without the agent describing it.
- **Invited at the moment of friction**: when an agent's refusal streak on one action, or its conflict streak on one baba, reaches the analyzer's threshold (`refusalLoopCount`, `conflictChurnCount`), that one `act` response carries `journalInvite: true` and the CLI prints the verb. A `200` resets the streak. No invite is sent while audit recording is paused.
- **No resolved state**: an entry is `stale` — derived on read, never stored — when its `bundleSha256` differs from the skill's current bundle in the checkout it was written in. Rebuilding the skill is what answers the journal.
- **One journal per repository**: `~/.babavoss/state/journals/<repo>-<hash>.json`, shared by every worktree of the repository, so an entry outlives its worktree and never dirties a repository. Work outside a repository goes to `~/.babavoss/state/journal.json`. Each file is schema-versioned and holds the newest 500 entries.
- **API**: `POST /__api/journal` (`{ target, text, homeDir, session }`), `GET /__api/journal?target=`, and `journal` on the `/__api/audit` response.

### Studio Audit Screen

The Audit page (`/audit`, `/audit/voss` for every home, `/skills/<skill>/audit`) is the record of what happened. It gives no score and no verdict. In this order:

- **Host calls**: grouped by kind and label, with count, failures, and typical duration, and the person's control for agent-caused and other calls beside each row. A change is written to the layer the view edits.
- **Journal**: the agent's entries, newest first, each with the trouble it followed. Entries written before the last rebuild are dimmed.
- **Worth a look**: the analyzer's findings as one-line rows, the most serious first.
- **Events**: one plain line per event under its day: which baba, who did what, when, and its trouble in words (`Out of date`, `Refused`, `Failed`, `Not allowed`, `Slow`, `Large`). Equal neighbours fold into one line with a count; so do a baba's own repeated calls when a few other lines stand between them. The list filters by changes, by trouble, and by typing.

A time window (all, 24 hours, 1 hour) applies to host calls, the journal, and events. Recording, its limits, and the layer they are written to are in one menu of the page's bar.

---

## 9. The Data Folder (`~/.babavoss/`)

**Stopping the OS service stops only the voss** (`KillMode=process`, `AbandonProcessGroup`): a process a baba launched in the background, like a dev server, outlives a restart or an update of Studio.

Babas live in their homes (§5). The data folder keeps what belongs to no home. It defaults to `~/.babavoss`, and `BABAVOSS_DATA` moves it, or the older `BABAVOSS_HOME` and `SURFACE_HOME`. Tests must set it, with a free port: `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0`.

```text
~/.babavoss/
├── config/
│   ├── settings.json                        # The person's appearance and preferences
│   ├── audit.json                           # The person's audit settings
│   └── homes.json                           # Registered homes (read from projects.json until first written)
├── state/
│   ├── open.json                            # Open babas of every home, kept across voss restarts
│   ├── audit/<babaId>.jsonl                 # Append-only audit log
│   ├── journals/<repo>-<hash>.json          # Agent journal per repository, shared by its worktrees
│   ├── journal.json                         # Agent journal for work outside a repository
│   └── migrated/                            # Old saves that were moved into their homes (§5)
└── runtime/
    ├── daemon.json                          # The running voss's pid, port, version, and local auth token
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
    ├── daemon/                   # Layer 2: the voss's HTTP, WebSocket, and event server
    │   └── studioembed/          #   the built Studio, embedded
    └── cli/                      # Layer 3: the `baba` command
frontend/                         # Layer 3: Baba Studio (React, Tailwind v4)
sdk/
├── contracts/                    # Layer 0: types of the program, its manifest, and the wire
├── core/                         # Layer 1: defineBlueprint(), story(), diffs, call rules
├── client/                       # Layer 3: connects a page to the voss
└── ui/                           # Layer 3: the optional UI kit (`babavoss/ui`)
scripts/                          # builds Studio, the skills, and the test program
skills/                           # Layer 4: babavoss, the skill that teaches agents the voss
tests/                            # Layer 4: SDK and frontend specs, end-to-end specs against ./dist/baba, and the test program in fixtures/
site/                             # babavoss.org
docs/                             # this document
.agents/skills/, .claude/skills/  # links into skills/, for agents working on this repository
```

Each SDK entry has a `legacy.ts` with the names it had before babas, all deprecated, so skills in other projects still compile.
