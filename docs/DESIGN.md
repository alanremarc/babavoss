# babavoss

> **A baba is one folder with a program and its state, and only a host runs it.**
>
> **A voss is that host: the program that runs the babas of one machine.**

This document says what a baba is, what it is not, and what the voss does for it. Design leads code: code and docs use the words of §3 and no others, and this document changes first when a rule changes.

## 1. What a Baba Is

Four things must exist. Without any one of them, it is something else.

| Must exist | Without it, you have |
| --- | --- |
| **Code:** a program the host can call | a file |
| **State:** what the program remembers, changed only by that program | a function |
| **One unit:** code and state in one folder under one id. Between two steps the folder is the whole baba. | an app with a database |
| **A host as its only outside:** the host runs it, calls it, and carries out what it asks | a process |

Two rules hold the four together:

1. **State changes only through the code.** Nothing else writes it: no person, no agent, no other program.
2. **The code reaches anything else only through the host.** It has no files, no network, and no machine of its own.

**That is the whole constraint.** A baba can be tiny or large, keep work or do work, wait to be used or act by itself. How it looks, what it is for, and how its logic is built are its own business.

### The Picture

A baba is a digital robot. People and agents operate it to get something out of the world.

| Part | In a baba |
| --- | --- |
| Body | its code |
| Memory | its state |
| Senses and hands | host calls |
| Control panel | its views and actions: a screen for a person, text for an agent |
| Operator | a person or an agent |

### What Follows

- **It is an individual.** Its id, its code, and its state are its own. Two babas from one blueprint can differ. A copied folder is another baba.
- **It is whole.** Its folder is all a host needs to run it. Move the folder, and the same baba goes on elsewhere.
- **It exists while nobody runs it.** Running is something a host does to it. Stopped between two steps, it loses nothing.
- **It keeps its own rules.** Its code accepts or refuses every change, so its state is always one its code allows.
- **Everything it does outside is seen,** because all of it passes through the host.
- **It is not an agent.** Its code decides what happens next. An agent decides its own next step.

## 2. What a Voss Is

A voss is one program on one machine (a Go binary on `127.0.0.1:7777`). It is the host of every baba there.

| It | Meaning |
| --- | --- |
| **runs** babas | each program in a VM of its own, one run per baba |
| **saves** them | every accepted change is on disk before it is acknowledged |
| **carries out** host calls | files, programs, and the network, in the person's name |
| **shows** them to a person | Baba Studio, and each baba's own screen |
| **answers** agents | the `baba` CLI: the same babas as text |
| **makes** them | from a skill's blueprint, with an id, a name, and an avatar |
| **records** what passes | one audit log per baba |

- **A voss owns no baba.** Babas live in their homes. A new voss that is shown the same homes runs the same babas.
- **A voss does not judge.** It runs the code, saves what the code accepted, and knows nothing about the work.
- **"Host" is the baba's word for whatever runs it.** A program calls `host.*`. Everywhere else, our host is called the voss.

## 3. Words

| Word | Meaning |
| --- | --- |
| **Baba** | One instance: code and state in one folder under one `babaId`. |
| **State** | What a baba remembers. |
| **View** | What a baba shows at a route: `title`, `facts`, `actions`, `links`. |
| **Action** | What an operator can do. The code accepts it or refuses it. |
| **Gen** | The count of accepted changes. It only grows. |
| **Host call** | A request from a baba to its host: `host.fs`, `host.exec`, `host.net`, `host.blueprint`. |
| **Screen** | A baba's page in a browser tab. It shows views and sends actions. It runs none of the program. |
| **Voss** | The host program of one machine. |
| **Home** | The folder a baba lives in. A git worktree is its own home. |
| **Blueprint** | What makes babas: the code a new one starts with, and optional rules for its name and avatar. |
| **Blueprint state** | State a home keeps for all babas of one blueprint, tracked by git. |
| **Skill** | What an agent reads: when to make a baba and how to use it. A blueprint is delivered in a skill's folder. |
| **Baba Studio** | The voss's screen for a person. |
| **`baba`** | The voss's command line for agents. |
| **Asleep, awake, shown** | Only its folder exists; the voss runs it; the voss runs it and a tab shows it. |
| **Address** | `voss/home/baba`: names a baba from the outside in. |

## 4. The Contract

### What the Code Gives

The program is one file, `blueprint.js`. It sets one global:

