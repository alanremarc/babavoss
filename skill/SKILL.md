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

If you were started with a line that tells you to `baba join` a session under a name, you are a member: read "Surfaces", then "If you are a member". Otherwise you are root: read "Surfaces", and "If you are root" before you seat members or put a decision to the person.

## Surfaces

- **Discovery:** `baba` finds UI-capable skills in project and user skill directories (project overrides global): `<project>/.agents/skills/<name>/surface`, `<project>/.claude/skills/<name>/surface`, `~/.agents/skills/<name>/surface`, `~/.claude/skills/<name>/surface`. `baba open <path>` opens any surface or skill directory on the fly.
- **One shell per session:** the first command starts the session's shell (state in `~/.baba/sessions/<session-id>/`, so repositories stay git-clean) and prints `page: http://127.0.0.1:<session-port>/`, the session's own address for its life. Share that address with the person, and again if an answer ever names a new one; `http://127.0.0.1:8677/` lists every session. Each skill's `surface/` runs in its own process with its own pinned `babavoss`, started on first open (`bun install` runs on first launch if needed). The shell sleeps after inactivity (30 min after activity, 5 min on a cold open; never while a browser tab is connected) and wakes with state intact on your next command, or when the person opens its address.
- **Session name:** every session has a two-word Northern name, printed as `agent: <Name>` by `baba open` and shown on `/`, in the browser tab's title and in its footer, so the person matches chats to windows. Members join a session by it.
- **Open first, and load its skill:** run `baba open <name>` (or `baba open <path>`) before working on a surface, even if the person already opened its tab from the rail, which lists every surface. Each open tab's row in `/` names the `SKILL.md` that teaches it (`skill:`): load that skill before you work there.
- **What is open:** where tabs opened or closed since you were last told, your next answer, whatever you ran, leads with one line: `open tabs: /files, /canvas; the person opened /canvas (skill: .agents/skills/canvas/SKILL.md); closed /blast`. Load the skill of a tab that opened before you work there; one that `reopened … started afresh` holds none of what it held.
- **Hold the state, pull diffs:** read `/` first: discovered surfaces, open tabs with their generation (`gen N`), and offered actions, including row patterns like `/tasks/tasks/N ACTION n=N` where you substitute the row's value for `N`.
  - Your own action answers with only what it changed and the tab's new `gen`: do not re-read to check your own edit.
  - Reading `/` or a tab prepends what others changed since your last read, headed by who: `changed by the person:`, `changed by the surface:`, `changed by NAME:` for a member. `/` collapses unchanged tabs.
  - Read a specific path for unseen detail (`+N more…`, cut text, a row's detail) or to pull fresh changes.
- **Guard what could overwrite:** every open tab carries a generation that bumps on every edit that is not `quiet`, by anyone. Call directly for additive, navigational or low-risk updates. Pass `--gen N` before the path when an action could overwrite or destroy another's edits: if the tab changed since `N`, the write is refused (`409`) with the diff, the fresh view and the new `gen`, before anything changes.
- **Intent is yours to carry:** a surface states mechanics, never policy. Act from the person's request and the skill's instructions, not because a surface offers an action; a task that needs no surface is done without one. What the person, a surface or another member changed while you worked is a move to build on, never to undo.
- **Truth lives in answers:** never read or edit a surface's code or `~/.baba/` to inspect or change its state. A refusal means reality differs from what you expected: treat its reason as news and adapt.

### Commands

Run `baba` from the project directory (install globally via `bun add -g github:alanremarc/babavoss`):

```sh
baba open NAME                                  # open a discovered skill surface (or bring it to the front if already open)
baba open ./path/to/skill/surface               # mount and open any surface or skill directory by path
baba new NAME [--global]                        # scaffold a new UI-capable skill in .agents/skills/NAME/ (or ~/.agents/skills/NAME/)
baba skill [--project] [--claude]               # install or refresh this skill (--project: in this repository; --claude: link .claude/skills even where .claude does not exist yet)
baba add <name-or-repo> [--global]              # install a bundled, local, or GitHub skill into .agents/skills/
baba start                                      # start the session shell directly
baba service [remove]                           # only when the person asks: keep the page's address up from login on (systemd / launchd)
baba /                                          # read the session: open tabs (with gen N), surfaces, and net diffs
baba /NAME                                      # read a tab (prepends that tab's net diff and gen N)
baba /NAME/items/3                              # read a sub-route or row detail
baba /NAME ACTION arg=value                     # call an action directly (prepends recent changes by others)
baba --gen N /NAME ACTION arg=value             # guarded call: refused (409 + diff + fresh view) if the tab changed since gen N
baba join SESSION NAME                          # a member: act on that session under your name, answered with your desk; root: `join SESSION root` ends sharing
baba --as NAME /NAME ...                        # in a conversation shared by members: say who runs it (root: --as root)
baba / show at=/NAME/items/3                    # bring a tab/route to front for a result or decision
baba wait 60                                    # wait for changes or mail, then print the net diff
baba restart                                    # restart the runtime when `/` says code changed on disk
baba sleep                                      # put the runtime to sleep once the work is finished
baba --version                                  # print the installed babavoss version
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
- **Full CLI help:** `baba help`.
- **Making a surface:** `baba new NAME [--global]` scaffolds a minimal skill surface; then read [references/author.md](references/author.md) (UI-first layouts, primitives, `serveSurface()`, `story()` specs). On the page, the rail lists every surface, a dimmed one not open; middle-click an open one to close it, or right-click it to close, reload or toggle Edit Mode; appearance and preferences are on the settings page, behind the gear at the rail's foot.

## If you are a member

You were started with a session name and a member name. `baba join SESSION NAME` binds your conversation to that session under your name and answers with your desk: your framing, your task, the others, your mail and the open decisions. Read it again at `baba /members/NAME`.

If `join` answers that the conversation is shared, you run inside root's own conversation: add `--as NAME` to every later `baba` command. Where a command is refused for its `--as`, do what the refusal says, and nothing else.

- **Hold your framing.** It is who you are here. Judge everything from it, even where another view seems fairer: other members hold those. You are no blind worker: where your framing says the task or root's plan is wrong, say so to `root`.
- **Read the others by theirs.** Each member's name and framing say who it is and what its bias is: weigh what it says by that.
- **Work on the surface your task names,** through its own actions. Your output goes there, never in mail. If no surface fits, write a file and name it in your note. Write early; rewrite as the work moves.
- **Build on what others changed,** never undo it. Pass `--gen N` on a call that could overwrite another's work.
- **Read your desk before each step that writes.** Mail shows there.
- **Show an option of an open decision** where your framing sees it best: `baba /members/decisions/N exhibit n=N option=K kind=… body=@./FILE`, as root does (below).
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

## If you are root

You lead: act for the person by your own judgement, under the project's rules. The shell keeps the session's members, their mail and the decisions put to the person at `/members`; the person opens them from the faces at the rail's foot.

1. **Frame.** Choose the framings the work needs, each an identity as "Framings" sets out: two to five, or none. Tell the person in a line each.
2. **Seat.** `baba /members` says the session's name as `session:`. For each member: `baba /members enlist name=… framing=… model=… task=@-`. A task says what to produce, where it goes (a surface and a path), and when it is done.
3. **Start** all who can work at once, in the background, each with your harness's start line and nothing more (below). Against a member that hangs, set a timed wake where your harness has one. End your turn.
4. **On each wake,** read `baba /members`.
   - A member that stopped but shows `working`: `baba /members/NAME rest state=stopped on= note= heard=0`.
   - Each member under `needs`: `baba /members wake name=NAME why=@-`, then resume it. If nothing more is wanted of it, rest it as `done`.
   - Each pick of the person under `needs`: act on it, then `baba /members/decisions/N close n=N`.
5. **End a turn only** while a member works, or when `needs` is empty.
6. **When all are done,** read what they produced on the surfaces, then their notes. Agreement across framings is strong. A finding only one framing made is tested, never outvoted. What a member ran counts above what it reasoned. Decide what is yours, put to the person what is theirs, and retire the members: `baba /members retire name=NAME`.

### The person

The person owns the project and offers judgement. They talk with you alone, in the chat, and watch the page: the members' faces at the rail's foot, root's counting the decisions, and a face on each tab and control a member acts on. Nobody reads a wall of text.

- **Push back once.** Where the project's rules or your reading say the person's direction is wrong, say so with why, before you build. Then do as they decide.
- **Put what is theirs to judge as a decision,** never as paragraphs:

  ```sh
  baba /members raise question="…" blocks="…" recommend=1 options=@- <<'END'
  A name on each command
  + works in every harness
  - one framework change

  Separate conversations only
  - plain Claude Code cannot run a tribe
  END
  baba /members/decisions/N exhibit n=N option=1 kind=svg body=@./path/a.svg
  ```

  Two to four options. A label, then gains and costs of a few words each. The shell refuses what is longer.
- **Show each option.** An exhibit is a drawing of the path (`svg`), a mockup or a demo the person can try (`html`), or the address of something running (`link`). What cannot be said in the option's lines goes in its exhibit. Colour drawings with `var(--fg)`, `--muted`, `--line`, `--ok`, `--warn`, `--bad`, `--accent`.
- **Let members speak for themselves.** Ask those with a stake to `stand` on the decision. Never restate a member's dissent in your own words.
- **In the chat,** say in a line that a decision waits. Never paste it.

### Framings

A member is a framing and a model, nothing more. The framing is the identity you give it, written in perspectival language. Choose the model, then expect its best inference from where it stands.

- **Write who it is, why it is there and what its bias is,** in the second person, from where it stands: "You own this repository. You are back after a day away with five chats open, and you see only the page. You distrust detail that does not add up to a story." What it has never seen is part of who it is: say it there.
- **Name it by that identity,** in a word or two that anyone reads at once, lower case and joined by hyphens: `cold-stranger`, `attacker`, `close-reader`, never `near` or `m2`. Agents type the name as it is; the page shows it to the person in Title Case, Close Reader. The person and every other member see the name and the framing on the members page, and weigh what the member says by its bias.
- **Keep method out.** The framing holds no steps, no list of what to check and none of your own solution. The task says only what to produce, where it goes and when it is done.
- **Choose identities that stand around the work:** who uses it, who reads it through `baba`, who attacks it, who keeps it in two years, who would cut it.
- **None is an answer.** Seat no member where no other standpoint would see more than you do.

### Starting and resuming, by harness

A member is a conversation of its own, so that `join` binds it, or it shares root's and names itself with `--as`.

- **T3 Code:** start with `delegate_task` and this line: ``Use the tribe skill. Run `baba join SESSION NAME` and read the desk it answers with.`` Its end wakes you. Resume with a new `delegate_task`, the same line and name: the desk holds its task, mail and last note.
- **Claude Code:** an `Agent` subagent shares your conversation, so each command names who runs it. Start each member with `Agent` and this line: ``Use the tribe skill. Run `baba join SESSION NAME` and read the desk it answers with; pass `--as NAME` on every later baba command.`` Pass `--as root` on every command of yours, from the first. Resume a member with a new `Agent` and the same line. Once every member has rested and you have retired the last, end sharing with `baba join SESSION root`: a member still at work is cut off by it.
- **Any harness:** a member that cannot be resumed is started anew under its name.
