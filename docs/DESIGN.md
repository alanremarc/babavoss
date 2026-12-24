# babavoss

> **Outside, babavoss is one skill: it teaches an agent to write skills that carry firmware, which makes them stateful tools.**
>
> **Inside, it is a voss: a host that runs each tool's firmware, keeps every session with a tool as a baba, and gives each baba one address that works from any machine.**
>
> **Firmware reaches the world only through the host, so a person in a browser and an agent at a command line use the same baba, and everything it does is on record.**

This document says what each of these is, and what the voss does. Design leads code: code and docs use the words of §3 and no others, and this document changes first when a rule changes. §11 lists where the code does not follow yet.

## 1. From Outside: One Skill

A person installs one skill, `babavoss`. Everything else follows from it.

- **The skill teaches an agent to make a tool:** a skill with firmware in it. It also brings `baba`, the client of the voss.
- **A tool is a skill.** An agent finds it the way it finds any skill, through its harness. The voss finds it in the same skill folders. So a tool is installed, updated, and shared the way skills are, and the voss keeps no catalogue.

```text
<skill>/
├── SKILL.md       # promptware: when an agent reaches for this tool
├── firmware.js    # the tool's logic: one file
├── screen/        # optional: the view drawn for a person
└── avatar.svg     # optional: its image
```

- **`SKILL.md` works for an agent that never saw babavoss.** It says when to reach for the tool, how to start a baba of it, and where to get `baba` if the command is missing. So every tool leads back to the skill that made it.
- **`SKILL.md` and the firmware each say what the tool is for, to different readers.** `SKILL.md` tells an agent when to reach for it. The firmware's `about` is the one line a person reads in the palette.
- **Operating a baba needs no skill.** A baba's own text says what it is for and what to do next (§9).

## 2. From Inside: Six Parts

Each part takes a decision away from whoever makes a tool.

| Part | What it decides | Where |
| --- | --- | --- |
| **Firmware** | the shape of a tool: one file with a form, a boot, views, and actions | §5 |
| **Runtime** | how the logic runs, and that it can touch nothing by itself | §4 |
| **Sessions** | where state lives, and how it is saved, kept in snapshots, and forked | §4, §6 |
| **Host** | how a tool reaches files, programs, and the network, and that each call is seen | §7 |
| **Addresses** | how a person, an agent, or another machine names a baba | §8 |
| **Promptware** | how an agent learns that a tool exists, and how a baba tells what to do next | §1, §9 |

## 3. Words

| Word | Meaning |
| --- | --- |
| **babavoss** | The skill a person installs. It teaches an agent to make tools, and brings `baba`. |
| **Tool** | A skill with firmware in it. |
| **Skill** | A folder with a `SKILL.md` that an agent's harness reads. |
| **Firmware** | A tool's logic: one JavaScript file. A version of it is named by the hash of its content. |
| **Voss** | The host program of one machine. It runs firmware and keeps babas. |
| **Baba** | One session with a tool: a state the voss keeps, its snapshots, and the path of the firmware that runs it. |
| **State** | What a baba remembers. It makes the baba the same one over time. |
| **Envelope, body** | The two layers of a state: what the voss knows of every baba, and what only its firmware understands. |
| **Form** | The shape of a body, by name and number. |
| **Runtime** | Where the host runs a baba's firmware: a VM of its own. |
| **Run** | The time from waking to sleeping: one state, one version, one runtime, one lock. |
| **Cold, hot** | Where a state is: on disk, or in memory. |
| **Boot** | The moment firmware meets a body, at the start of a run: it writes the first one, takes it, migrates it, or refuses it. |
| **Snapshot** | A cold copy of a whole state at one `gen`, kept to put back or to fork from. |
| **Fork** | To start a new baba from a snapshot of another. |
| **Give** | To hand a baba another firmware file. |
| **View** | What a baba shows of its state at a route: what is true there, and the actions it offers. It is told two ways. |
| **Text** | A view told in words for an agent, in ordered parts. |
| **Screen** | A view drawn for a person, in a browser tab. It runs none of the firmware. |
| **Action** | What an operator can do. The firmware accepts it or refuses it. Each one names its sender. |
| **Gen** | The count of accepted changes. It only grows. |
| **Host call** | A request from firmware to its host: `host.fs`, `host.exec`, `host.net`. |
| **Folder** | The folder a baba points at. Its host calls reach files from there, and the voss looks for tools there. |
| **Address** | `voss/baba`, such as `rocinante/kizi`: names a baba from any machine. |
| **Context** | One agent's reading of babas, as a tab is one person's. The client keeps what a context has read. |
| **Baba Studio** | The voss's screen for a person: a bar and a palette. |
| **`baba`** | The voss's client for agents. |
| **Asleep, awake, shown** | Only its state exists; the voss runs it; the voss runs it and a tab shows it. |

