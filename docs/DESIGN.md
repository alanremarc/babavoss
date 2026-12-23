# babavoss

> **A baba is a stateful tool: a person and an agent both use it, and it holds the work between them.**
>
> **A voss is its host: the program that runs the babas of one machine.**

This document says what a baba is, what it is not, and what the voss does for it. Design leads code: code and docs use the words of §3 and no others, and this document changes first when a rule changes.

## 1. What a Baba Is

A tool is used, and never decides. This one remembers: its state is the work itself, not a setting. So underneath, a baba is a state that goes on. Three parts keep it going, and they change at different speeds.

| Part | What it does | Over a baba's life |
| --- | --- | --- |
| **State:** what the baba remembers | makes it this baba and no other | one, always changing |
| **Firmware:** a program the host can call, in versions | gives the state its meaning, and changes it | replaced now and then |
| **Runtime:** where the host runs the firmware | runs one version on the state | any that keeps the contract (§4) |

Three rules hold them together:

1. **State changes only through the firmware.** Nothing else writes it: no person, no agent, no other program. The host adds only the envelope around it.
2. **The firmware reaches anything else only through the host.** It has no files, no network, and no machine of its own. Time and chance count as outside too: they come through the host, so the log holds everything a run depended on.
3. **A state has one run at a time.** Two runs would make two states, and so two babas.

**That is the whole constraint.** A baba can be tiny or large, keep work or do work, wait to be used or act by itself. How it looks, what it is for, and how its logic is built are its own business.

### What Makes It the Same Baba

**The same state is the same baba.** Its firmware, its runtime, and its place can all be replaced.

- **A folder is where it is kept.** Move the folder, and the same baba goes on elsewhere. Copy it, and there are two babas with one past.
- **Asleep,** there is only the state, and nothing runs.
- **Stuck,** the state is there, but the firmware at hand cannot read it. Firmware that can read it brings the baba back.
- **Gone,** the state is deleted. The same firmware in the same place starts another baba.
- **A reset clears the body, not the baba.** Its envelope goes on, and `gen` with it.
- **Git only remembers.** It can hold the versions of the firmware, and the home state (§3). A baba goes on without either.

### What the State Is Made Of

| Layer | Holds | Belongs to |
| --- | --- | --- |
| **Envelope** | id, name, avatar, `gen`, the last change, the firmware and version that last wrote the body, and the name of the body's form | the contract: it is the same for every baba, and the voss reads and writes it |
| **Body** | what the baba is about | the firmware: only it knows the meaning, and only it writes here |

- **The form is the shape of the body,** by name and number, such as `canvas/2`. The version says who wrote the body, and the form says how to read it. Many versions can share one form.
- **A version is named by the hash of its content,** the same hash git gives that file. The number its author gives it is only a label.
- **The voss carries the form's name and never checks the body.** The firmware's own types describe the form.
- **The body outlives every version that wrote it.** So its form is what an author changes with the most care.

### Runs

A baba lives in **runs**. A run is the time from waking to sleeping: one state, one version of the firmware, one runtime, one lock. The state is what passes from one run to the next.

**A baba is asleep or awake, and its state is cold or hot.** Cold is the state on disk, and hot is the state in memory. An awake baba has both.

| | Cold state | Hot state |
| --- | --- | --- |
| **Asleep** | is the whole baba | there is none |
| **Awake** | follows with every kept change | is what the baba is now |

1. **Load:** the host brings the cold state into memory.
2. **Boot:** the firmware meets it there.
3. **Run:** the firmware changes the hot state, and each kept change goes cold before it is acknowledged.
4. **Sleep:** what is still only hot goes cold, and the run ends.

- **Only cold state is moved, copied, or given other firmware.** Awake, the parts are one. Asleep, each can be replaced.
- **There is no hot swap.** New firmware ends one run and starts the next.
- **A snapshot is a cold copy of the whole state at one `gen`.** The voss takes one before anything replaces the body: a reset, an undo, or the first write of a new version. Any of them can be put back. It names the version that wrote it, and that version opens it exactly.
- **A crash is a sleep nobody planned.** It loses only what never went cold: quiet changes (§4).

