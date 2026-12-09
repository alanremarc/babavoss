---
name: baba
description: Use when working on a project's Baba Voss surfaces (reading views, acting on tabs, or authoring and maintaining .baba/).
compatibility: Requires Bun 1.4 or later
---

# Baba Voss

This project has **surfaces** — live, stateful tools in `.baba/` shared between you (via `.baba/node_modules/.bin/baba`) and the person (in browser tabs). Both see the same state and act on the same thing. There are no hooks; call Baba on demand whenever work involves a surface.

## Core concepts

- **The shell & lifecycle:** `.baba/` runs one shell runtime per session with one page listing every surface and open tab. The first command auto-starts it and prints `page: http://127.0.0.1:<port>` — share that address with the person, and again if an answer ever names a new one. The runtime sleeps after inactivity (30 min after activity, 5 min on cold open; never while the page is visible) and wakes automatically on the next command with state intact. When `.baba/` code changes on disk in normal mode, `/` says so until you run `restart`.
- **Hold the state, pull diffs on demand:** Read `/` first to see available surfaces, open tabs, their current generations (`gen N`), and offered actions (including row patterns like `/tasks/tasks/N ACTION n=N`, where you substitute the row's value for `N`).
  - Your own action answers with only what it changed and the tab's new generation (`gen: N`) — do not re-read just to check your own edit.
  - Reading `/` or a tab prepends the net diff of anything the person or a surface changed since your last read (`changed by the person:` / `changed by the surface:`), and `/` collapses unchanged tabs.
  - Read a specific path when you need unseen detail (`+N more…`, truncated text, row detail) or want to pull fresh changes.
- **Optimistic concurrency (`--gen N`):** Every open tab carries a monotonic generation `gen` that bumps on every non-quiet edit by the person, a surface, or you. Every write to a tab must pass `--gen N` (already printed inside every `actions:` block). If the person or a surface changed the tab since you last read it, your write is refused safely — returning the net diff (`changed by the person:` / `changed by the surface:`), the refreshed view, and the new `gen`. Review what changed and re-run with the new `--gen N` only if your call still applies.
- **Intent is yours to carry:** A surface states mechanics (what is true, what can be done, what each action does), never policy. Act from the person's request and project instructions, not because a surface exists or suggests an action; a task that needs no surface is done without one. Changes made by the person or a surface while you work are moves to build on, never undo. Raise decisions that belong to the person in conversation.
- **Truth lives in answers:** Never read or edit a surface's code or `.baba/.state/` to inspect or change board state. A refusal means reality differs from what you expected — treat its reason as news and adapt rather than repeating or bypassing the surface.

## Usage guide

Run `.baba/node_modules/.bin/baba` from the project directory:

```sh
.baba/node_modules/.bin/baba /                                  # read root, open tabs (with gen N), and pull net diffs
.baba/node_modules/.bin/baba / open surface=NAME                # open a surface in a tab (starts at gen 1)
.baba/node_modules/.bin/baba /NAME                              # read a tab (prepends that tab's net diff and gen N)
.baba/node_modules/.bin/baba /NAME/items/3                      # read a sub-route or row detail
.baba/node_modules/.bin/baba --gen N /NAME ACTION arg=value     # call an action on a tab using its current generation N
.baba/node_modules/.bin/baba / show at=/NAME/items/3            # bring a tab/route to front for a result or decision
.baba/node_modules/.bin/baba wait 60                            # wait for person/surface changes, then print net diff
.baba/node_modules/.bin/baba restart                            # restart runtime after editing .baba/ code
.baba/node_modules/.bin/baba sleep                              # put runtime to sleep once board work is finished
```

### Reading actions & batching

- **`actions:` blocks are the whole syntax:** Only printed actions are offered, and tab `actions:` blocks already include `--gen N`. Substitute the action name for `ACTION` and provide every `name=value` input (`arg=@-` reads stdin, `arg=@./file` reads a file). Shell-level `/` actions (`open`, `close`, `show`) take no `--gen`.
- **Use `-e` programs for batches:** For more than a few calls, run one script:
  ```sh
  .baba/node_modules/.bin/baba /NAME -e - <<'EOF'
  const view = await read()
  for (const row of view.items) await call(row.at, "mark", { status: "done" })
  EOF
  ```
  `await read()` captures each tab's current `gen` automatically and each `await call()` advances it (or pass `--gen N` before `-e` to seed without reading). If the person edits mid-script, the next `call` fails cleanly with their diff and stops the script. Read IDs, paths, and titles inside the program rather than typing from memory.
- **`show` sparingly:** Use `/ show at=…` for a finished result or a decision waiting on the person, not for every intermediate step.

## Map

| Need | Where to read |
|---|---|
| **Build, edit, test, or configure `.baba/` surfaces** (`baba new`, models, actions, specs, `dev: true`) | Read [references/building.md](references/building.md) before making changes |
| **Design surface UIs** (focal intent, progressive disclosure, OOUX + copyable URIs, shadcn/Tailwind minimal craft, sidekick layouts, libraries) | Read [references/ui.md](references/ui.md) before designing or building UI |
| **Full CLI & `-e` program reference** | Run `.baba/node_modules/.bin/baba help` |
| **Migration notes after updating `babavoss`** | Read `.baba/node_modules/babavoss/CHANGELOG.md` |