## 4. What a Baba Is

A tool is used, and never decides. A baba is one session with a tool, and it remembers: its state is the work itself, not a setting. Three parts keep it going, and they change at different speeds.

| Part | What it does | Over a baba's life |
| --- | --- | --- |
| **State:** what the baba remembers | makes it this baba and no other | one, always changing |
| **Firmware:** the tool's logic, in versions | gives the state its meaning, and changes it | replaced now and then |
| **Runtime:** where the host runs the firmware | runs one version on the state | any that keeps the contract (§5) |

Three rules hold them together:

1. **State changes only through the firmware.** Nothing else writes it: no person, no agent, no other program. The host adds only the envelope around it.
2. **The firmware reaches anything else only through the host.** It has no files, no network, and no machine of its own. Time and chance count as outside too.
3. **A state has one run at a time.** Two runs would make two states, and so two babas.

### Session State and the World

- **The voss keeps the state.** A baba lives in its voss, behind its address. A browser tab and an agent's client only mirror it.
- **The world stays outside.** Files, repositories, and services are not a baba's state. Firmware reaches them through host calls, and holds no copy of what it can fetch again.
- **A baba points at a folder,** as a shell stands in one. The folder is a fact about the baba, and not where it is kept. Deleting the folder deletes no baba.
- **The same state is the same baba.** Its firmware, its runtime, and its folder can all be replaced.
- **A fork is a second baba with the same past.** It starts from a snapshot and goes its own way.
- **Asleep,** there is only the state. **Stuck,** the firmware at its path cannot read the state, and other firmware brings the baba back. **Gone,** the state is deleted.
- **A reset clears the body, not the baba.** Its envelope goes on, and `gen` with it.

### What the State Is Made Of

| Layer | Holds | Belongs to |
| --- | --- | --- |
| **Envelope** | id, name, avatar, `gen`, the last change, the folder, the path of the firmware, the version that last wrote the body, and the name of the body's form | the contract: it is the same for every baba, and the voss reads and writes it |
| **Body** | what the baba is about | the firmware: only it knows the meaning, and only it writes here |

- **The form is the shape of the body,** by name and number, such as `canvas/2`. The version says who wrote the body, and the form says how to read it.
- **The voss carries the form's name and never checks the body.**
- **The body outlives every version that wrote it.** So its form is what an author changes with the most care.

### Runs

A run is the time from waking to sleeping: one state, one version of the firmware, one runtime, one lock.

| | Cold state | Hot state |
| --- | --- | --- |
| **Asleep** | is the whole baba | there is none |
| **Awake** | follows with every kept change | is what the baba is now |

1. **Load:** the host reads the firmware at the baba's path, and brings the cold state into memory.
2. **Boot:** the firmware meets the state.
3. **Run:** the firmware changes the hot state, and each kept change goes cold before it is acknowledged.
4. **Sleep:** what is still only hot goes cold, and the run ends.

- **There is no hot swap.** When the file at the path changes, the run ends and the next one starts on the new file.
- **A crash is a sleep nobody planned.** It loses only what never went cold: quiet changes (§5).

### Boot