### Boot

Firmware meets the body at **boot**. After boot it only ever sees its own form.

| It finds | It does |
| --- | --- |
| nothing | writes the first body: the baba is born |
| its own form | takes it |
| an older form | brings it into its own |
| any other form | tries, or refuses |

- **Firmware makes the first body.** The voss only writes the envelope. So everything the baba remembers has come through its firmware, from the first moment.
- **The body can then be picked up** by the same version, another version, or other firmware.
- **Reading costs nothing. The first write is the commitment,** because from then on the body has the new firmware's form. So the host takes a snapshot just before it.
- **The firmware migrates, and the host rescues.** Only the firmware knows what the body means. Firmware that fails to boot cannot save itself, so the host puts the old version back.
- **Going back is the risky direction.** An older version may accept a newer body and misread it. The snapshot is the safe way back, and it loses what came after.

### Firmware Is One File

A version of firmware is one JavaScript file. The file says everything about itself: its name, what it is for, when to make a baba, its form, and the calls it names.

- **Loading only describes and registers.** The host runs the file, and the file says what it is and which entries it has. It changes nothing and calls nothing before boot. So one hash always says the same thing.
- **Firmware is given, never searched for.** An operator gives a file to a baba, or to nothing. Given to nothing, it makes a baba. Given to a state another version wrote, it is an update. Given to a stuck state, it is a rescue. All three pass through boot.
- **How the file came to be is its author's business:** written by hand or built from source, tracked by git or not.
- **Only the host calls firmware.** An operator asks the host, and the host calls one entry at a time. So the order of the log is the order of the work.

| Entry | Who causes it | Changes the state |
| --- | --- | --- |
| boot | the host, once in every run | maybe |
| view, text | a person's screen, an agent's read | never |
| act | a person or an agent | yes |

- **The host records every answer it gives the firmware:** to a call, about a watched file, the time, a chance value. So the log holds all that a run depended on.

### The Picture

A baba is a digital device: one unit, made for one piece of work, plugged into a host.

| Device | In a baba |
| --- | --- |
| A unit with its own memory | one baba: its state |
| Firmware | its logic, in versions |
| The socket that powers and connects it | the host: it runs the firmware and carries every call outside |
| Two panels on one unit | its view told two ways: a screen for a person, text for an agent. Both lead to the same actions. |
| Backup and restore | snapshots |
| Unplugged | asleep: whole, and nothing runs |
| Its operators | a person and an agent |

**The device is its memory.** It has no hardware: copy the memory, and there are two units. It differs from a bought device in two ways: it is made for one piece of work, and its operators can change its firmware.

### What Follows

- **It is an individual.** Two babas can share firmware, and never a state.
- **It is whole.** Its folder is all a host needs to run it.
- **It explains itself.** Its views say what it is for and how to use it. An operator needs no document beside it.
- **It keeps its own rules.** Its firmware accepts or refuses every change, so its state is always one its firmware allows.
- **It carries procedure.** Judgement stays with the operator. What needs no judgement moves into firmware, where it is exact and costs nothing to repeat.
- **Everything it does is recorded.** Every change passes through its firmware and every call outside passes through the host, so one log holds both, and each entry names its sender.
- **Its log shows what to change next.** Actions that always come in the same order are procedure still done by hand: the next thing to move into firmware.
- **It is not an agent.** It is a program: people and agents shape its state, and its firmware decides what is accepted. An agent already holds all it did in its own context. A baba holds what others changed, and what outlasts that context.

## 2. What a Voss Is

A voss is one program on one machine (a Go binary on `127.0.0.1:7777`). It is the host of every baba there: it keeps their states, and it gives each one a runtime.

