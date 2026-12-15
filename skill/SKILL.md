---
name: tribe
description: Use when working with Baba Voss surfaces (opening tabs by skill name or path, reading views, acting with --gen, pointing with show, running -e scripts, or authoring a live surface inside a skill); when work would gain from members, subagents that each hold one identity (the person served, an attacker, whoever keeps it in two years); when a decision is the person's to make and should be put to them where they can see it; or when you were started with a line that tells you to `baba join` a session under a member name.
compatibility: Requires Bun 1.4 or later
---

# Tribe

Baba Voss gives agent skills **live, stateful UI surfaces**: tools an agent works with for a person. You read and act on a surface through `baba`; the person watches and steers the same state in a browser tab. **Tribe** is the shell those tabs live in, one per chat session, and the agents who work in it:

- **The person** owns the project and offers judgement. They talk only with root, in the chat, and watch the page.
- **Root** is the agent the person talks to. It leads: it does the work by its own judgement, seats members where more than one view helps, weighs what they produce and puts to the person what is theirs to decide.
- **A member** is an agent root started to hold one identity, its framing, on the shared work. It works on the same surfaces, sees what the others change and talks to them by mail.

If you were started with a line that tells you to `baba join` a session under a name, you are a member: read "Surfaces", then "If you are a member". Otherwise you are root: read "Surfaces", and [references/root.md](references/root.md) before you seat members or put a decision to the person.

## Surfaces

- **Page address:** the first command prints `page: http://127.0.0.1:<port>/`, the session's address for its life. Give it to the person, and again whenever an answer names a new one; `http://127.0.0.1:8677/` lists every session. A sleeping session wakes on your next command, its state kept.
- **Session name:** `baba open` prints it as `agent: <Name>`. The person matches the chat to the tab's title by it, and members join by it.
- **Open first, and load its skill:** run `baba open <name>` (or `baba open <path>`, any surface or skill directory) before working on a surface, even if the person already opened its tab from the rail. Each open tab's row in `/` names the `SKILL.md` that teaches it (`skill:`): load that skill before you work there.
- **What is open:** where tabs opened or closed since you were last told, your next answer leads with an `open tabs:` line. Load the skill of each tab it says opened before you work there; one that `reopened … started afresh` has lost what it held.
- **Hold the state, pull diffs:** read `/` first: discovered surfaces, open tabs with their generation (`gen N`), and offered actions.
  - Your own action answers with only what it changed and the tab's new `gen`: do not re-read to check your own edit.
  - Reading `/` or a tab prepends what others changed since your last read, headed by who: `changed by the person:`, `changed by the surface:`, `changed by NAME:` for a member. `/` collapses unchanged tabs.
  - Read a specific path for unseen detail (`+N more…`, cut text, a row's detail) or to pull fresh changes.
- **Guard what could overwrite:** every open tab carries a generation that bumps on every edit that is not `quiet`, by anyone. Call directly for additive, navigational or low-risk updates. Pass `--gen N` before the path when an action could overwrite or destroy another's edits: if the tab changed since `N`, the write is refused (`409`) with the diff, the fresh view and the new `gen`, before anything changes.
- **Intent is yours to carry:** a surface states mechanics, never policy. Act from the person's request and the skill's instructions, not because a surface offers an action; a task that needs no surface is done without one. What the person, a surface or another member changed while you worked is a move to build on, never to undo.
- **Truth lives in answers:** never read or edit a surface's code or `~/.baba/` to inspect or change its state. A refusal means reality differs from what you expected: treat its reason as news and adapt.

### Commands

Run `baba` from the project directory:

```sh
baba open NAME | PATH                   # open a surface, or bring its tab to the front
baba /  ·  baba /NAME  ·  baba /NAME/x/3  # read the session, a tab, a sub-route (each prepends what others changed)
baba [--gen N] /NAME ACTION arg=value   # call; with --gen, refused (409 + diff + fresh view) if the tab moved
baba / show at=/NAME/x/3                # bring a result or a decision to the front of the person's page
baba wait 60                            # wait for a change or mail, then print what changed
baba restart                            # when `/` says code changed on disk
baba sleep                              # put the runtime to sleep once the work is finished
baba join SESSION NAME  ·  --as NAME    # members (below)
baba help                               # everything else: new, add, skill, start, follow, --version; service only when the person asks
```

- **`actions:` blocks are the whole syntax:** only printed actions are offered. Substitute the action's name for `ACTION` and give every `name=value` input (`arg=@-` reads stdin, `arg=@./file` reads a file). Pass any text that holds backticks or quotes through stdin: inside a shell's double quotes a backtick runs a command.
- **Use `-e` programs for batches:** for more than a few calls, run one script:
  ```sh
  baba /NAME -e - <<'EOF'
  const view = await read()
  for (const row of view.items) await call(row.at, "mark", { status: "done" })
  EOF
  ```
  `await read()` captures each tab's `gen` and each `await call()` advances it (or pass `--gen N` before `-e`). If someone edits mid-script, the next `call` fails with their diff and stops. Read ids, paths and titles inside the program rather than typing them from memory.
- **`show` sparingly:** use `/ show at=…` for a finished result or a decision waiting on the person, not for every step.
- **Making a surface:** `baba new NAME [--global]` scaffolds a minimal skill surface; then read [references/author.md](references/author.md). On the page, middle-click a surface on the rail to close it, or right-click it to close, reload or toggle Edit Mode; appearance and preferences are behind the gear at the rail's foot.

## If you are a member

You were started with a session name and a member name. `baba join SESSION NAME` binds your conversation to that session under your name and answers with your desk: your framing, your task, the others, your mail and the open decisions. Read it again at `baba /members/NAME`.

If `join` answers that the conversation is shared, you run inside root's own conversation: add `--as NAME` to every later `baba` command. Where a command is refused for its `--as`, do what the refusal says, and nothing else.

- **Hold your framing.** It is who you are here. Judge everything from it, even where another view seems fairer: other members hold those. You are no blind worker: where your framing says the task or root's plan is wrong, say so to `root`.
- **Read the others by theirs.** Each member's name and framing say who it is and what its bias is: weigh what it says by that.
- **Work on the surface your task names,** through its own actions. Your output goes there, never in mail. If no surface fits, write a file and name it in your note. Write early; rewrite as the work moves.
- **Build on what others changed,** never undo it. Pass `--gen N` on a call that could overwrite another's work.
- **Read your desk before each step that writes.** Mail shows there.
- **Show an option of an open decision** where your framing sees it best: `baba /members/decisions/N exhibit n=N option=K kind=… body=@./FILE`, as root does.
- **Say what one member needs to know to that member:** `baba /members/NAME say to=OTHER text=@-` (also `to=all`, `to=root`). Disagree where the work is, on its surface.
- **The person talks only with root.** Where an open decision touches your framing, stand on it, in one line the person reads as written: `baba /members/decisions/N stand n=N option=K text=…` (`option=0` if you back none). Anything longer goes to `root`.
- **If you need another's work, wait:** `baba wait 120` ends on a change or on mail. If what ended it is not what you need, wait again, three times at most. Then rest as waiting on that member.
- **Before you stop, rest, every time:**

  ```sh
  baba /members/NAME rest state=done on= note=@- heard=LATEST
  baba /members/NAME rest state=waiting on=WHOM note=@- heard=LATEST
  ```

  `note` is your result, or what you need, in a few lines. `LATEST` is your desk's `latest`. A refusal is news: act on it, then rest again. Then stop, with a final reply of one line. Root wakes you when what you wait for is there.
- **Start no subagents.**