Firmware meets the body at boot. After boot it only ever sees its own form.

| It finds | It does |
| --- | --- |
| nothing | writes the first body: the baba starts |
| its own form | takes it |
| an older form | brings it into its own |
| any other form | tries, or refuses |

- **Firmware makes the first body.** The voss only writes the envelope.
- **Reading costs nothing. The first write is the commitment,** because from then on the body has the new version's form. So the voss takes a snapshot just before it.
- **A refusal changes nothing.** The baba waits and says why. It runs again when the file at its path can read the state, or when somebody gives it another file.
- **Git is the memory of old versions.** A snapshot names the version that wrote it, and a repository that holds that file can give it back by that name. The voss keeps no copy of any firmware.

### What Follows

- **It is an individual.** Two babas can share firmware, and never a state.
- **It explains itself.** Its views say what it is for and how to use it.
- **It keeps its own rules.** Its firmware accepts or refuses every change, so its state is always one its firmware allows.
- **It carries procedure.** Judgement stays with the operator. What needs no judgement moves into firmware, where it is exact and costs nothing to repeat.
- **Everything it does is recorded.** Every change passes through its firmware and every call outside passes through the host, so one log holds both, and each entry names its sender.
- **Its log shows what to change next.** Actions that always come in the same order are procedure still done by hand: the next thing to move into firmware.
- **It is not an agent.** People and agents shape its state, and its firmware decides what is accepted. An agent already holds all it did in its own context. A baba holds what others changed, and what outlasts that context.

## 5. Firmware

Firmware is one JavaScript file, `firmware.js`. Its author writes it by hand or builds it from source. The voss never compiles.

```ts
window.__baba = {
  form: string                                // the form of the body it writes, such as "canvas/1"
  about: About                                // what the tool is
  boot(found): void                           // meet the body at the start of a run: make the first one, take it, or refuse it
  view(route): View                           // what is true at a route, and what can be done; changes nothing
  text?(view): Part[]                         // that view told in words for an agent
  act(action, payload?, context?): ActResult  // accept and change, or refuse
  dump(): unknown                             // the whole body, as JSON
  birth?(input): { name?, avatar? }           // optional: name and avatar of a new baba
}

About = {
  name, description: string                   // the description is the one line a person reads
  version?: string                            // the author's label
  paths?: { read?, write?, watch? }           // the files its babas may reach
  calls?: { call, label, kind, sensitive? }[] // every host call it can make, by name (§7)
  settings?, coopCoep?: boolean               // its screen has a settings page; its page needs cross-origin isolation
}

found = { form, version, body } | null        // null for a new baba

View = {
  route, title: string                        // the title says what the baba is about
  facts: Record<string, unknown>              // what is true: the text and the screen both read it
  actions: { name, description, params? }[]   // what can be done now
  links?: string[]                            // other routes
}

Part = { key, text, actions? }                // in the order an agent should read them
```

- **The file says everything about itself.** Nothing beside it describes it to the voss.
- **Loading only describes and registers.** It changes nothing and calls nothing before boot. So one hash always says the same thing.
- **A version is named by the hash of the file,** the same hash git gives it. The author's own number is only a label.
- **Only the host calls firmware,** one entry at a time. So the order of the log is the order of the work.

| Entry | Who causes it | Changes the state |
| --- | --- | --- |
| boot | the host, once in every run | maybe |
| view, text | a person's screen, an agent's read | never |
| act | a person or an agent | yes |

- **One view, told twice.** `text` tells it to an agent, and the screen draws it for a person. Both get the view and never the state, so neither can say what the other cannot.
- **The text is written whole, every time.** What a reader was already told is the client's business (§8). A part keeps its `key` while it is about the same thing.
- **A part places the actions that belong to it.** The voss writes each placed action in the view's own words, leaves out one the view does not offer, and lists an offered one that no part placed at the end.
- **Both tellings are optional.** Without `text` an agent reads the facts and the actions as a listing. A tool without a screen is complete.