| It | Meaning |
| --- | --- |
| **runs** babas | each program in a VM of its own, one run per baba |
| **saves** them | every kept change is cold before it is acknowledged |
| **carries out** host calls | files, programs, and the network, in the person's name |
| **shows** them to a person | Baba Studio, and each baba's own screen |
| **answers** agents | the `baba` client: each baba's own text, told to each session once |
| **makes** them | from firmware, with an id, a name, and an avatar |
| **records** what passes | one audit log per baba |

- **A voss owns no baba.** Babas live in their homes. A new voss that is shown the same homes runs the same babas.
- **A voss keeps paths, and no firmware of its own.** It remembers each path it was given, names the file there by its hash, and remembers what each hash said of itself. That is all it knows of what can be made. It has no catalogue.
- **For convenience, a home's skill folders count as given.** The voss treats every firmware file that was built there, or in the skill folders for every home, as a path it was given. Of two with one name, a path an operator gave wins.
- **A baba keeps the version it runs,** in its own folder, with the path that version came from. At wake the voss compares hashes, and gives the baba the file at the path if it differs.
- **An older version is looked for in three places:** the baba's folder, the path, and the git repository around the path. Git is the memory here, and the voss needs none of its own. A version that was never committed is gone once another replaced it. Then the version at hand has to read the old state at boot.
- **A voss does not judge.** It runs the firmware, saves what the firmware accepted, and knows nothing about the work.
- **"Host" is the baba's word for whatever runs it.** A program calls `host.*`. Everywhere else, our host is called the voss.

## 3. Words

| Word | Meaning |
| --- | --- |
| **Baba** | A stateful tool: one state that goes on, with the firmware it runs now, in one folder under one `babaId`. |
| **State** | What a baba remembers. It makes the baba the same one over time. |
| **Envelope, body** | The two layers of a state: what the voss knows of every baba, and what only its firmware understands. |
| **Form** | The shape of a body, by name and number. |
| **Firmware** | The program a baba runs: one file for each version, named by the hash of its content. It also says when to make a baba, and may have rules for its name and avatar. |
| **Give** | To hand a firmware file to a baba, or to nothing: an update, a rescue, or a birth. |
| **Runtime** | Where the host runs a baba's firmware: a VM of its own. |
| **Run** | The time from waking to sleeping: one state, one version, one runtime, one lock. |
| **Cold, hot** | Where a state is: on disk, or in memory. |
| **Snapshot** | A cold copy of a whole state at one `gen`, kept to put back. |
| **Boot** | The moment firmware meets a body, at the start of a run: it writes the first one, takes it, migrates it, or refuses it. |
| **View** | What a baba shows of its state at a route: what is true there, and the actions it offers. It is told two ways. |
| **Text** | A view told in words for an agent, in ordered parts: what the baba is for, what is true now, and what to do next. |
| **Action** | What an operator can do. The firmware accepts it or refuses it. Each one names its sender. |
| **Gen** | The count of accepted changes. It only grows. |
| **Host call** | A request from a baba to its host: `host.fs`, `host.exec`, `host.net`, `host.blueprint`. |
| **Screen** | A baba's page in a browser tab: a view drawn for a person. It draws what the program shows and sends actions. It runs none of the program. |
| **Session** | One agent's context reading babas, as a tab is one person's. The `baba` client keeps what the session has read, where it stands, and the gen it saw. |
| **Voss** | The host program of one machine. |
| **Home** | The folder a baba lives in. A git worktree is its own home. |
| **Home state** | What a home keeps for all its babas with the same firmware, tracked by git. |
| **Skill** | What an agent reads to build or change firmware: its design, its intent, and how to debug it. Operating a baba needs none. |
| **Baba Studio** | The voss's screen for a person. |
| **`baba`** | The voss's client for agents. |
| **Asleep, awake, shown** | Only its folder exists; the voss runs it; the voss runs it and a tab shows it. |
| **Address** | `voss/home/baba`: names a baba from the outside in. |

