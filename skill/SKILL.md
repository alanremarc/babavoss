---
name: baba
description: Use when working with Baba Voss skill surfaces (opening tabs by skill name or path, reading views, acting with --gen, pointing with show, or running -e scripts) or authoring a live surface inside a skill.
compatibility: Requires Bun 1.4 or later
---

# Using Baba Voss

Baba Voss gives agent skills **live, stateful UI surfaces** shared between you (via `baba`) and the person (in browser tabs). Both see the same state and act on the same thing. There is no project boilerplate and no hooks — call `baba` on demand whenever work involves a skill surface.

## Core concepts

- **Skill-native discovery & ad-hoc paths:** Baba auto-discovers UI-capable skills in project and user skill directories (project overrides global):
  1. `<project>/.agents/skills/<name>/surface`
  2. `<project>/.claude/skills/<name>/surface`
  3. `~/.agents/skills/<name>/surface`
  4. `~/.claude/skills/<name>/surface`
  You can also open any arbitrary surface or skill directory on the fly via `baba open <path>`.
- **Evergreen Host & per-session Shell:** One shell runtime runs per chat session (state stored in `~/.baba/sessions/<session-id>/`, keeping repos git-clean). The first command auto-starts it and prints `page: http://127.0.0.1:<session-port>/`, the session's own address for its life — share that address with the person, and again if an answer ever names a new one; `http://127.0.0.1:8677/` lists every session. Each skill's `surface/` runs in its own isolated OS process with its own pinned `babavoss` SDK version, spawned lazily on first open (`bun install` runs automatically on first launch if needed) and reverse-proxied on the shell's single port. The shell sleeps after inactivity (30 min after activity, 5 min on cold open; never while a browser tab is connected) and wakes with state intact on your next command, or when the person opens its address.
- **Session identity (Northern name):** Every session gets a unique 2-word Northern name, which is also its address (printed as `agent: <Name>` by `baba open` and shown on `/`, in the browser tab title, and in the browser footer) so the person can match concurrent chats to their browser windows.
- **Opening & agent acknowledgement:** Always run `baba open <name>` (or `baba open <path>`) first when activating a skill surface — even if the person already opened its tab from the UI launcher (`+` / `⌘P`). Tabs opened by the person stay visually marked as unacknowledged (dashed outline, `unacknowledged: true` in `/`) until you run `baba open <name>`, which registers your acknowledgement and turns the tab into a shared surface.
- **Hold the state, pull diffs on demand:** Read `/` first to see discovered surfaces, open tabs, their current generations (`gen N`), and offered actions (including row patterns like `/tasks/tasks/N ACTION n=N`, where you substitute the row's value for `N`).
  - Your own action answers with only what it changed and the tab's new generation (`gen: N`) — do not re-read just to check your own edit.
  - Baba tracks both `/` and per-route last-seen views: reading `/` or a tab prepends the net diff of anything the person or a surface changed since your last read — including sub-route and `detail()` edits (`changed by the person:` / `changed by the surface:`) — and `/` collapses unchanged tabs.
  - Read a specific path when you need unseen detail (`+N more…`, truncated text, row detail) or want to pull fresh changes.
- **Opt-in generation lock (`--gen N`) & piggybacked diffs:** Every open tab carries a monotonic generation `gen` (printed on reads, tab headings, and call responses) that bumps synchronously on every non-quiet edit by the person (including proxied browser edits), a surface, or you; `quiet: true` actions never bump `gen`.
  - **Unlocked calls (default):** Call any action directly without `--gen` for additive, navigational, or low-risk updates — the call succeeds immediately and prepends any `changed by the person:` / `changed by the surface:` net diff since your last interaction, saving a turn.
  - **Guarded calls (`--gen N`):** Pass `--gen N` whenever an action could overwrite or destroy edits the person may have made. If the tab changed since generation `N`, your write is refused safely (`409`) with the net diff, refreshed view, and new `gen` before mutating anything.
- **Intent is yours to carry:** A surface states mechanics, never policy. Act from the person's request and skill instructions, not because a surface exists or suggests an action; a task that needs no surface is done without one. Changes made by the person or a surface while you work are moves to build on, never undo. Raise decisions that belong to the person in conversation.
- **Truth lives in answers:** Never read or edit a surface's code or `~/.baba/` state to inspect or change board state. A refusal means reality differs from what you expected — treat its reason as news and adapt.

## Commands

Run `baba` from the project directory (install globally via `bun add -g github:alanremarc/babavoss`):

```sh
baba open NAME                                  # open a discovered skill surface (or acknowledge/focus it if already open)
baba open ./path/to/skill/surface               # mount and open any surface or skill directory by path
baba new NAME [--global]                        # scaffold a new UI-capable skill in .agents/skills/NAME/ (or ~/.agents/skills/NAME/)
baba skill [--project] [--claude]               # install or refresh the bundled baba skill
baba add <name-or-repo> [--global]              # install a bundled, local, or GitHub skill into .agents/skills/
baba start                                      # start the session shell directly
baba service [remove]                           # only when the person asks: keep the page's address up from login on (systemd / launchd)
baba /                                          # read root, open tabs (with gen N), and pull net diffs
baba /NAME                                      # read a tab (prepends that tab's net diff and gen N)
baba /NAME/items/3                              # read a sub-route or row detail
baba /NAME ACTION arg=value                     # call an action directly (succeeds and prepends recent person/surface diffs)
baba --gen N /NAME ACTION arg=value             # guarded call: refuses (409 + diff + fresh view) if tab changed since gen N
baba --as NAME /NAME ...                        # in a conversation shared by members: say who runs it (root: --as root)
baba / show at=/NAME/items/3                    # bring a tab/route to front for a result or decision
baba wait 60                                    # wait for person/surface changes, then print net diff
baba restart                                    # restart runtime when `/` says code changed on disk
baba sleep                                      # put runtime to sleep once board work is finished
baba --version                                  # print installed babavoss version
```

### Reading actions & batching

- **`actions:` blocks are the whole syntax:** Only printed actions are offered. Substitute the action name for `ACTION` and provide every `name=value` input (`arg=@-` reads stdin, `arg=@./file` reads a file). Add `--gen N` before the path when guarding a destructive or overwrite action.
- **Use `-e` programs for batches:** For more than a few calls, run one script:
  ```sh
  baba /NAME -e - <<'EOF'
  const view = await read()
  for (const row of view.items) await call(row.at, "mark", { status: "done" })
  EOF
  ```
  `await read()` captures each tab's current `gen` automatically and each `await call()` advances it (or pass `--gen N` before `-e`). If the person edits mid-script, the next `call` fails cleanly with their diff and stops. Read IDs, paths, and titles inside the program rather than typing from memory.
- **`show` sparingly:** Use `/ show at=…` for a finished result or a decision waiting on the person, not for every intermediate step.
- **Full CLI help:** Run `baba help`.
- **Creating or editing skill surfaces:** Run `baba new NAME [--global]` to scaffold a minimal skill surface in `.agents/skills/NAME/` (or `~/.agents/skills/NAME/`), then read [references/author.md](references/author.md) on demand (UI-first 2-layer layouts, primitive sets, `serveSurface()`, and `story()` specs). Middle-click a tab on the rail to close it, right-click it to close, reload or toggle Edit Mode, or drag it along the rail to reorder it (the order is kept for the project); shell appearance and preferences live in the right-edge gear icon.