What `act` answers:

- **Accepted:** `{ ok: true, summary? }`. `gen` grows by one and the state is saved.
- **Accepted quietly:** `{ ok: true, quiet: true }`, for what is not worth keeping, such as a selection. `gen` stays, and the change stays hot.
- **Refused:** `{ ok: false, status: 422, reason }`. State and `gen` stay.

## 6. The Voss

A voss is one program on one machine (a Go binary on `127.0.0.1:7777`).

| It | Meaning |
| --- | --- |
| **keeps** babas | every state and its snapshots, in its own data folder |
| **runs** them | each firmware in a VM of its own, one run per baba |
| **saves** them | every kept change is cold before it is acknowledged |
| **carries out** host calls | files, programs, and the network, in the person's name |
| **shows** them to a person | Baba Studio, and each baba's screen |
| **answers** agents | the `baba` client: each baba's own text, told to each context once |
| **finds** tools | in the skill folders of a baba's folder, and in the person's own |
| **records** what passes | one log per baba |

- **A voss does not judge.** It runs the firmware, saves what the firmware accepted, and knows nothing about the work.
- **It keeps state, and no firmware.** A baba names the path of its firmware, and the voss runs what is there now.
- **It sees the tools an agent in that folder would see:** the skills of the folder, and the person's own. A firmware file outside any skill is given by its path.
- **Nothing of the voss lands in a repository.**
- **"Host" is the firmware's word for whatever runs it.** Firmware calls `host.*`. Everywhere else, our host is called the voss.

### Rules of the Voss

1. **Saved before acknowledged.** An accepted, non-quiet action is cold before the voss answers.
2. **An old read never runs.** An agent acts through its context, which knows the `gen` it last read. If the baba moved on, the voss answers `409` with what changed. A person acts on a screen, which always shows the newest view.
3. **One run.** The voss runs a baba in one VM, and tabs are screens of that run. It holds an OS lock (`flock`) for the baba while it runs.
4. **Any request wakes it.** It falls asleep when closed, when the voss stops, or after 15 minutes unseen and unused.
5. **A state its firmware refuses is never written over.** The baba waits and says why.
6. **Nothing replaces a body without a snapshot.** The voss takes one before a reset, before an undo, and before the first write of another version. It keeps the newest 10 of each baba.
7. **An undo puts a snapshot back, and the firmware at the path boots it.** If that firmware refuses, nothing changes, and the voss says which version wrote the snapshot.
8. **Started once.** The voss gives a new baba an id, a name, and an avatar, by the firmware's `birth` or its own rule. The name is its own in this voss.
9. **Kept once changed.** A baba that was only opened leaves nothing behind.

## 7. Host Calls Are Observed, Not Guarded

| Host call | What it does |
| --- | --- |
| `host.fs.read`, `write`, `watch` | files inside the paths the firmware declares, from the baba's folder |
| `host.exec` | runs one program with arguments, to its end |
| `host.net` | makes one HTTP request |

The person trusts the tools they run. The boundary exists to label, measure, and control what a baba does outside.

- **Firmware names its calls up front:** every call it can make, each with a `label`, a `kind` (`read`, `change`, `send`, `run`), and `sensitive`. It makes a call by its label.
- **A call the firmware never named still runs,** and the log marks it as unnamed. The list is a statement to check against. It is not a gate. An unnamed call has no kind and follows no control.
- **The person controls them:** `auto`, `ask`, or `off`, per kind or label, for calls an agent caused and for all others. By default only an agent's `send` asks.
- **A held call waits in memory.** The agent gets `202`. The call is dropped, never run, when the voss restarts or the baba closes.
- **Every call is recorded** with its outcome and its cause. The log also holds views, actions, and when the baba woke and slept.
- **Time and chance come from the host:** the time with every message, and one seed for each run, which the log holds.
- **The log is read for three things:** how the work came to its state; what is out of the ordinary, such as an unnamed call or an agent refused again and again; and what to improve, such as actions that always come in the same order.
- **File paths stay inside what the firmware declares.** That catches mistakes. It is not a security gate.
- **A program can keep running beside a baba.** The voss starts it when the firmware asks, and stops it when the run ends.
- **An agent can leave a note** about a tool that got in its way: the journal, kept with the logs.