## 4. The Contract

### What the Firmware Gives

The program is one file, `blueprint.js`. It sets one global:

```ts
window.__baba = {
  form: string                                // the form of the body it writes, such as "canvas/1"
  about: About                                // what it is, and what a baba of it is for
  boot(found): void                           // meet the body at the start of a run: make the first one, take it, or refuse it
  view(route): View                           // what is true at a route, and what can be done; changes nothing
  text?(view): Part[]                         // that view told in words for an agent
  act(action, payload?, context?): ActResult  // accept and change, or refuse
  dump(): unknown                             // the whole state, as JSON
  birth?(input): { name?, avatar? }           // optional: name and avatar of a new baba
}

About = {
  name, description: string                   // the description says when to make a baba
  version?: string                            // the author's label
  paths?: { read?, write?, watch? }           // the files its babas may reach
  calls?: { call, label, kind, sensitive? }[] // every host call it can make, by name (§7)
  settings?, coopCoep?: boolean               // its screen has a settings page; its page needs cross-origin isolation
}

found = { form, version, body } | null        // null for a new baba. form and version are "" when the state names none

View = {
  route, title: string                        // the title says what the baba is about
  facts: Record<string, unknown>              // what is true: the text and the screen both read it
  actions: { name, description, params? }[]   // what can be done now
  links?: string[]                            // other routes
}

Part = { key, text, actions? }                // in the order an agent should read them
```

- **One view, told twice.** The program says once what is true and what can be done. `text` tells that to an agent, and the screen draws it for a person. Both get the view and never the state, so neither can say what the other cannot.
- **One set of routes.** A route has one view, and so both tellings.
- **The text is written whole, every time.** The baba knows nothing of who reads. What a reader was already told is the client's business (§6). A part keeps its `key` while it is about the same thing, so the client can tell which parts changed.
- **A part places the actions that belong to it,** so an instruction stands beside what it is about. The voss writes each placed action in the view's own words, leaves out one the view does not offer, and lists an offered one that no part placed at the end. The text can neither promise nor hide an action.
- **Both tellings are optional.** Without `text` an agent reads the facts and the actions as a listing. A baba without a screen is complete, and its page says that it has none.

- **Accepted:** `{ ok: true, summary? }`. `gen` grows by one and the state is saved.
- **Accepted quietly:** `{ ok: true, quiet: true }`, for what is not worth keeping, such as a selection. `gen` stays, and the change stays hot until the next kept change or until the baba falls asleep.
- **Refused:** `{ ok: false, status: 422, reason }`. State and `gen` stay.

### What the Voss Gives

| Host call | What it does |
| --- | --- |
| `host.fs.read`, `write`, `watch` | files inside the paths the firmware declares |
| `host.exec` | runs one executable with arguments |
| `host.net` | makes one HTTP request |
| `host.blueprint.read`, `write`, `watch` | the home state of the baba's own firmware |

A program makes a call by its label. The kind and `sensitive` come from the entry in `calls` with that label.

### Rules of the Voss

1. **Saved before acknowledged.** An accepted, non-quiet action is cold before the voss answers.
2. **An old read never runs.** An agent acts through its session, which knows the `gen` it last read. If the baba moved on, the voss answers `409` with what changed. A person acts on a screen, which always shows the newest view.
3. **One run.** One voss runs a baba, in one VM. Tabs are screens of that run. While it runs a baba, the voss holds an OS lock (`flock`) for it. A second voss is refused, and the OS frees the lock when the first one ends, even by a crash.
4. **Any request wakes it.** It falls asleep when closed, when the voss stops, or after 15 minutes unseen and unused.
5. **A state its firmware refuses is never written over.** The baba stops and says why.
6. **It follows its firmware safely.** A new version is tried on the baba's state first. If it does not start or does not accept the state, the baba keeps its old version and says so. If it does, the baba runs it.
7. **Nothing replaces a body without a snapshot.** The voss takes one before a reset, before an undo, and before the first write of a new version. It keeps the newest 10 of each baba. Until somebody changes something, a new version writes no body. If a quiet change is what it writes first, `gen` grows too, because the snapshot has the old one.
8. **An undo goes back with the version.** The snapshot is opened by the version that wrote it. If the voss cannot find that version, it tries the one the baba has, and a refusal changes nothing. After going back to an older version, the baba does not follow its file by itself. It takes new firmware again when the file changes or when somebody asks.
9. **Born once.** The voss gives a new baba an id, a name, and an avatar, by the firmware's `birth` or its own rule. They stay unless somebody changes them.
10. **Kept once changed.** A baba that was only opened leaves no folder behind.