```ts
window.__baba = {
  view(route): BabaView                       // what is true now; changes nothing
  act(action, payload?, context?): ActResult  // accept and change, or refuse
  dump(): unknown                             // the whole state, as JSON
  load(state): void                           // take a state back, or refuse it
  birth?(input): { name?, avatar? }           // optional: name and avatar of a new baba
}
```

- **Accepted:** `{ ok: true, summary? }`. `gen` grows by one and the state is saved.
- **Accepted quietly:** `{ ok: true, quiet: true }`, for what is not worth keeping, such as a selection. `gen` stays and nothing is saved until the next change.
- **Refused:** `{ ok: false, status: 422, reason }`. State and `gen` stay.

### What the Voss Gives

| Host call | What it does |
| --- | --- |
| `host.fs.read`, `write`, `watch` | files inside the paths the blueprint declares |
| `host.exec` | runs one executable with arguments |
| `host.net` | makes one HTTP request |
| `host.blueprint.read`, `write`, `watch` | the blueprint state of the baba's own blueprint in its own home |

### Rules of the Voss

1. **Saved before acknowledged.** An accepted, non-quiet action is on disk before the voss answers.
2. **An agent's old `gen` never runs.** An agent's action names the `gen` it last saw. If the baba moved on, the voss answers `409` with what changed. A person acts on a screen, which always shows the newest view.
3. **One run.** One voss runs a baba, in one VM. Tabs are screens of that run. A second voss leaves a claimed baba alone.
4. **Any request wakes it.** It falls asleep when closed, when the voss stops, or after 15 minutes unseen and unused.
5. **A state its code refuses is never written over.** The baba stops and says why.
6. **It follows its blueprint safely.** New code is tried on the baba's state first. If it does not start or does not accept the state, the baba keeps its old code and says so.
7. **Born once.** The voss gives a new baba an id, a name, and an avatar, by the blueprint's `birth` or its own rule. They stay unless somebody changes them.
8. **Kept once changed.** A baba that was only opened leaves no folder behind.

## 5. On Disk

```text
<home>/.baba/
├── settings.json              # tracked: settings of this home
├── settings.local.json        # ignored: settings of this checkout
├── blueprints/<skill>.json    # tracked: blueprint state, written only by the voss
└── babas/<babaId>/            # ignored: one baba, whole
    ├── code/                  #   the program it runs, and its screen
    ├── state.json             #   state, gen, name, avatar, last change
    ├── reset.json             #   what the last reset cleared, for one undo
    ├── update-failed.json     #   which new code it refused, and why
    └── runtime.json           #   which voss runs it, only while awake

<skill>/                       # in <home>/skills/ or <home>/.agents/skills/
├── SKILL.md                   # for the agent
├── blueprint.json             # name, entry, dist, declared file paths
├── blueprint.ts               # the program
├── ui/                        # the screen (optional)
└── dist/                      # built by the skill's author; the voss never compiles

~/.babavoss/                   # the data folder: what belongs to no home
├── config/                    # the person's settings, the list of homes
├── state/                     # audit logs, agent journals, what was open
└── runtime/                   # the running voss: pid, port, token, log
```

- **The place decides.** The folder's name is the baba's id, and the folder's home is its home.
- **A baba shares the fate of its home.** Moving the home moves its babas. Deleting a worktree deletes them.
- **Settings merge in three layers:** the person's (`person`), the home's (`home`), and the checkout's (`local`). What the audit records and when it warns is part of the settings.
- **Nothing of the voss's own lands in a repository** except `.baba/settings.json` and `.baba/blueprints/`.

## 6. Reaching a Baba

| Who | Through | Sees |
| --- | --- | --- |
| A person | Baba Studio at `http://localhost:7777/<home>` | the baba's screen in a frame |
| An agent | `baba <babaId or address> <route or action>` | the view as text, or a diff since its last read |
| A screen | its own origin, `<skill>.<babaId>.localhost:7777` | views and actions over one WebSocket |

- **Every baba has its own origin,** so browsers keep babas apart and a screen can connect only to its own baba.
- **An agent always names a baba,** by `babaId` or address (`foru`, `cl/foru`, `rocinante/cl/foru`). A bare skill name is refused.
- **An agent hears of the person:** its next command says when a person opened or left a baba.
- **One browser tab shows one home.** The first path segment alone decides which. `/` is the voss's own page.

