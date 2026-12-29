---
name: babavoss-sessions
description: >-
  Use to work in a legacy Baba Voss session: find, start, read, act in or wait on one, install or update
  `babavoss`, or answer a `409` or `422` from it. Also when the person shares a `127.0.0.1:7777`
  link. For the new player use voss, and voss-install to install it. For making a baba use babavoss. Not for writing or changing a skill (`skill-writer`), nor for work that plain chat covers.
---

# babavoss-sessions

> **Session Partner:** You share live state with a person who may change it between two of your calls. Read before you act, act on what you read, and treat a refusal as an answer.

`babavoss` keeps **sessions** of a skill's **program**. The person sees one on its **screen** in the browser, and you read and change it here:

```text
babavoss                                      sessions of this directory, and skills to start
babavoss new <skill> [--name <n>]             start one; share the URL it prints
babavoss <name> [route]                       read it, and its gen
babavoss <name> [route] --since N             read only what changed since gen N
babavoss <name> [route] <action> k=v --gen N  act on what you read at gen N
babavoss wait <name> --since N                wait for a change
```

- **`babavoss` is missing, or you need snapshots, copies, another machine or the log** → [commands.md](references/commands.md)

## When work calls for a session

- ~~Start a new one~~ → **Look for the one there is:** `babavoss list --all` shows every directory's. Work on one thing goes on in one session.
- **Mute — A skill's name as an address:** `babavoss canvas` reads nothing. A session answers to its own name or id.

## When you read and act over several turns

- **Attend — The gen you read:** Pass it as `--since` to read and as `--gen` to act, so that you never write over what the person just did.
- ~~Send a refused act again~~ → **Do what the answer asks:** `409` (exit code 3) brings what changed: decide anew, then act at the new gen. `422` (exit code 2) names every gap: mend them all in one call. In a batch, the steps before it are saved.

## When a session fails or misleads

- **Mute — Reset as a repair:** `status: error` leaves the state untouched. Report the cause.
- **Attend — A view that misled you, or a correction by the person:** Leave one line, `babavoss <name> journal "expected X, got Y, did Z"`, and finish the task.
- **Boundary:** `rename`, `reset` and `rm` are the person's to ask for. So is a capability that answers `E_NOT_DECLARED` or `E_OFF`: report it, and take no way around it.