## 8. Addresses and Reach

**One address names a baba from anywhere:** `voss/baba`. On its own machine the name alone is enough.

| Who | Through | Sees |
| --- | --- | --- |
| A person | Baba Studio at `http://<voss>:7777/<name>` | the baba's screen in a frame |
| An agent | `baba <name or address> <route or action>` | the baba's own text: whole on first contact, then only the parts that changed |
| A screen | its own origin, `<babaId>.localhost:7777` | what the firmware shows, and actions, over one WebSocket |

- **Every baba has its own origin,** so browsers keep babas apart and a screen can connect only to its own baba.
- **A voss answers its own machine.** A client on that machine reads the voss's token from its data folder, as today.
- **From another machine, a client needs a baba's own token.** A person makes one for a baba and can take it back. The address with the other voss in front, and the token, are all an agent needs.
- **`baba` alone is the start.** It says where the agent is, which babas run, which tools can start more, and how to act.
- **`baba new <tool or file>` starts a baba,** `baba fork <baba>` starts one from another's state, and `baba give <baba> <file>` hands a baba another firmware file.
- **A context is one agent's reading.** A read without a context starts one and is whole. It ends with a short handle, and the agent passes that back.
- **Told once.** The client sends a context only the parts it has not read in that form.
- **An agent hears of the person:** its next command says when a person opened or left a baba.

### Baba Studio

Studio is a bar and a palette over the baba in view. It shows babas side by side, whatever folder each points at.

- **The bar is the address at rest:** one small mark for the baba in view, at the bottom left. A dot on it says that something needs the person. A person can hide it in the settings.
- **The palette is that address, open to be changed.** `Ctrl K` or `⌘ K` opens it from anywhere: from inside a baba's screen too, and while the bar is hidden. It opens in the centre, with its field focused.
- **With a baba in view, the palette is for switching.** The running babas that point at the same folder come first, the one used last on top, and the one seen before this one is selected. So the key and then `Enter` lead back and forth between two babas.
- **Everything else is reached by typing:** a sleeping baba, a tool to start a new baba from, another folder. The list follows distance: this folder, then the worktrees of its repository, then the other folders.
- **With nothing in view, the palette is the page.** It lists the folders and what runs for them, the one used last on top, and prefers none.
- **A path is a place too.** The typed path of a folder lists what points there and what can start there. The path of a firmware file starts a baba from it.
- **A folder in a git repository shows its branch, and its worktrees stand under it.** A folder without git shows neither, and works the same.
- **A baba's link is its name:** `/<name>`. Studio's own pages start with `/-/`, so no name is taken.
- **One face, one menu.** A voss, a folder, a tool, and a baba each look the same wherever they show, and the menu of each holds everything that can be done to it.
- **A waiting host call shows in every tab,** with `Approve` and `Decline`, also while the bar is hidden.
- **Studio reports what happened and never scores it.**

## 9. Conventions

These make a tool good to use. None of them makes it a tool.

- **A title says what a baba is about.** A name says which one it is.
- **The text is promptware.** It says what the baba is for, what is true now, and what to do next, in the order an agent should read it. Guidance stands beside what it is about, and only while it applies.
- **A view offers only actions that can succeed,** and a refusal names every gap.
- **Text and screen tell the same view.** What a person can see or do on the screen, an agent can read or do in text.
- **A screen keeps nothing of the work,** and acts only on a person's gesture.
- **State holds what the baba needs to go on.** What can be fetched again is fetched again.
- **A tool starts as text.** It gets a screen when a person wants their hands on the work.

## 10. On Disk and in Code