## 5. On Disk

```text
<home>/.baba/
├── settings.json              # tracked: settings of this home
├── settings.local.json        # ignored: settings of this checkout
├── blueprints/<firmware>.json # tracked: home state, written only by the voss
└── babas/<babaId>/            # ignored: one baba, whole
    ├── code/                  #   the firmware it runs and its screen; .baba.json: version, path, and what the file said
    ├── state.json             #   the state: envelope and body
    ├── snapshots/<gen>.json   #   cold copies of the state: why and when each was taken
    ├── update-failed.json     #   which new version it refused or an undo left, and why
    └── runtime.json           #   which voss runs it, only while awake

<firmware>/                    # in <home>/skills/, <home>/.agents/skills/, or <home>/.claude/skills/
├── blueprint.ts               # the program: what it is, state, view, act
├── text.ts                    # the view told for an agent (optional)
├── ui/                        # the view drawn for a person (optional)
├── avatar.svg                 # its image (optional)
├── dist/                      # built by its author; the voss never compiles
│   ├── blueprint.js           #   the firmware: one file
│   └── index.html, ui.js, …   #   its screen, and a copy of its image
└── SKILL.md                   # optional: for whoever changes the firmware

~/.babavoss/                   # the data folder: what belongs to no home
├── config/                    # the person's settings, the list of homes, given.json: the paths given to each home
├── state/                     # audit logs, agent journals, sessions, what was open
└── runtime/                   # the running voss: pid, port, token, log
```

- **The place decides.** The folder's name is the baba's id, and the folder's home is its home.
- **A baba shares the fate of its home.** Moving the home moves its babas. Deleting a worktree deletes them.
- **Settings merge in three layers:** the person's (`person`), the home's (`home`), and the checkout's (`local`). What the audit records and when it warns is part of the settings.
- **Nothing of the voss's own lands in a repository** except `.baba/settings.json` and `.baba/blueprints/`.

## 6. Reaching a Baba

| Who | Through | Sees |
| --- | --- | --- |
| A person | Baba Studio at `http://localhost:7777/<home>`, and a baba at `/<home>/<name>` | the baba's screen in a frame |
| An agent | `baba -s <session> <babaId or address> <route or action>` | the baba's own text: whole on first contact, then only the parts that changed |
| A screen | its own origin, `<firmware>.<babaId>.localhost:7777` | what the program shows, and actions, over one WebSocket |

- **Every baba has its own origin,** so browsers keep babas apart and a screen can connect only to its own baba.
- **An agent always names a baba,** by `babaId` or address (`foru`, `cl/foru`, `rocinante/cl/foru`). A bare firmware name is refused.
- **`baba` alone is the start.** It says where the agent is, which babas are there, which firmware can make more, and how to act. No skill is needed to operate a baba.
- **A session is one agent's context.** A read without a session starts one and is whole. It ends with a short handle, and the agent passes that back. An agent that lost its context has lost the handle, so it is told everything again.
- **Told once.** The client sends a session only the parts it has not read in that form. Guidance a session got long ago is sent again, because a context can forget and still hold its handle.
- **An agent hears of the person:** its next command says when a person opened or left a baba.
- **One browser tab shows one home.** The first path segment alone decides which. `/` is the voss's own page.