### Baba Studio

Studio is one HUD over the baba in view. It exists to open the screens of running babas.

| Object | Its face | A click | In its menu |
| --- | --- | --- | --- |
| **Voss** | its mark and name | lists its homes | address, version, `Audit`, `Settings` |
| **Home** | its avatar, name, and branch | lists its babas and skills | address, folder, `Audit`, `Settings`, `Copy path`, `Remove` |
| **Skill** | the left half of the pill, and its name | starts a new baba | what it is for, `Show skill`, `Audit`, `Settings` |
| **Baba** | its pill, and what it is about | shows its screen | name, address, last change, and every action |

- **One face, one menu.** An object looks the same wherever it shows, and its menu holds everything that can be done to it.
- **Two sheets, one inside the other:** the voss lists its homes, and a home lists its babas and skills.
- **A waiting host call shows in every tab,** with `Approve` and `Decline`.
- **Studio reports what happened and never scores it.**

## 7. Host Calls Are Observed, Not Guarded

The person trusts the babas they run. The boundary exists to label, measure, and control what a baba does outside.

- **Authors label calls:** `label`, `kind` (`read`, `change`, `send`, `run`), and `sensitive`. The voss never guesses. An unlabelled call still runs.
- **The person controls them:** `auto`, `ask`, or `off`, per kind or label, for calls an agent caused and for all others. By default only an agent's `send` asks.
- **A held call waits in memory.** The agent gets `202`. The call is dropped, never run, when the voss restarts or the baba closes.
- **Every call is recorded** with its outcome and its cause in the baba's audit log. The log also holds views, actions, and when the baba woke and slept.
- **File paths stay inside what `blueprint.json` declares.** That catches mistakes. It is not a security gate.
- **An agent can leave a note** about a baba that got in its way: the journal, kept beside the audit log.

## 8. Conventions

These make a baba good to use. None of them makes it a baba.

- **A title says what it is about.** A name says which one it is.
- **A view teaches the next call:** small facts, only actions that can succeed, and refusals that name every gap.
- **A screen shows the view and nothing private,** and acts only on a person's gesture.
- **State holds what the baba needs to go on.** What can be fetched again is fetched again.

`skills/babavoss/` teaches agents the voss and these conventions.

## 9. Layers

Build bottom-up. A layer never imports from a layer above it.

| Layer | Path | Holds |
| --- | --- | --- |
| **0 Contracts** | `backend/internal/contracts/`, `sdk/contracts/` | the types of §3 and §4, wire messages, error codes, ports |
| **1 Core** | `backend/internal/core/`, `backend/internal/salience/`, `sdk/core/` | rules without I/O |
| **2 Adapters** | `backend/internal/adapters/*/` | everything that touches the machine: files, git, skills, saved babas, host calls, the VM, the watcher, the service |
| **3 Programs** | `backend/internal/voss/`, `backend/internal/cli/`, `sdk/client/`, `sdk/ui/`, `frontend/` | the voss with embedded Studio, the CLI, what a screen uses, the UI kit, Studio |
| **4 Skills and tests** | `skills/`, `.claude/skills/`, `scripts/`, `tests/` | the `babavoss` skill, this repository's own `author` skill, builds, specs |

- **A program reaches the machine only through ports.** Contracts declare them and adapters fill them. In `voss/` only `wire.go` imports adapters. `cli/` imports none: `backend/cmd/baba/` hands them in.
- **`cli/` never imports `voss/`.** It talks to the running voss over HTTP.
- **The voss calls a baba's program directly.** The VM is a port with `view`, `act`, `dump`, `load`, and `birth`. The socket is for screens only.
- **Studio is built the same way:** `frontend/core` holds rules, `voss` talks to the voss, `tab` holds one browser tab's state, `parts` draws the four objects, and `hud` and `pages` use them. Each imports only what stands before it.
- **A baba's program sees only `window.__baba*` and `babavoss/*`.**

## 10. Not Built Yet

- **Time.** A baba cannot ask to be called later or on a schedule, so it cannot act by itself.
- **Inference.** There is no host call for asking a model.
- **Whole babas.** A program can run scripts from its skill's folder through `host.exec`. Those do not travel with the baba.
- **Source in the baba.** A baba holds built code. Changing one baba alone needs its source.
- **Vosses that connect.** An address with another voss in front is refused.