```text
~/.babavoss/                   # everything the voss keeps
├── babas/<babaId>/            # one baba
│   ├── state.json             #   the state: envelope and body
│   ├── snapshots/<gen>.json   #   cold copies of the state: why and when each was taken
│   ├── log.jsonl              #   what passed: views, actions, calls, waking, sleeping
│   └── lock                   #   held while the baba runs
├── config/                    # the person's settings, and firmware paths given outside any skill
└── runtime/                   # the running voss: pid, port, token, log
```

A tool's folder is in §1. It lies in `<folder>/skills/`, `<folder>/.agents/skills/`, `<folder>/.claude/skills/`, or one of the person's own skill folders.

Build bottom-up. A layer never imports from a layer above it.

| Layer | Path | Holds |
| --- | --- | --- |
| **0 Contracts** | `backend/internal/contracts/`, `sdk/contracts/` | the types of §3 and §5, wire messages, error codes, ports |
| **1 Core** | `backend/internal/core/`, `backend/internal/salience/`, `sdk/core/` | rules without I/O |
| **2 Adapters** | `backend/internal/adapters/*/` | everything that touches the machine: files, git, skills, saved babas, host calls, the VM, the watcher, the service |
| **3 Programs** | `backend/internal/voss/`, `backend/internal/cli/`, `sdk/client/`, `sdk/ui/`, `frontend/` | the voss with embedded Studio, the CLI, what a screen uses, the UI kit, Studio |
| **4 Skills and tests** | `skills/`, `scripts/`, `tests/` | the `babavoss` skill, the `canvas` tool, builds, specs |

- **A program reaches the machine only through ports.** Contracts declare them and adapters fill them. In `voss/` only `wire.go` imports adapters. `cli/` imports none: `backend/cmd/baba/` hands them in.
- **`cli/` never imports `voss/`.** It talks to the running voss over HTTP.
- **The voss calls firmware directly.** The VM is a port with `boot`, `view`, `act`, `dump`, and `birth`. The socket is for screens only.
- **Firmware sees only `window.__baba*` and `babavoss/*`.**

## 11. Not Built Yet

The code was built for an earlier form of this design. Names in code type are the ones that work today.

- **Babas kept by the voss.** Today a baba lives in the folder it points at, under `.baba/babas/`, which the code calls its home. Homes have settings of their own in two more layers, a state shared by the babas of one tool (`host.blueprint`, `.baba/blueprints/`), and a place in every address: `voss/home/baba` and `/<home>/<name>`. Deleting a worktree deletes its babas.
- **Firmware run from its path.** Today a baba keeps a copy of its firmware and screen in `code/`, tries a new version before taking it, and notes a refused one in `update-failed.json`. An undo looks for the older version in git and runs it.
- **The skill as the package.** Today the firmware is `dist/blueprint.js` in a skill, with its screen beside it. The code, its files, and its commands say `blueprint`, and `skill` where this document says tool.
- **The commands.** `baba open <skill>` and `baba give <file>` start a baba, `baba give <file> --to <baba>` hands one a file, there is no `fork`, and `baba` alone prints its usage.
- **Studio by folder.** The palette lists homes, and Studio's own pages take four names: `babas`, `skills`, `audit`, `settings`.
- **A baba's own token, and a voss on another machine.** An address with another voss in front is refused.
- **A program that keeps running beside a baba.**
- **The lock.** Today a voss writes its process id into `runtime.json`, and another one checks whether that process lives.
- **Contexts.** The code has one memory per baba and route of what "the agent" read, and `--gen` on every action.
- **A log that holds a whole run.** The log has the seed of each run and the time of each action and read. To run it all again it still lacks: the body and time at boot, what an action was sent with, the answer of a host call, timers and file events, views for a screen, and entries in which the firmware failed.
- **The runtime's own modules.** Firmware can import `qjs:os` and `qjs:std` by name. They reach no file, no program, and no environment of the machine, but they give a clock, a sleep, and an exit past the host.
- **Time.** A baba cannot ask to be called later, so it cannot act by itself.
- **Inference.** There is no host call for asking a model.