### Baba Studio

Studio is a bar and a palette over the baba in view. It exists to open the screens of running babas, and to switch between them.

- **The bar is the address at rest:** one small mark for the baba in view, at the bottom left. A dot on it says that something needs the person. On a page without a baba it is a plain way into the palette. A person can hide it in the settings.
- **The palette is that address, open to be changed.** `Ctrl K` or `⌘ K` opens it from anywhere: from inside a baba's screen too, and while the bar is hidden. A click on the bar opens it as well. It opens in the centre, with its field focused.
- **With a baba in view, the palette is for switching.** The running babas of this home come first, the one used last on top, and the one seen before this one is selected. So the key and then `Enter` lead back and forth between two babas.
- **Everything else is reached by typing:** a sleeping baba, firmware to make a new baba from, a worktree, another home. The list follows distance: this home, then the worktrees of its repository, then the other homes.
- **With nothing in view, the palette is the page.** It lists the homes and what runs in them, the one used last on top, and prefers no home.
- **A path is a place too.** The typed or pasted path of a folder opens that folder as a home. The path of a firmware file makes a baba from it, in the home in view.
- **`Tab` goes into a home without leaving the baba in view,** and `Backspace` in the empty field goes up again.
- **A home in a git repository shows its branch, and its worktrees stand under it.** A home without git shows neither, and works the same.
- **A baba has a link by its name:** `/<home>/<name>`. The link with its `babaId` goes on working. A name that is also a page of Studio (`babas`, `skills`, `audit`, `settings`) means the page, so such a baba is linked by its `babaId`.

| Object | Its face | Picking it | In its menu |
| --- | --- | --- | --- |
| **Voss** | its mark and name | lists its homes | address, version, `Audit`, `Settings` |
| **Home** | its avatar, name, and branch | lists its babas and firmware | address, folder, `Audit`, `Settings`, `Copy path`, `Remove` |
| **Firmware** | the left half of the pill, and its name | starts a new baba | what it is for, when to make one, `Audit`, `Settings` |
| **Baba** | its pill, and what it is about | shows its screen | name, address, last change, and every action |

- **One face, one menu.** An object looks the same wherever it shows, and its menu holds everything that can be done to it.
- **A waiting host call shows in every tab,** with `Approve` and `Decline`, also while the bar is hidden.
- **Studio reports what happened and never scores it.**

## 7. Host Calls Are Observed, Not Guarded

The person trusts the babas they run. The boundary exists to label, measure, and control what a baba does outside.

- **Firmware names its calls up front:** every call it can make, each with a `label`, a `kind` (`read`, `change`, `send`, `run`), and `sensitive`. The voss never guesses.
- **A call the firmware never named still runs,** and the log marks it as unnamed. The list is a statement to check against. It is not a gate. An unnamed call has no kind and follows no control, so it always runs.
- **Calls on the home state need no name.** The voss names them itself.
- **The person controls them:** `auto`, `ask`, or `off`, per kind or label, for calls an agent caused and for all others. By default only an agent's `send` asks.
- **A held call waits in memory.** The agent gets `202`. The call is dropped, never run, when the voss restarts or the baba closes.
- **Every call is recorded** with its outcome and its cause in the baba's audit log. The log also holds views, actions, and when the baba woke and slept.
- **The log is read for three things:** how the work came to its state; what is out of the ordinary, such as an unnamed call, a count that jumps, or an agent refused again and again; and what to improve, such as actions that always come in the same order or a call that costs too much.
- **File paths stay inside what the firmware declares.** That catches mistakes. It is not a security gate.
- **An agent can leave a note** about a baba that got in its way: the journal, kept beside the audit log.

## 8. Conventions

These make a baba good to use. None of them makes it a baba.

- **A title says what it is about.** A name says which one it is.
- **The text is promptware.** It says what the baba is for, what is true now, and what to do next, in the order an agent should read it. Guidance stands beside what it is about, and only while it applies.
- **A view offers only actions that can succeed,** and a refusal names every gap.
- **Text and screen tell the same view.** What a person can see or do on the screen, an agent can read or do in text. Where things stand on a screen is told in words: what is close, what comes first.
- **A screen keeps nothing of the work,** and acts only on a person's gesture.
- **State holds what the baba needs to go on.** What can be fetched again is fetched again.

The `babavoss` skill is one pointer: run `baba`. The client and each baba say the rest.

## 9. Layers

Build bottom-up. A layer never imports from a layer above it.

| Layer | Path | Holds |
| --- | --- | --- |
| **0 Contracts** | `backend/internal/contracts/`, `sdk/contracts/` | the types of §3 and §4, wire messages, error codes, ports |
| **1 Core** | `backend/internal/core/`, `backend/internal/salience/`, `sdk/core/` | rules without I/O |
| **2 Adapters** | `backend/internal/adapters/*/` | everything that touches the machine: files, git, skills, saved babas, host calls, the VM, the watcher, the service |
| **3 Programs** | `backend/internal/voss/`, `backend/internal/cli/`, `sdk/client/`, `sdk/ui/`, `frontend/` | the voss with embedded Studio, the CLI, what a screen uses, the UI kit, Studio |
| **4 Skills and tests** | `skills/`, `scripts/`, `tests/` | the `babavoss` skill, the `canvas` firmware, builds, specs |

- **A program reaches the machine only through ports.** Contracts declare them and adapters fill them. In `voss/` only `wire.go` imports adapters. `cli/` imports none: `backend/cmd/baba/` hands them in.
- **`cli/` never imports `voss/`.** It talks to the running voss over HTTP.
- **The voss calls a baba's program directly.** The VM is a port with `boot`, `view`, `act`, `dump`, and `birth`. A view comes out of it with its text. The socket is for screens only.
- **Studio is built the same way:** `frontend/core` holds rules, `voss` talks to the voss, `tab` holds one browser tab's state, `parts` draws the four objects, and `hud` and `pages` use them. Each imports only what stands before it.
- **A baba's program sees only `window.__baba*` and `babavoss/*`.**

## 10. Not Built Yet

- **The word firmware.** The code, its files, and its commands still say `blueprint`, and `skill` in some places. Names in code type here are the ones that work today.
- **The lock.** Today a voss writes its process id into `runtime.json`, and another one checks whether that process lives. Two that check at the same moment can both run the baba. With the lock, `runtime.json` only says which voss to visit.
- **A log that holds a whole run.** Time and chance come through the host, and the log has the seed of each run and the time the program was given for its start, each action, and each read by an agent. To run it all again, the log still lacks:
  - the body and the time the program got at boot
  - what an action was sent with
  - the answer of a host call, and when the program got it: the log has only its outcome, size, and time of ending
  - every timer that fired, and every event of a watched file
  - every view a person's screen asked for, the view after an action, and every dump: each can draw from chance
  - a view or an action in which the firmware itself failed
- **The runtime's own modules.** A program can import `qjs:os` and `qjs:std` by name. They reach no file of the machine, no program, and no environment. They do give a clock of their own, a sleep, and an exit, past the host.
- **Sessions.** §3 and §6 say them as they should be. The code still has one memory per baba and route of what "the agent" read, and `--gen` on every action. So an agent is told a route's text once, but the same guidance again on another route.
- **Time.** A baba cannot ask to be called later or on a schedule, so it cannot act by itself.
- **Inference.** There is no host call for asking a model.
- **Whole babas.** A program can run scripts from its firmware's folder through `host.exec`. Those do not travel with the baba.
- **Source in the baba.** A baba holds built firmware. Changing one baba alone needs its source.
- **Vosses that connect.** An address with another voss in front is refused.
