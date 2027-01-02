# Changelog

Release notes for Voss and `babavoss`, newest first. Releases are tagged `vX.Y.Z` on GitHub; upgrade the `babavoss` binary anytime with `babavoss update` (or `curl -fsSL https://babavoss.org/install.sh | sh`) and refresh the skills with `npx skills add alanremarc/babavoss -g --skill babavoss-sessions skill-writer`. When upgrading across multiple versions, read every section from your current version up—later rules supersede earlier ones.

## 0.101.1

**The face in every project.** In a checkout of Voss, the faces of all your conversations now live in that checkout, at one address, whichever project the agent works in. The other projects no longer have to be registered for it. With Voss installed from a release, a face still lives in the project the agent works in.

- **Links:** a row on the face can open a view in Voss or a web page, such as a pull request.
- **Used more often:** agents now also turn to the face for long-term plans, working artifacts and links worth keeping in view, and not only when you ask for it.
- **Faces from 0.101.0:** those of other projects stay behind in `.local/threads/` of their project. Move a folder from there into `.local/threads/` of the checkout to keep it.

**To upgrade Voss from 0.100.0 or earlier, run its update twice,** as described for 0.101.0. From 0.101.0 once is enough.

## 0.101.0

**A face for your agent.** The new `voss-face` skill gives an agent a place beside the chat: one page per conversation that shows what it is doing and what it wants you to look at. Ask it to show its face.

- **Always fits:** it is made of small widgets, never scrolls, and changes while you look at it. A widget can fill the page for a closer look.
- **Agenda:** the steps of a longer piece of work, with what is done, what is being worked on and what comes next. Only the current phase is unfolded.
- **Diagrams:** flows, sequences, states, schemas, schedules and more. Zoom with the wheel, drag to move. A flowchart runs down instead of across where that makes it larger.
- **Other babas in it:** the face can show a player, a diff or an editor beside its own widgets.
- **It remembers:** an agent keeps what it needs for the conversation in `.local/threads/<thread>/` of the project, also across a change of model. Once you delete the thread in T3 Code, Voss removes the folder within an hour, or at its next start. An archived thread keeps it. Keep `.local/` out of Git.

**Babas without a package.** A folder in `.local/babas/<name>/` of a registered project opens at once, without a restart. It has no access to tools. Move it into a package to keep it.

**For authors of babas.**

- **New in the framework:** `Diagram` draws a description in Mermaid in the colors of Voss. It loads only for a page that shows one.
- **State of a conversation:** `voss.state(name, thread)` reads what an agent keeps. A baba asks for it in `baba.json`, with `{"dynamic":true}` for any thread or `{"thread":"<id>"}` for its own. The second kind is removed along with its thread.

**To upgrade Voss, run its update twice.** The installer you have does not know the new skill yet, so the first run leaves it out and the second adds it. Nothing else changes, and your pins and saved work stay. `babavoss` itself has no changes for your sessions.

## 0.100.0

**Voss on your other devices.** `voss tailnet on` and a restart give it one address that opens on every computer and phone of your Tailscale login, without a prompt. Voss itself has to run on Linux. Previews that run on the host open there too. Links from `voss list` then use that address.

- **Commands from another machine:** `voss --at <machine>` runs a command at the Voss of another of your machines, as in `voss --at desk --project atlas tools`. The machine that asks needs the `voss` program and Tailscale, and no Voss of its own. The words for a consequence still come first: `voss --costs --at desk …`.
- **Your other instances:** `voss list` and the settings of Home link to each Voss that answers on your other machines.
- **Add project** shows the folders in the page, so it works from another device as well. The window on the desktop is gone.
- **The port of Voss stays its own:** no preview takes it over on your devices, also when it is the usual 443 that the address leaves out.
- **Nothing stays open behind it:** when a Voss that you started by hand on Linux is killed or crashes, its address on your devices closes with it, and so do those of its previews.

**Voss has a name of its own on this computer.** It is now at `http://voss.localhost:7788`. A preview or another program at `127.0.0.1` no longer gets the cookie that opens Voss.

- **Ask for access once more:** each browser does so at the new address, because earlier permissions no longer count. Links to `http://127.0.0.1:7788` lead there by themselves.
- **Save your drafts before you update:** drafts and the list of open babas that a tab kept at the old address stay behind. Pins, recent views and saved work are kept.
- **HTTPS and your other devices** keep their addresses and permissions.
- **Keep `voss.localhost` for Voss alone.** If you open another program under this name on a different port, it can receive the cookie too. See [local address limits](https://github.com/alanremarc/babavoss/blob/v0.100.0/docs/design/installation.md#local-address).

**One sheet for the open object.** Every baba on a page layout gets this without a change. The side leads to objects, and the open one lies beside it on a raised sheet with its header, work, inspector and dock.

- **Toolbars float over what they act on:** the side, the work and the inspector each have a bar of their own, and the content scrolls under it. It is 36 px high, and 48 px on a touch screen. The arrow beside the title hides it, and each baba remembers that for each part. A search that is under way stays in sight and can be cleared there.
- **Toolbars never wrap:** in a narrow place, controls that do not fit fold behind three dots and are listed there by name. Their keys and the action search go on working.
- **Choices are found by typing:** a `Select` opens with a field over its options, and its button stays marked while it is open. On a narrow screen Home finds projects and worktrees the same way.
- **Settings read as a short inspector:** a popover of settings has titled sections, with the names in one column and the values in the other.
- **Scrolling is quieter:** content fades where there is more of it, and scrollbars show only while you scroll or point at them. A name that is cut runs through its row while the mouse rests on it, unless you asked for reduced motion.
- **Trees:** a row has one icon, which also says whether it is open. The menu of the selected row also stands behind three dots in the bar.

**For authors of babas.**

- **Put `SearchField` and `Toolbar` directly into `top`, or into a fragment there.** In a component of your own they stay in place and do not float. What the search leaves behind, such as a chip for a filter, goes first into the content.
- **New in the framework:** `onCreate` of a `Select` offers to make an option that is missing. A `Tree` takes a `FoldIcon`, two icons or one that turns, and `folderIcon` is the one for folders.

## 0.99.0

**Voss, a personal browser for views of your work.** It is a new program beside `babavoss`, with its own binary, port and data. Your sessions stay where they are and keep working.

- **A baba is a web page an agent can link to:** its URL says what you look at, such as a file and a line. The agent sends the exact link, and you go on from there by hand.
- **One place for all of them:** Home shows open work, pins and projects. The floating avatar and `Ctrl+K` / `⌘K` switch between open babas without reloading them. `Ctrl+Shift+P` searches everything the open baba can do.
- **A baba is one React file:** Voss compiles its `main.tsx` when it opens, and serves the framework: page layouts, lists, trees, forms, diffs, charts, actions. There is nothing to install or build. Your own components, CSS and npm packages fit in between. The Design system baba in the `babavoss` skill shows every part.
- **Tools for people and agents alike:** a skill declares a typed tool once. The page calls it, and the agent runs it as `voss <package> <tool> …`.
- **Consequences are said out loud:** a tool that costs money, can't be undone or reaches other people declares it. The page asks before it runs, and an agent has to say so with `voss --costs`, `--destroys` or `--reaches`.
- **Diagnostics and Promptware** come with the repository: what keeps failing across agent threads, and the instructions agents read.

**A skill that writes skills: `skill-writer`.** It is the way to make a new skill and to keep one good. The skill for working in sessions is now called `babavoss-sessions`.

- **Structured and freeform files:** `SKILL.md` is written in Salience GFM, lines with a fixed form that say what to notice, what to ignore, which habit to replace and which of two goods wins. Everything else, such as steps, tables, scripts and long prose, is freeform, and a structured line says when to open it. The form is in `skills/skill-writer/references/grammar.md`.
- **A session is one skill:** its files by when an agent reads them, the requests that should start it and those that should not, notes on what went wrong or is open, and changes to decide on. **Accept** writes a change to its file at once.
- **Checks:** a file nothing leads to, a link that leads nowhere, too much at once, a trade-off without cases. They count and point, and give no score.

**Upgrading from `0.98.0`.**

- **To get Voss:** `npx skills add alanremarc/babavoss -g --skill voss-install`, then ask your agent to install Baba Voss. It answers on `http://127.0.0.1:7788`. `babavoss update` does not install it.
- **Install both skills:** `npx skills add alanremarc/babavoss -g --skill babavoss-sessions skill-writer`. What `babavoss` said about working in sessions is now in `babavoss-sessions`, and what it said about writing programs and screens is in `skill-writer`. The name `babavoss` now belongs to the skill for making babas in Voss, so remove the copy you have before you install.
- **The session needs its program built:** the release does not carry it yet. In a checkout, `bun scripts/build-skills.ts --out ~/.babavoss/dist` builds and installs it. Without it the skill works on the files alone.

## 0.98.0

**The HUD shows where you are.** It is built around places (a repository, its worktrees, or any folder), the programs you can run there, and their sessions.

- **Strip:** one line above every screen says the place, the program, and the session. Each part is a menu to its neighbors, and the last one has every action on the session. It takes its own space, so a screen no longer has to keep room for a bar at the bottom left. It can be hidden, and then shows while you point at the top edge.
- **Home is the launcher (`Ctrl+K` / `⌘K`):** places at the side, the sessions and programs of one place beside them, and one field that searches all of it. It lies over the open session, and `Escape` or `Ctrl+K` closes it. `Enter` right away returns to the previous session, `←` `→` change the place, `Ctrl+Enter` starts another session, `Delete` closes one, `Shift+Delete` deletes it. At `/` it is all there is.
- **Avatars:** a session shows as an avatar and its title. The avatar follows from the session's id.
- **Unseen work:** a session that an agent changed while you looked elsewhere gets a dot and counts in the strip.
- **Close or delete:** `×` puts a session away with all it has. It leaves every list until you open it, or until an agent changes it. `babavoss close` now does the same. The trash deletes.
- **Delete can be undone:** a deleted session is kept for 7 days. Use Undo in the HUD, `babavoss restore <name>`, or `POST /__api/sessions/<ref>/restore`. Its name is free at once.
- **Programs of the repository first:** `GET /__api/skills` marks the skills whose folder the workdir has with `local`.

**Upgrading from `0.97.0`.**

- **The setting `showBar` is now `showStrip`:** the old key is ignored, so a hidden bar shows as a strip until you hide it again.
- **`avatar.svg` is no longer read:** a program has a name and no icon. `avatarUrl` and `GET /__api/skills/<skill>/avatar` are gone. Delete the file.
- **Screens that left room for the bar can use it.** Remove padding made for it, such as `pb-16`.

## 0.97.0

**Breaking: Baba Voss is now one static `babavoss` binary and SQLite daemon, paired with the code-free Baba Voss Skill and zero-SDK skill bundles.** Vocabulary is unified around **skill**, **program**, **screen**, **session**, and **HUD**—retiring `baba`, `voss`, `tool`, `firmware`, `folder`, and `Studio`.

**Upgrading from `0.96.0`.**

- **Replace the `baba` service and binary with `babavoss`:** If the `0.96.0` login service is running on port `7777`, remove it first (`baba service remove`), then run `curl -fsSL https://babavoss.org/install.sh | sh` and refresh the Baba Voss Skill with `npx skills add alanremarc/babavoss -g`. Future binary upgrades run in place via `babavoss update`.
- **Sessions live in SQLite (`~/.babavoss/state/babavoss.db`):** WAL mode, JSON1 state, `snapshots` (newest 10 per session), `events` audit log, repo-scoped `journals`, and `sessions_fts` full-text search replace `~/.babavoss/babas/<id>/`. Existing `0.96.0` per-folder baba files are not read.
- **Zero-SDK skill bundles in `$BABAVOSS_DIST/<skill>/` (`~/.babavoss/dist/<skill>/`, with `<skill>/dist/` fallback):** Skills no longer depend on a `babavoss` npm package or UI kit. Run `babavoss types` to emit standalone `babavoss.d.ts`, compile `program.js` (registering `window.__babavossProgram` with `schemas`, `about`, `boot`, `dump`, `view`, `text?`, `act`) plus optional `screen/index.html` (reading `window.__babavossScreen`) with any JS toolchain. `examples/canvas/` ships as a standalone reference skill.

**Sessions, protocol, HUD, and site.**

- **Multi-schema migration & JSON portability:** Programs declare supported `schemas` (such as `["canvas/1", "canvas/2"]`) and adopt or migrate saved state in `boot()`, saving a crash-safe `migration` snapshot on the first write. `babavoss export <ref>` and `babavoss import [file|-]` move sessions across machines as JSON.
- **Stateless 1..N concurrency & view parity:** One `view(route)` feeds both live browser screens over SSE and agent `text(view)` over CLI or HTTP (`--since <gen>` diffs, `babavoss wait <ref> --since <gen>`, `--gen <N>` optimistic CAS returning `409` with intervening changes, and `422` refusals listing all validation gaps).
- **Browser HUD & sandboxed screens:** Embedded HUD at `/<session>`, `/-/audit`, and `/-/settings` adds a `⌘K` / `Ctrl+K` FTS5 launcher, live dist reload, and strict opaque-origin `<iframe sandbox="allow-scripts">` isolation on every `/__screen/` response.
- **Audited host boundary & remote auth:** `window.__babavossHost` (`fs` with turn-routed `fs.watch`, `exec`, `net`) enforces declared `about.paths` and 16 MiB payload caps, scrubs sensitive call fields in `events`, and shuts off under `$BABAVOSS_UNTRUSTED=1` or non-loopback `--host` with persistent Bearer token auth.
- **New `babavoss.org` site & installer:** Minimal single-page human-facing site with copy-paste agent onboarding prompt and checksum-verified `install.sh`.

## 0.96.0

**Breaking: babavoss is one skill outside, and a voss that keeps babas inside.** A tool is a skill with firmware in it. A baba is one session with a tool, and the voss keeps it. `docs/DESIGN.md` is rewritten from that, and the code uses its words: `firmware` (was blueprint, program), `tool` (was skill, where it meant what a baba is made from), `folder` (was home).

**Every tool must be rebuilt and edited.**

- **A tool is `<skill>/SKILL.md`, `<skill>/firmware.js`, and an optional `<skill>/screen/` and `avatar.svg`.** `dist/blueprint.js`, `dist/` and `blueprint.json` are no longer read. The firmware says what it is in `about: { name, description, version?, paths?, calls?, settings?, coopCoep? }`.
- **`defineFirmware({ form, about, boot, view, text?, act, birth? })`** replaces `defineBlueprint`. `boot(found)` replaces `initial` and `load`: `found` is `null` for a new baba, otherwise `{ form, version, body }`. Return your state, or throw to refuse it. `form` names the shape of the state, such as `counter/1`.
- **Host calls are named up front** in `about.calls` as `{ call, label, kind, sensitive? }`, and made by `label`. A call that is not named still runs, without any control, and the log marks it.
- **`host.blueprint.*` is gone.** Babas share no state.
- **Time and chance come from the voss.** The clock stands still inside one `view` or `act`, and `Math.random()` follows one seed per run.
- **Names:** `$BABA_FOLDER` (was `$BABA_HOME`), `E_FIRMWARE_FAILED` (was `E_PROGRAM_FAILED`), `useToolSettings`, `ToolSettingsSheet`, `ToolSettingRow` (were `…Skill…`, and take no layer), `story({ tool, folder, found })` with `unnamedCalls`. `E_STALE` and `E_BROKEN_STATE` are gone.
- **A tool's `SKILL.md` is its promptware:** when an agent reaches for it, how to start a baba, where to get `baba`. Notes for whoever changes the firmware go in an `AGENTS.md` beside it. `skills/babavoss/references/protocol.md` has the form.

**The voss keeps the babas.**

- **A baba lives in `~/.babavoss/babas/<babaId>/`:** `state.json`, `snapshots/`, `log.jsonl`. It only points at a folder, and nothing is written there: no `.baba/`. Deleting a folder or a worktree deletes no baba.
- **Babas in a `.baba/` folder are not read any more.** Move them before you upgrade.
- **A baba runs the firmware file at its path.** The voss keeps no copy. A new build ends the run and starts the next one. If the file is gone or `boot` refuses the state, the baba waits, with its state untouched, and says why.
- **A version of firmware is named by the hash git gives the file.**
- **Snapshots replace the one reset copy.** The voss keeps the newest 10 states of a baba, taken before a reset, an undo, and the first write of another version. `baba snapshots <baba>` lists them, and `baba undo <baba> [gen]` puts one back.
- **A name is unique in the voss.** The address is `voss/name` (was `voss/home/name`), and the name alone works from any folder.
- **Settings have one layer,** the person's. `.baba/settings.json` and `.baba/settings.local.json` are no longer read.
- **The person's skill folders are `~/.agents/skills` and `~/.claude/skills`.** `~/.babavoss/skills` is no longer searched.

**For agents and scripts.**

- **`baba` alone is the start:** where you are, which babas run, which tools can start more, and how to act. `baba --help` prints the usage.
- **`baba new <tool or file>`** starts a baba (was `baba open <skill>` and `baba give <file>`). **`baba fork <baba> [gen]`** starts one from another's state. **`baba give <baba> <file>`** hands a baba another firmware file (was `--to`). **`baba open [baba]`** only shows Studio or a baba in the browser. `baba tools` replaces `baba skills`. `--id`, `--to` and `--home` are gone: use `--folder`.
- **API:** `POST /__api/babas` takes `{ tool }` or `{ file }`. `/__api/babas/<babaId>/open|fork|give`, `/__api/tools`, and `/__api/folders` replace `/__api/give`, `/__api/skills`, and `/__api/homes`. JSON says `tool` and `folder` (were `skill` and `homeDir`), and `waits` (was `updateFailed`).

**Studio is a bar and a palette.**

- **`Ctrl K` or `⌘ K` opens the palette** from anywhere, also from inside a baba's screen. It switches between running babas, starts a baba from a tool, and takes a typed path. The sheets are gone, and the bar can be hidden in the settings.
- **A baba's link is `/<name>`.** Studio's own pages start with `/-/`: `/-/audit`, `/-/settings`, `/-/tools/<tool>`.
- **A baba's menu has `Fork`.**

## 0.95.0

**Breaking: everything old is gone.** A baba is one folder with a program and its state, and only a host runs it. The voss is that host. `docs/DESIGN.md` is rewritten from that sentence, and the code now uses its words only. Nothing from before this version is read any more.

**Every skill must be rebuilt, and most need small edits.**

- **A baba made by an older build does not run.** Rebuild its skill with this version, then `baba reload <babaId>`. Its state is kept.
- **`blueprint.json` declares `paths`, not `capabilities`:** `"paths": { "read": [...], "write": [...], "watch": [...] }`. `host.exec` and `host.net` need no entry. `$WORKSPACE`, `surface.json`, and `dist/surface.js` are no longer read.
- **A screen is mounted with `mountScreen`** (was `mountBabaUi`). Its page loads only `ui.js`, and it makes no host calls: it reaches the program through `useBaba` or `window.__babaScreen` (was `__babaBridge`).
- **`registerBaba`, `getHost`, and `defineBlueprint` come from `babavoss/core`.** The four `legacy` files, `role`, `stealLease`, `isHeadless`, and `mountWhenInteractive` are gone.
- **`story()` returns `calls`** (was `syscalls`) and takes `homeDir` and `declaredPaths`.
- **Error codes:** `E_LEASE_LOST` is `E_RUNS_ELSEWHERE` (always `423`), `E_CAPABILITY_DENIED` is `E_NOT_DECLARED`, `E_RUNTIME_FAILED` is `E_PROGRAM_FAILED`.
- **The appearance event is `baba:appearance`,** and the settings page is `?__page=settings` with `window.__BABA_PAGE`.

**For agents and scripts.**

- **`baba voss start|stop|restart|status`** replaces `baba daemon …`. `ls`, `tasks`, `pack`, `--project`, and `--headless` are gone: `baba open <skill>` always wakes the baba without a screen.
- **A baba is `asleep`, `awake`, or `shown`.** `baba list` prints these words, and JSON has them in `status` (was `runtime`).
- **API:** `POST /__api/babas` starts a baba (was `/__api/open`), and `POST /__api/babas/<babaId>/close|reload` replace the old routes. The token header is `X-Baba-Token`.
- **Audit lines say `kind: "call"` with the field `call`.** Studio skips older lines.
- **Environment:** `BABAVOSS_MODE` replaces `BABAVOSS_HOST_MODE`. `BABAVOSS_HOME` and all `SURFACE_*` names are no longer read.

**A baba can explain itself to an agent.**

- **A program may tell its view in words.** Give `defineBlueprint` a `text: (view) => [{ key, text, actions? }]`: parts in reading order, each naming the actions that belong to it. `baba` prints that text in place of the facts, and a later read or an action's answer prints only the parts whose words changed. A program without `text` reads as before.
- **The text can neither promise nor hide an action.** The voss writes the line of each action a part names, leaves out one the view does not offer, and lists an offered one that no part named at the end.
- **`baba skills` says when to make a baba:** it prints each blueprint's `description` (was its kind and its paths). Write that line as "Make one to …".
- **`canvas` is the one skill with a blueprint here:** cards placed in space, groups that follow from what stands close, and links between cards. It is written as one view told twice: `blueprint.ts`, `facts.ts`, `text.ts`, `ui/`, and a `SKILL.md` only for whoever changes it. `skills/babavoss/references/authoring.md` describes the form.

**On your machine.**

- **Remove the service with the old `baba` before you upgrade:** `baba service remove`, install this version, then `baba service install`. The unit is now `babavoss.service`.
- **Saves from before 0.94.0 are no longer moved.** Start 0.94.0 once if you still have some.

**Fixed.**

- **A host call made while a view is built keeps its cause.** An agent's `send` made there was judged by the person's rule.
- **A screen's action that could not be saved says so.** It used to be acknowledged.
- **A screen cannot make host calls.** Only the program in the voss can.
- **`gen` moves only after the change is saved.** A failed save used to leave it one ahead of the file.
- **A temporary voss restarts.** `baba voss restart` and the handover to the login service usually ended it before the new one ran.
- **A batch step without a `babaId` answers `400`,** not `500`.

**Inside.**

- **The voss calls a baba's program directly.** The socket between the two is gone, and with it the frames, the connection, and the token of a VM.
- **Skills are looked for in one list of folders:** `skills/` before `.agents/skills/` before `.claude/skills/`, for blueprints and promptware alike.
- **The code is laid out by layer:** contracts, core, adapters, programs. `docs/DESIGN.md` §9 has the rule.

**The skills `explorer`, `imagine`, `review`, and `verification` are gone from this repository.** They were written before the baba model. Their last version is in the tag `v0.94.0`. `canvas` is the first one written from scratch.

## 0.94.0

**A task is now a baba: living software that you and AI share.** A baba has its own code and its own state. A skill's blueprint spawns it, it lives in a home, and the host runs it. Section 0 of `docs/DESIGN.md` explains the model in one page.

**Your work moves by itself.**

- **Babas live in their home:** each one is a folder, `<home>/.baba/babas/<babaId>/`, with its code and its state. Git ignores these folders, and you do not have to edit `.gitignore`.
- **The first start moves your saved tasks there.** The old files are kept in `~/.babavoss/state/migrated/`. A save whose folder no longer exists stays where it was.
- **A baba shares the fate of its home:** deleting a worktree deletes its babas.
- **A baba is portable:** move its folder to another home and it goes on there. Copy the folder, and the copy becomes a baba of its own with a new id, name, and avatar.
- **A baba tries new code first:** if a new build does not start or does not accept the state, the baba keeps its old code and says so. The trial runs without the screen, so it does not catch a build that only breaks its UI.
- **A state its program cannot read is never written over.** In a tab, such a baba used to start empty, and its next change replaced the saved work. It now stops and says why.

**A baba runs in the host, never in a browser tab.** A tab only shows it: it asks for the view and sends your actions.

- **Nothing moves when you open or close a tab.** The program used to move into the tab, and back when the tab closed. Now it keeps running where it is, and an action or a call that waits for your answer is not interrupted.
- **Any number of tabs show one baba,** and each can act. `Take control` is gone.
- **Leaving a home leaves its babas running.** A waiting call is no longer lost, and Studio no longer asks before you leave.
- **An unused baba falls asleep by itself:** after 15 minutes on no tab with nothing asked of it. It saves first, and wakes when you or an agent address it.
- **A program is slower in the host:** it computes four to eight times slower than in a browser. Babas in real use answer a click in 10 to 50 ms.
- **Skills need no rebuild.** A page built to load `blueprint.js` gets an empty file in its place.
- **For skill authors:** `useBaba` works as before. Its `role` is always `"leader"` and `stealLease` does nothing; both are deprecated. A screen cannot read `window.__baba` any more: read and act through `useBaba`.
- **Breaking, for code that calls `connectBaba` itself:** it takes only `url`, and its result has no `role`, `host`, `onRoleChange`, or `stealLease`. `createFollowerBridge` and `POST /__api/suspend` are gone. In lists and the audit log, `browser` now means "a tab shows it", and the reasons `promote_browser` and `tab_steal` no longer occur.

**Studio is one HUD now.** It shows four things: the voss (this computer), a home, a skill, and a baba. Each looks the same wherever it shows, a click on it always does the same thing, and a right click or its dots open its menu.

- **At rest it is three marks** at the bottom left, over the baba you work in. A click on the voss or the home opens its sheet, and a click outside or `Escape` closes it.
- **The voss's sheet** lists every home with the babas running in it. One click on a pill opens that baba, from any home. It replaces the home picker and `Exit`.
- **The home's sheet** lists its babas under `Running` and `Asleep`, and the skills that start a new one. It replaces the home page and the baba bar.
- **A baba shows as its pill and what it is about.** Its name is no longer in the lists: it is in its menu, and in the hint of its pill.
- **A menu holds everything else:** who the thing is, its address, and all that can be done to it. For a baba: `Rename`, `New avatar`, `Restart`, `Reset`, `Put to sleep`, `Delete`, and more. For a home: `Audit`, `Settings`, `Copy path`, `Remove`. `Delete` and `Remove` ask once more.
- **A git worktree wears a badge** in a colour of its branch, so two worktrees of one repository are told apart.
- **A waiting call shows in every tab,** whichever home its baba lives in. Its pill opens the baba that asks.
- **The audit of every home** is in the voss's menu, no longer in the audit of your user folder.
- **`Cmd/Ctrl+K`** opens and closes the home's sheet.

**A baba has an address.** `voss/home/name`, such as `rocinante/cl/foru`, names a baba from the outside in.

- **Agents can use it in place of the `babaId`:** `baba cl/foru /`, or `baba foru /` from inside the home. `baba list` shows the address of every baba, and a baba's menu lists the three forms, each copied with a click.
- **A git worktree is written `repository@branch`:** `cl@feat-hud/foru`. The slash of a branch becomes a hyphen.
- **Two babas of one home with the same name** go by their `babaId` in the last part.
- **Another voss in front is refused.** A voss does not reach another yet.
- **Breaking, for code that calls the API:** `GET /__api/calls` always answers with every waiting call. Its `?home=` filter and the `elsewhere` count are gone.

**A skill can keep state for the whole project.** Blueprint state is one file per skill, `<home>/.baba/blueprints/<skill>.json`, tracked by git and shared by all babas of that skill in the home.

- **For skill authors:** `host.blueprint.read()`, `write()`, and `watch()`, without a declaration. A write from an old version fails with `E_STALE`. A file with a merge conflict fails with `E_BROKEN_STATE` and is never written over. `story()` takes a `mockBlueprintState()`.
- **`imagine` uses it:** tracked boards are blueprint state, and local boards stay in their baba. Run its `import_boards` action once to bring in `canvases/*.canvas.json` and `.local/canvases/*.canvas.json`. It never changes or deletes those files. `sync_boards` and `save_board` are gone.

**New names. The old ones on the left still work,** except where it says so.

| Before | Now |
| --- | --- |
| `baba tasks` | `baba list` |
| `--project <dir>` | `--home <dir>` |
| `--home <dir>` for the data folder | `--data <dir>`. **Breaking:** `--home` now means the folder a baba lives in |
| `BABAVOSS_HOME`, `SURFACE_HOME` | `BABAVOSS_DATA` |
| `SURFACE_PORT` | `BABAVOSS_PORT` |
| `surface.json`, `surface.ts`, `dist/surface.js` | `blueprint.json`, `blueprint.ts`, `dist/blueprint.js` |
| `$WORKSPACE` in a manifest | `$BABA_HOME` |
| `window.__surface`, `window.__SURFACE_*` | `window.__baba`, `window.__BABA_*` |
| `handles` in a view | `actions` |
| `defineSurface`, `registerSurface`, `connectSurface`, `useSurface`, `getTaskId` | `defineBlueprint`, `registerBaba`, `connectBaba`, `useBaba`, `getBabaId` |
| `/__api/tasks`, `/__api/projects` | `/__api/babas`, `/__api/homes`. **Breaking:** the old routes are gone |

- **Skills need no change:** built bundles keep running, and sources keep compiling. The SDK marks every old name as deprecated.

**Every baba has a name and a face.** It is born with both, and it keeps them for life unless you change them.

- **One pill, two halves:** the left image is the blueprint's, the right one is the baba's own. The name stands beside it, and then what the baba is about now.
- **Your babas get theirs at the first start.** A name you gave one stays.
- **Change them:** `Rename` and `New avatar` in the baba's menu, or `baba rename` and `baba avatar <babaId> [file.svg]`.
- **For skill authors, both optional:** put a square `avatar.svg` beside `blueprint.json`, and give `defineBlueprint` a `birth({ seed, taken })` that answers with a `name`, an `avatar`, or both. `drawsFrom` and `squareSvg` in `babavoss/core` help. Without them the host decides.

**One undo for a reset replaces snapshots.** Breaking: `baba snapshot`, `baba snapshots`, `baba restore`, their API routes, and the snapshot types of the SDK are gone. A baba still saves itself on every change.

- **Undo a reset:** `baba undo <babaId>`, or `Undo reset` in the baba's menu, brings back what the last reset cleared. Work done since the reset is kept, and another undo returns to it.
- **A reset never loses work silently:** if the cleared state cannot be kept, the reset stops and says why.
- **Deleting a baba deletes all of it,** including what a reset kept. Snapshots used to stay on disk. Existing ones under `~/.babavoss/state/tasks/snapshots/` are no longer read and can be deleted.

**An open baba that answers `/` with another route shows its work again.** An `imagine` tab with an open board said "No spatial boards yet" and asked for its own view thousands of times a second. The answer to a view request now goes only to the page that asked. Skill bundles need no rebuild.

## 0.93.1

**Restarting Studio no longer stops what your tasks started.** A dev server or any other process a task launched in the background belonged to the auto-start service and was killed with it. Now only Studio itself stops.

- **Upgrading:** run `baba service install` once with the new version. It rewrites the service and restarts Studio, and on Linux processes started earlier survive that restart too.

## 0.93.0

**Pages are now tasks, one browser tab hosts one workspace, and host calls are labelled and controlled instead of permitted.** Breaking, in four places to check before upgrading:

- **Saved work starts fresh:** the home folder is now `~/.babavoss` (`BABAVOSS_HOME`), and nothing is copied from `~/.surface`. The old folder stays on disk, untouched.
- **Page is task everywhere:** `baba pages` is `baba tasks`, `/pages/<id>` is `/<workspace>/tasks/<taskId>`, `/__api/pages` is `/__api/tasks`, and the SDK's `getPageId` is `getTaskId`. Skill bundles built against the older SDK keep running.
- **Typed manifests:** `CapabilityDeclarations` no longer has `host.exec` and `host.net`. Remove both, or the type check fails.
- **Permissions are gone:** see host calls below.

**A skill can have several tasks open at once.**

- **Explicit tasks:** `baba open <skill> --id <taskId>` opens as many as you need, each with its own state and snapshots. Agents address a task by its `taskId`, and a bare skill name answers with the list of its tasks.
- **Skill settings:** a skill can register its own Settings panel, stored under `skills.<name>` in the layered settings files.

**Tasks without a tab no longer run out of memory.** They kept a copy of every message, and were stopped with "disconnected" after enough traffic.

**Host calls are labelled, measured, and held on request, and the permission system is gone.** Breaking: `baba permit` and `baba revoke`, the Permissions screen and its API, `guardrails` modes, and SHA-256-pinned grants are removed. Existing `permissions*.json` files and `guardrails` settings are ignored and left on disk. Skill bundles built against the older SDK keep running unchanged.

- **Labels:** every `host.*` call accepts `label`, `kind` (`read` | `change` | `send` | `run`), and `sensitive`. A call without them still works and is recorded as unlabelled. The bundled skills label theirs.
- **Audit events:** a host call records its outcome (`ok`, `failed`, `declined`, `off`), duration, result size, exit code or HTTP status, a readable target with credentials redacted, and the action that caused it. An unknown cause is recorded as `system`. Older events still read.
- **Controls:** `Automatic`, `Ask me`, or `Off` per kind or label, with a separate value for calls an agent caused, stored as `calls` in the 3-layer settings and edited in Audit. By default only an agent's `send` asks.
- **Held calls:** Studio shows a waiting call over every view with `Approve` and `Decline`. The agent gets `202 Waiting` (exit code `4`), and its next `baba` command reports how the act ended. A task sees `E_DECLINED` or `E_OFF`. Closing the task or restarting the daemon drops the call.
- **Task pages connect only to their own origin:** `connect-src` now blocks direct outside connections from page code, so use `host.net`. This can break a page that fetched from another host.
- **SDK:** `hostRefusal(err)` tells a refused call from a failed one. `story()` no longer takes `grantedCapabilities`, `guardrails`, or `bundleSha256`, and its recorded host calls carry `allowed` instead of `decision`.

**Agents can leave notes about what misled them.**

- **Any skill:** `baba <skill> journal "<text>"` records a note for the skill's author, also for a skill without a surface or an open task.
- **One journal per project:** entries live in `~/.babavoss/state/journals/`, shared by every worktree of a repository. They outlive the worktree and never appear in `git status`.
- **Traceable:** each entry records its checkout and the agent session that wrote it (`claude:`, `codex:`, or `t3:`).

**One browser tab hosts one workspace.**

- **Pick a workspace first:** `/` lists the workspaces, with git worktrees under their repository. The first path segment is always the workspace name: `/<workspace>/tasks/<taskId>`. Older links without it open the picker.
- **Only this workspace:** the task bar, events, and waiting calls of a tab belong to its workspace. A dot on the workspace's tab tells you a call waits in another one.
- **Switching keeps your work:** `Exit` in the top bar saves the live tasks, unloads them, and returns to the picker. They reopen when you come back.
- **One panel to open or add:** the field on `/` searches your workspaces and the projects on this computer that are not added yet. A typed path like `~/Work/` browses folders. `Enter` opens or adds, `Tab` looks inside a folder, `Esc` goes back. This replaces the separate add wizard.
- **Home is the skills list:** a row opens the skill's Promptware, play continues its latest task, and unfolding a row lists its tasks.
- **Floating task bar:** a pill at the bottom left shows the workspace's and the current task's avatar, and unfolds to every open task on hover, focus, or touch. Tasks fill the whole window. A click selects, and a right click opens the menu of a task or of the workspace.
- **Task avatars:** circles in half-steps of one hue, mirrored around the centre, always the same for the same task.
- **Audit at a glance:** a widget on home shows the clean rate and recent trouble, and opens the full Audit page.
- **One top bar:** breadcrumbs, `Settings`, and `Exit`. Settings open in a modal over the page you are on. `Cmd/Ctrl+K` goes home and back to the last task.

**Removed: what is not about tasks.** Breaking for anyone who relied on it.

- **Lightpanda:** headless tasks always run in the embedded QuickJS.
- **`host.exec` and `host.net` declarations:** both work without one. Older `surface.json` files still load, and their lists are ignored. File paths are still checked. A malformed command or URL now fails with `E_INVALID_REQUEST`.
- **Workspace icons and colours:** workspaces show their initials. Saved icon settings are ignored.

## 0.92.0

**Single static Go host binary, sandboxed browser-VM skill pages, deterministic singleton pages with snapshots, audit-first capabilities, and the Instrument visual system.** Breaking: a single static Go binary (`baba`, `CGO_ENABLED=0`) replaces the TypeScript/Bun daemon and per-skill servers; skills live under `skills/<name>/` (`surface.json` + `surface.ts` + optional `ui/` + split `dist/surface.js` / `dist/ui.js`); each `(workspace, skill)` pair maps to one deterministic singleton `pageId` (`--id` is removed in favor of bare skill addressing and snapshots); capabilities default to audit-first (`guardrails: "audit"`) with opt-in `exec_net` and `strict` SHA-256-pinned guardrails.

- **Single static Go host & browser-VM isolation:** Host daemon on `127.0.0.1:7777` with embedded Baba Studio SPA (`//go:embed`), `*.localhost:7777` cross-origin isolation per page, two-phase boot (embedded pure-Go QuickJS-NG via `wazero` or optional Lightpanda CDP for headless Phase 1; browser-only Phase 2 UI), single-leader lease handoff with seamless headless→browser promotion, conventional `fsnotify` live reload (`dump → reload → load`), and automatic Studio recovery on daemon restart (`bootId`). Prebuilt `baba-{linux,darwin}-{amd64,arm64}` static binaries and `checksums.txt` are attached to this GitHub Release.
- **Singleton pages, auto-checkpoints & snapshots:** Deterministic `pageId = <skill>-<sha256(projectDir)[:8]>` lets humans and agents converge on the same live surface using bare skill addressing (`baba review /`, `baba review act ... --gen N`). Every non-quiet `gen++` writes through to `~/.surface/saves/<pageId>.save.json`; manual and deduped auto snapshots live under `~/.surface/snapshots/<pageId>/` (`baba snapshot`, `snapshots`, `restore`, `reset`), and `reset`/`restore` auto-snapshot first and advance `gen` strictly monotonically so stale callers always receive `409 Conflict`.
- **Audit-first capabilities & 3-layer config inheritance:** All `host.*` syscalls enforce manifest scopes and symlink containment and log to `audit/<pageId>.jsonl`. Guardrails default to `audit` (with local `revoked: true` tombstones still enforced), while `exec_net` and `strict` opt into SHA-256-pinned human grants. Sparse 3-layer config merges **User** (`~/.surface/`) → **Workspace** (`.baba/*.json`, git-tracked) → **Local** (`.baba/*.local.json`, git-ignored) with inline provenance, shadowing indicators, and per-layer reset in Settings.
- **Rail-first Baba Studio & zero-blink hydration:** 44px Activity Bar (Workspace Home icon and reorderable UI skill icons with gliding hover Sneak Peek plus right-click `Promptware` / `Snapshots` / `Reset` menu), persistent top header (Workspace/Worktree switcher dropdown, slice breadcrumbs, fixed `Skills` / `Audit` / `Settings` icons), Daemon status and OS user-service controls inside Settings, and SSR theme + bootstrap hydration eliminating refresh flash.
- **Instrument visual system (`babavoss/ui`):** APCA-W3 contrast-verified OKLCH tokens, 9 curated themes plus dynamic 2D hue/tint/vivid picker, achromatic `bg-stage`, `PropertyRow`, `ScrubInput`, `Segmented`, `ScaleStepper`, and `WorkspaceIconPicker`.
- **Bundled skills rebuilt (`babavoss`, `explorer`, `imagine`, `review`, `verification`):** Rebuilt on the browser-VM page contract with split `dist/` bundles, read-first minimal Instrument UIs obeying spatial invariance and gesture-only writes, and black-box `story()` specs.

## 0.91.0

**A skill evolves on what its judges record, and authoring a skill goes top down, through one gate.** Breaking: the microscope's views drop `contrast` and `density` from a framing's `metrics`, and `contrast`, `salienceShare`, `salienceLines` and `mechanicsLines` from a skill's `budget`; four of the root skill's references are renamed.

- **The microscope counts a skill and no longer scores it:** `contrast` and `density` are gone from a framing's `metrics`, and `contrast`, `salienceShare`, `salienceLines` and `mechanicsLines` from a skill's `budget`, in the views and on the page. What is counted stays: a framing's primitives, `Attend` and `Mute` cues, the lines its window loads and whether its aperture is overloaded, a skill's lines always loaded and gated, and the nine diagnostics. How well a skill reads is its judges' to say.
- **Authoring a skill goes top down, through one gate:** the root skill's four authoring references were peers, each entered by the file about to be edited. They are now levels behind one reference, `references/work.md`: the work a skill is for (whose moment, what the person and the agent each do, a baba or not), then the baba's shape, view and page, then the promptware's lines, cut last against a model that has read the views. A change enters at the highest level it moves and goes down from there, and each level's `Boundary` says what it takes as given and when to climb. Whether a skill has a baba is decided once, at the top. **Renamed:** `authoring.md` is `promptware.md`, `author.md` is `shape.md`, `baba.md` is `view.md`, `ui.md` is `page.md`; `SKILL.md` gates to `work.md` alone. A project's rules that name the old files name the new ones.
- **A skill evolves on recorded winces:** the root skill teaches a round in two roles. `references/evolving.md` is whoever runs it: log a wince from work at the moment of a correction, convene judges once the task is settled, each a subagent reading one loading of the promptware through one framing, one judge to each way promptware fails (`loader`, `cold-model`, `habit`, `literal-reader`, `losing-side`), then integrate the round in one pass under the budget the microscope shows: winces of one cause merge into one primitive, an overloaded framing gives up a line or splits into a gated reference, and each wince names the primitive that now holds it. `references/judging.md` is a judge: it names the form its answer takes and that form's parts, never the line. A wince takes `judge=`, the name of the framing that recorded it, and `kind=`, the form it lands as (`cut`, `mute`, `leap`, `taste`, `scope`, `gate`); both are shown on the page. A project that wants a skill evolved during work says so in its `AGENTS.md`.
- **Salience GFM has a written grammar:** `references/promptware.md` holds a skeleton, a line per primitive with its limit and the diagnostic that catches its misuse, and the microscope's `how` points to it.
- **The microscope reads a gate from one reference to another:** a gate line inside `references/` that links a sibling by its bare name (`[page.md](page.md)`) is a gate, as one in `SKILL.md` is. The reference it names shows that line as its `when`, whichever of the two files sorts first. Until now only `SKILL.md` could gate, so a reference loaded from another reference showed no trigger.
- **Explorer's skill took its first round:** five judges read `SKILL.md` and `references/change.md`, and one pass of integration answered 23 of their 27 winces in five more lines. It now says which questions are not worth an exploration, that `hold` vouches only for kept places, to `reopen` a past question whose pieces moved, to keep an answer and not leave it in chat, and it offers `reach path=` before any edit others may rely on, not only while reading a change. Its taste axis stands as it was.

## 0.90.2

**The microscope sets home skills apart, and a session's name is the name of its page.** Breaking: `baba` prints no `agent:` line, and `babavoss/core` no longer exports `agentNameOf`.

- **A session's name goes with its page:** `baba open` no longer prints `agent: <Name>`, which read as the agent's own name; the name is the session's, what its browser tab is called, and is now said beside the address, by every `baba open`: `page: http://127.0.0.1:8680/  Katla Frostveil, a new address`. `/` no longer carries `agent:`, and the page's head says `babavoss:name`. The footer and tab title show the name the session took, never the first one it was offered where another session had that one.

- **Skills from home stand apart at `/skills`:** since 0.90.1 the microscope reads the person's home skill folders, so every skill installed there (an OS's or a tool's own) was listed among the project's. They now sit in a group of their own, **From home**, folded below the project's skills; each skill's view says `home`.

## 0.90.1

**Small fixes after 0.90.0: discovery only reads, a linked skill starts, Explorer opens odd names, the microscope reads every skill folder, and a settings file edited by hand is the baba's change.** Breaking: `babavoss/core` no longer exports settings names no baba imports.

- **Discovery only reads:** finding the skills with babas no longer writes into the installed package; the root skill's baba is linked to the package's SDK as it starts.
- **A skill linked into a project starts:** a skill symlinked into `.agents/skills` (to a checkout, say) no longer fails with "bun install failed".
- **Dev mode runs the code on disk:** a runtime that starts while its code is being written restarts on the new code instead of running the old.
- **Explorer opens a file whose name holds an escape as itself:** `pct%20x/100%.ts` opens, from the tree, a tab, a piece's link or where the agent pointed, not `pct x/100%.ts`.
- **The microscope at `/skills` reads every skill folder:** the project's and home's `.agents/skills` and `.claude/skills`, so Edit Mode's Promptware finds a baba's skill wherever the baba was found. A skill whose folder is gone leaves the list, its winces kept on a draft. Its layout prefs move from `salience.*` to `skills.*`, a kept value carried over once.
- **A settings file edited by hand is the baba's change:** the agent is told `changed by the baba:`, not `changed by another agent:`; and a hand edit landing just after the baba's own write is no longer missed.
- **Edit Mode checks a linked skill's types:** a skill symlinked into a project from a checkout outside it no longer fails Types with `Cannot find module`.
- **Edit Mode says tests where it means tests:** the idle line reads "Run tests to inspect", a failed run "Could not run tests or checks"; Checks is the baba's health.
- **Breaking:** `babavoss/core` no longer exports `isChoice`, `isMode`, `PREFERENCE_NAMES`, `Appearance`, `Choice`, `Preference`, `Preferences` or `PresetId`; no skill's baba imported them. `PresetId` is still exported from `babavoss/ui`. `VERSION` is exported as before.

## 0.90.0

**A front door on port 8677 that lists every session and gives each its own address for life, unique session names, the person can wake a sleeping session, and four work skills: `explorer`, `imagine`, `review` and `verification`.** A surface is now called a baba. The host keeps no members: how many agents work and how they are scheduled is the harness's. Breaking: a skill's `surface/` folder is now `baba/`; a session's page moves from its runtime's port, which changed at each wake, to `http://127.0.0.1:<session-port>/`, a port the session keeps for its life; the `canvas` and `files` skills are now `imagine` and `explorer`; the bundled skill is `baba`.

### A surface is now a baba

- **One word for the thing a skill gives the agent and the person:** What was called a surface is a baba, everywhere a person or an agent meets it: what `baba` prints, `--help`, the page, the scaffold, the docs. The host is the `baba` command and the session's processes; the shell is what the person sees around a baba's page. Breaking: a skill's `surface/` folder is now `baba/`, and discovery looks only for `baba/`; the scaffold writes `baba/src/baba.ts`. The SDK's names follow: `baba()`, `Baba`, `AnyBaba`, `serveBaba`, `ServedBaba`, `BabaHandshake` and `BABA_ACTOR` in `babavoss/core`; `mountBaba` and `useTab().baba` in `babavoss/ui`. The shell's `open` at `/` takes `name=` (`baba / open name=explorer`); `baba open NAME` is unchanged. What a project keeps is at `~/.baba/projects/<hash>/babas/`, new in this release, and built pages are at `~/.baba/cache/baba-ui/`, built again on their own where they were at `surface-ui/`. A sleeping session wakes whole: what it keeps, its headers, `/_s/` and the handshake are as they were, and a baba pinned to an older SDK still runs.
- **Upgrading:** In each skill, rename the folder: `mv .agents/skills/NAME/surface .agents/skills/NAME/baba` (and the same under `~/.agents/skills/`); a skill installed with `baba add` can instead be added again. When its pin is raised to this release, rename the names it uses, from inside its `baba/`: `mv src/surface.ts src/baba.ts && grep -rlE "[Ss]urface|SURFACE" src spec ui | xargs perl -pi -e 's/\b(serve|mount)Surface\b/$1Baba/g; s/\b(Any|Served)?Surface(Handshake)?\b/$1Baba$2/g; s/SURFACE_ACTOR/BABA_ACTOR/g; s/\bsurface(?=[(<])/baba/g; s/surface\.ts/baba.ts/g; s/\{ surface([,} ])/{ baba$1/g'`, then `bun test`.

### Front door & session addresses

- **Front door:** One resident process per machine, on loopback only. It lists every session at `http://127.0.0.1:8677/` (`"port"` in `~/.baba/settings.json` or `BABAVOSS_PORT` sets another), and a path under `/_front/` is its own. It holds no baba state, and `baba` never goes through it.
- **A port per session:** The front door gives each session a port of its own (drawn at random from 8678 to 32767, so the next one cannot be guessed), kept for the session's life and never given to another, and holds it awake or asleep: `baba` prints `page: http://127.0.0.1:<session-port>/`. Each session is an origin of its own, so one session's page can neither call nor frame another's, and a sixth open tab no longer starves the others' connections. A session's port is answered only at `127.0.0.1`: a tab opened at `localhost:<port>` is sent there. Ports given are kept in `~/.baba/ports/`. Where another process holds a session's port, the session is given a new one and `baba` says so. A home other than `~/.baba` (a trial's) takes the ports the system gives, never one of that range.
- **A page reloads only into the front door:** A page that lost its session, or whose stream tells it to load again, reloads only into an address that proves it is the front door's, with a key of that page alone; otherwise it says its address is held by another program, and after a while offers **Find it**, the session's old address, which leads to where it is now. baba registers no service worker, so at every port it holds the front door refuses a worker's script, and that answer carries `Clear-Site-Data: "cache", "storage"`. Neither clears all that a process could leave in the browser by holding a session's port while the front door was down.
- **Old addresses still open:** `127.0.0.1:8677/<session-name>/…` is sent on to the session's own port, and a page left open there loads itself again at the new address.
- **Session names are unique:** A session keeps its two-word Northern name (`agent: <Name>`), what the person and other agents call it by (`jorunn-icebound`); the tab's title says it. Two sessions that would share a name get the next free one; names are kept in `~/.baba/names/`.
- **The person wakes a session:** Opening a sleeping session's address wakes it (weakly, 5 min, then for as long as the tab is connected). An open tab of a sleeping session shows a **Wake** button and never wakes it by itself.
- **Sessions at the front door:** The front door's `/` is a searchable list of every session (project, awake or asleep, last active); a session's page has no menu of the others.
- **An agent reaches a baba by its address:** `baba http://127.0.0.1:<port>/NAME/… [ACTION name=value]` reads and acts from any directory or worktree, with no session id and nothing of the home: the address is the session's `page:` and the path `at:` shows. It is answered as the session's own agent is, `gen` and `--gen` included, with its actions named by the address; it keeps no cursor, and the session's own agent is told what it changed as `changed by another agent:`. An address wakes a sleeping session. `wait`, `restart`, `sleep` and `-e` programs stay the session's own agent's. A request counts as a program's only when it carries neither `Origin` nor `Sec-Fetch-Site`, which every browser sets, so a page still cannot read or act as an agent. An address is this machine's (`127.0.0.1`, `localhost`): `baba` sends a call nowhere else.
- **A baba is told `person` or `agent`, and no more.** Breaking: the actor was `agent:<session-id>`. A baba that wants to know which agent asks for it as an argument; `story()`'s agent is `agent` too.
- **`--session` refuses a session's name:** Given a name where an id is meant, it says the id and starts nothing; it used to start a second session under that name.

### Skills

- **The root skill is `babavoss`, and its baba is the shell:** One skill teaches operating shared babas, writing a skill's promptware in Salience GFM, and building a baba, each behind one gated reference so an agent loads only the one its task needs; every other skill's baba opens inside its baba, the shell. The shell's own places are `/skills` (the microscope) and `/settings`, read and acted on at those paths by the person and the agent alike (`baba /skills/review`, `baba /settings set mode=dark`); `baba /` names them. They are no tab: nobody opens or closes them, and they stay up when every tab is closed. The host always serves them from its own package, so they are never older than the host. The SDK catalogs its references once carried are JSDoc on the package's entries (`core/index.ts`, `ui/index.tsx`, `ui/kit/index.ts`). `baba skill` installs the `babavoss` skill's text, and removes the copies it installed under its former names, `baba` and `tribe`, where they are its own. Breaking: `babavoss`, `skills`, `settings`, `baba` and `tribe` are names no baba can take.
- **A microscope over a skill's promptware, at `/skills`:** The shell reads each skill's `SKILL.md` and `references/*.md` at five magnifications, one grain each: workspace, skill, framing, primitive, source (`baba /skills`, `baba /skills/NAME`). Salience GFM is situational `## ` moments holding Attend, Mute, leap and taste lines. Each framing is scored on the window that is loaded with it, and the microscope warns on an overloaded aperture (over 10 primitives or 5 Attend) and on a heading that only repeats operator names.
- **`explorer` replaces `files`, and remembers:** The project's tree, read four ways: what is there, what changed (a change's map, reach and commits, then one file's diff), what was learned, and what is planned. An exploration is a question with a trace the baba writes, the pieces the agent keeps (`keep path= lines= why=`) and an answer. Each kept piece says by itself, from the tree, whether it `holds`, `moved`, `changed` or is `gone`. A stroke is a change planned at the altitude of directories, and says which of its paths the change already touches. The journal and the strokes outlive the session. Reading and searching file contents stay with the agent's own tools. Breaking: `baba add files` and `/files` are gone; add `explorer`.
- **Two browser tabs on one baba never pull each other:** A page writes only from the person's own input: one that loads, idles or hears a change calls nothing, and what a browser tab shows, its route, is its own. In `explorer`, the file a tab shows is its own, and so are its tree's open folders, its filter and its dotfiles, kept in the browser tab's session; a file reached by its address shows as that tab's own until the person opens it. A page follows the agent alone: `/` says `pointed`, where the agent last pointed the person's pages (a file opened, a directory unfolded, a name searched), and how many times it has. The tree is read a directory at a time (`/~dir/PATH`, with dotfiles `/~all/PATH`) and names at `/~find/QUERY`. Breaking: a tab's `active`, `/~tree`, and the `fold` and `hidden` actions are gone; `search` is the agent's. A map from another base is read when the person asks, not when its page loads.
- **`imagine` replaces `canvas`: boards, picked at its root:** `/imagine` lists every board, `canvases/**.canvas.json` (the project's, shared) and `.local/canvases/**.canvas.json` (a worktree's drafts), each with its file, its widgets and the boards it links to and is linked from; the person opens one or makes a new draft there. Boards nest by reference, as before: a widget's link opens another board, and the crumbs lead back to the picker. Each board is one file, in the same format as before, and a board in a subfolder opens too. Breaking: `baba add canvas` and `/canvas/boards/…` are gone; add `imagine` and read `/imagine/boards/…`. A board's links to `/canvas/…` still resolve.
- **`review`, a score nobody writes:** A change is read through several perspectives (`security`, `cleanliness`, `testing` and `lean` stand in every review; others can be given), each by its own reviewer, who is handed that perspective's page (`/review/N/perspectives/NAME`) and records findings straight onto the baba. `find`, `close` and `sign` take `perspective=` as who is speaking; the baba keeps the word as given and checks no caller. A perspective scores `100 − Σ` over its findings not yet closed (blocker 40, should 10, note 2), and has no score until its reviewer signs the tree it read. A `blocker` or `should` is refused without `breaks`, the input or contract that fails. The builder's `fixed` and `disputed` move no score; only the finding's own reviewer closes it. The review scores its lowest perspective, and reads incomplete while any is unsigned or the tree has moved since.
- **`verification`, use cases walked live:** A case is a Markdown file of numbered steps, each with what to expect, in `verification/` (shared) or `.local/verification/` (a worktree's own). A run walks cases on one tree and records each step as pass, fail or skip with what was seen; a result with no note, or a note that is only a verdict (`ok`), is refused, and a step recorded again keeps what it replaced. A run reads stale once the tree has moved.
- **A route's last segment may capture the rest of a path:** `*name` takes all that is left, one segment or more, slashes kept (`/open/*path`), in a baba's routes (`babavoss/core`) and in `matchRoute` (`babavoss/ui`).
- **A baba is handed a directory for what outlives a session:** `BABAVOSS_PROJECT_STATE_DIR`, at `~/.baba/projects/<hash>/babas/<name>/`, shared by the project's worktrees. A baba writes its own files there; the repository stays clean.
- **Edit Mode shows a baba's promptware:** The preview toolbar leads with **UI | Promptware**. Promptware shows what the baba's agent reads, its skill's `SKILL.md` and `references/*.md`, as the microscope's own page for that skill (`/skills/NAME`): its framings and gates, zoomed by route to a framing, a primitive and its source. The shell draws none of it; it frames the root's page, at a route of its own, so zooming there leaves `/skills` where it was. The baba's page stays mounted under it, so turning back to UI loses nothing. The preview wears the accent while Edit Mode is on.
- **Edit Mode's panel: Overview is the baba, Screen is what is open now:** Overview holds the baba whatever route is shown: its routes (the open one marked), the actions it declares, its **Checks**, four lines of its health (its page builds, its types check against babavoss's entries, it imports only those entries, its skill's promptware has no warning), each with its time and, where it fails, the first error at file:line, and its **Tests**, its `story()` specs. Screen holds the shown page: its layout X-Ray, with the X-Ray, the picker and reload moved there from the toolbar, its inspectors, the handles offered at that route and its facts. The Checks tab is gone. `/_/checks/NAME` answers `{ tests, health }`.
- **The rail stands on its side:** The top tab strip is now a vertical rail on the side the person sets: first the logo's eyes, which lead to the shell's own places, `/skills` and `/settings`, and cannot be dragged; then every baba as an icon, open or not, titled on hover, stepped through with the up and down arrows. The logo button, the sessions menu and the Settings modal are gone.
- **`baba restart` and `baba follow` name the session they answer for:** The last line reads `baba: session ivar-flintlock, instance 684dc0cc answers at http://127.0.0.1:8680/`, so a restart run in another session's settings (a trial's home, another conversation) is seen at once.
- **`Header.Segments` keeps a text label on one line:** A label with a space (`Open 2`) no longer wraps inside its segment.

### `baba service`

- **`baba service`:** Installs the front door as a user service (a systemd user unit on Linux, a launchd agent on macOS) so the address answers from login on. `baba service remove` takes it out. The launchd agent is written to the same contract as the systemd unit but has not been run on macOS yet.
- **Without it:** The first `baba` command starts the front door, and it stays up for the rest of the login session.
- **Updates:** A `baba` command newer than the running front door asks it to leave; the service manager, or the command itself, starts the new one.

### Runtime & SDK

- **The page follows the view.** A baba's view is its one source: a page reads only views and can call only a handle the view offers at that path, and the agent reads the view whole, so what the page leaves undrawn is the agent's.
- **`agentOnly` on an action:** A handle so marked is offered to the agent, and `baba` lists it as `(agent only)`; the view a page receives does not carry it, and a call as the person is refused as not offered. It says the page has no control for it by intent; it is a courtesy between two faces of one state, not a fence. `verification` (`run`, `step`, `account`), `review` (`find`, `close`, `sign`), `explorer`'s exploring and the microscope's `upsert` are marked so.
- **`useHandle(name)` in `babavoss/ui`, a headless control:** It gives the handle the view offers (its description, fixed args, inputs, `pending`, the last refusal and `call`), or nothing while the view does not offer it, so a page draws its own control and never decides again what the view decided.
- **A page's types come from its view:** `Pages<typeof routes>` and `Facts<V>` in `babavoss/core` type each route's view as its page reads it (`useLive<Views["/runs/:n"]>`); `baba new` scaffolds it so. `detail()` keeps its value's type.
- **The person's settings in `babavoss/core`:** `readSettings`, `writeSettings` (whole, keeping what the file holds that the settings do not know), `watchSettings` and `settingsFile`, with the settings' shape (`Settings`, `settingsOf`, `PREFERENCES`, `MODES`, `PRESETS`). The host and the `baba` baba use the one store. `babavoss/ui` exports `paintTheme` and `PRESETS`.
- **Three parts, two SDK entries.** Breaking: `babavoss/kit` is gone, and `babavoss/ui` exports everything it did, layouts, primitives, `usePref` and `useInspector` included; `babavoss/styles.css` is as before. The package's tree reads as its parts: `core/` (`babavoss/core`), `ui/` with the kit in `ui/kit/` (`babavoss/ui`), and `host/` (the `baba` command, the session's runtime and the shell). A board's custom view in `imagine` imports `babavoss/ui` as well. Built pages are built once more, since what stamps them changed.
- **A `baba` call answers in about half the time:** With 8 tabs open, a read of `/` or a tab now takes 12 to 15 ms where it took about 25, a call 14 to 17 ms where it took 36 to 45, a batch of ten calls in `-e` about 100 ms where it took 400, and a wake with no tabs about 65 ms where it took 95. What every answer says is unchanged. The call's baba view is answered at once and the session's other views are brought up to date behind it, so a baba's own change event no longer has every view fetched twice; `/` and each tab's view are made again only when what they show changed; and the CLI loads no more than the command needs, and asks the session's known endpoint first, probing it beside a read and ahead of a call.
- **A baba's built page is kept for every session:** It is kept in `~/.baba/cache/baba-ui/`, beside the shell's, where it was kept in each session's state, and was built again by each session and, on a home on another file system than `/tmp`, by each start. A baba starts building its page a moment after it starts, so the first questions the shell asks it come first.
- **What an agent was last shown is written without waiting on the disk:** Each agent's record of the views it was shown is still written whole and renamed into place, so a crash leaves the last record or the one before; a power cut can now take back its latest writes, and the agent is then shown the whole of a view, or a diff from an older one, at its next read. A baba's model, generations and the shell's state are written as before.
- **`BABAVOSS_PORT`:** A port number, `0` for any free port, or `none` for no front door (the page is then at the runtime's own port, as before). A `BABAVOSS_HOME` other than `~/.baba` has no front door unless `BABAVOSS_PORT` names one.

### Shell

- **No close button on a tab:** A tab is closed by middle-click or right-click → **Close tab**. The hover-to-× on a tab's icon is gone, since it was hit by accident.
- **Side, one setting for the rail and the sidebar:** The Settings row once called Sidebar is now **Side**: where the rail and each baba's sidebar dock, right by default. On the right the rail is at the page's very edge and a baba's sidebar inside it. The stored key is still `side`, so a setting made before is kept. The `rail-top:` and `rail-bottom:` variants in `babavoss/styles.css` are gone: no page's root carried `data-rail`, so they matched nothing; `side-left:` and `side-right:` say where the rail stands.
- **The rail lists every baba:** Every discovered baba, and any mounted by `baba open <path>`, stands on the rail whether open or not: until the person arranges them, the project's first, then the global ones, alphabetical within each; `/` lists them in the same order. One not open is dimmed, and a click opens it. Closing an open one stops it, and its icon dims again. The `+` launcher, its palette and `mod+p` are gone; home, the page where no tab is shown, says to pick a baba on the rail. `mod+k` and `mod+j` step through the open tabs.
- **Agents are told what is open, in place of acknowledgement:** A tab the person opened is no longer drawn dashed until an agent runs `baba open`: that mark said only that some agent had once opened it, not that any had loaded its skill, and it outlived the agent's memory. Instead, where tabs opened or closed since an agent was last told (by the person), its next `baba` answer, whatever it ran, leads with one line: `open tabs: /explorer, /imagine; the person opened /imagine (skill: .agents/skills/imagine/SKILL.md); closed /review`. It names who opened each new tab and the `SKILL.md` that teaches it, so the agent loads that skill with no other read, and says where a tab was closed and opened again between two answers (`reopened /imagine, started afresh`). A tab an agent opened or closed itself it is not told of again. Each open tab's row in `/` names who opened it (`by:`) and its skill (`skill:`). Breaking: `unacknowledged` is gone from `/`'s tab rows; `baba open NAME` on an open tab brings it to the front, as before.
- **Drag the rail into your own order, kept for the project:** Drag a baba's icon along the rail to put it elsewhere; the others make room, Escape puts it back, and a click without travel still opens it. The drop calls the new `arrange` action at `/`, which an agent can call too (`order=` names, first to last), so `/` and the rail always list the same order. The order is kept in the project's prefs (`~/.baba/projects/<hash>/prefs.json`, key `surfaces.order`), which every git worktree of the repository shares, so a new worktree starts with it. An `arrange` that names only some babas keeps the rest in their order after them, and an empty one is refused. A baba not in the order follows in the fixed order; one uninstalled for a while keeps its place. Every session of the project reads the order again once its file changes, so a reorder in one worktree's window shows in another's at its next read or reload.
- **Settings is the shell's own place, at `/settings`:** A plain page of sections and rows, reached by the eyes on the rail and the Skills | Settings switch in its header. Its view is its source, so the agent reads every setting and sets what the person can (`baba /settings`, `baba /settings set mode=dark`), and Edit Mode stands on it as on any tab. The person's file (`~/.baba/settings.json`) stays the truth: the shell mirrors it and writes through it, keeping what else the file holds, and every open shell, in every session, repaints when it changes, whoever changed it. A drag in the picker is told to the agent once, as it ends. Breaking: `/_/settings.json` answers GET only.
- **A baba has one tab, at `/NAME`:** Opening a baba again, by the person or an agent, focuses its tab, and an agent's open brings it to the front. Breaking: `/tabs/N` addresses are gone, with the second, unnamed tab of a baba they reached; a path into a closed tab answers `/NAME was closed by the person: open it with open baba=NAME at /`. `tabs` is no longer a reserved name. A session kept with two tabs of one baba keeps the first.
- **`show` points at a path inside a baba's tab:** `baba / show at=/NAME/PATH` brought a baba's sub-route to the front only when the person had read it; it refused every other, saying the baba had no such path. It now reads the path as its caller does.

### A lighter page

The shell's page and each baba's load less and draw less; what the person sees is the same, save that a baba's tab now shows at once, with no fade.

- **The shell's first load is a third lighter:** Its script was 797 KB and is 496 KB: the settings page and the promptware lens are the `baba` baba's pages and no longer the shell's. A page is split into parts where its code imports one late, its stylesheet is minified, and the kit's `cn` is compiled ahead, so no page carries cn's compiler (`ui/kit/cn-tables.ts`, written again by `spec/ui/kit/cn.spec.ts` with `BABAVOSS_WRITE=1`). The shell's scripts and stylesheet are gzipped where the browser takes them and reads the shell's runtime directly; a session's page, reached through the front door, still gets them whole.
- **A baba's tab shows when its page is whole:** A baba's page is drawn from the views it was served with, where it read them once more before; the shell shows its tab once the page shows its first views, at once, where it faded in over 100 ms. A tab of `files` shows in about 200 ms where it took 320.
- **One font for every tab:** A baba's page asks for the kit's fonts at the shell's own address first, which the shell's page has fetched already, and at its own where the shell serves none by that name.
- **An agent's call is drawn once:** Changes that land within a frame are told to the page once; how each baba's process stands is read once and then told by the stream; opening a baba from the rail reads nothing the stream tells. One call on an open file now costs the page 2 requests and 6 commits, where it cost 9 and 11, and 100 KB of views where it cost 195. The rail draws an icon again only where what it shows changed.
- **A page at rest does nothing:** The shell asked the front door for the sessions every 5 s, and drew itself again each time; it asks once, and again only while its stream is down.
- **A refused call marks no tab unread.**
- **`explorer` and `imagine`:** A file is highlighted again only when its text or language changed; a board's stylesheet loads once, where it loaded twice.

### One look

Every baba and the shell's own pages draw a title, a row, an empty state and a size the one way, from the kit, so stepping through tabs with `mod+j` relearns nothing; every project that builds on `babavoss` gets the same parts.

- **One face for a name, everywhere:** `Face` moved out of the shell into `babavoss/ui`, with the rule that gives a session's faces their hues (`hues`, `hueOf`, `useHue`, the `Faces` context). The shell sends the session's hues to each baba's page over the bridge (`faces` on its sync), so a name draws the same face, in the same colour, on the rail and inside any baba; a page outside a session draws a name in its own hue.
- **`Header.Title` takes a `note`:** A phrase in words beside the title ("nothing waits on you", "3 passing"), sans and muted, cut first where room runs out; `meta` stays mono, for a count or a path.
- **Two type steps, `text-title` and `text-figure`:** 17px for a page's own title over its content, and 26px for a counted number that answers one question, in rem, so the person's text size moves them with the rest. `Content.Prose` draws its `title` in `text-title`. A baba's literal `text-[Npx]` sizes went to tokens.
- **`Content.Row quiet`, `Content.Prose wide`, `Content.Empty` with an icon and a title:** A quiet row has no rules and a soft rounded ground on hover, for a short list read inside a page. Breaking: `Content.Prose wide` is now a wider measure (`max-w-5xl`), centred, where it was the whole width. `Content.Empty` takes an optional `icon` and `title` over its line, for a page that is empty as a whole.
- **`Content.Markdown`: Markdown drawn one way.** The kit draws Markdown in one prose style, over `react-markdown` and `remark-gfm` (now dependencies of `babavoss`): a document, a skill's text, an issue's body, a note (`density="note"`) and a title's run of code and emphasis (`inline`); `highlight` colours fenced code. Its renderer loads apart, the first time Markdown shows, so a page without Markdown, or whose titles hold none, never fetches it: until it is in, a block shows as written, muted, and a title as its words in its own colour; a canvas note links only an address of its own; Edit Mode fetches it as it opens, for Promptware; and where it cannot load, the failure is said in place and the text stays. `files`' preview, Edit Mode's Promptware and `canvas`'s notes draw through it, and canvas's own Markdown parser is gone, so a note now reads tables and nested lists. A page whose Markdown came with its first load (the records babas) loads about a quarter less script at first (204 KB gzipped to 154 KB).
- **A board's actions are called at its path:** `place`, `move`, `set_view` and the other board actions name their board by the path they are called at, `/boards/<source>/<name>`, and take no `source=` or `name=`. Breaking: a call that still passes them is refused (`place takes no source`). The board's title in its island no longer scrolls on hover: it is cut with its whole name as a tooltip, and the header's overlap warning is gone (the toolbar's resolve button, the context menu and the inspector still offer it).
- **Settings sits under a `Header.Bar`:** The settings page carries its title and the version in the bar every tab has, so the title sits in one place on every tab. The settings page is wider, and each theme's name reads whole at every width.

### Upgrading from 0.89.x

1. Update your global CLI: `bun add -g github:alanremarc/babavoss` and run `baba skill`: it installs the `babavoss` skill.
2. Bookmarks of `127.0.0.1:<port>` are stale: open `http://127.0.0.1:8677/` and pick the session. Optionally run `baba service` once.
3. Where a baba draws `Content.Prose wide` for the whole width, write `wide="full"`: `wide` alone is now a centred `max-w-5xl`. Where a baba draws Markdown itself, draw it with `Content.Markdown` and drop its own `react-markdown` and prose CSS.
4. In each skill's `baba/package.json`, bump `"babavoss"` to `"github:alanremarc/babavoss#v0.90.0"` and run `bun install`. A baba's page is still at the root of its session's address, with the base path `/_s/<baba>`, so a baba on an older SDK keeps working unchanged.
5. Where a project added `canvas` or `files`, remove `.agents/skills/canvas` and `.agents/skills/files` and run `baba add imagine` and `baba add explorer`. Boards stay where they are and open unchanged.
6. In each baba's page, import from `babavoss/ui` what was imported from `babavoss/kit`: `sed -i 's#"babavoss/kit"#"babavoss/ui"#' baba/ui/*.tsx`. The same in a board's custom views (`canvases/views/*.tsx`).

## 0.89.0

**Breaking SDK export split, on-demand skills (`baba skill`, `baba add`), unified `~/.baba/` host spine, per-route pull diffs, synchronous proxy `gen` bumps, and a lean two-tab Edit Mode workbench.**

### Breaking SDK exports & package boundary split

- **Clean package entries:** Skill surfaces now import from `babavoss/core`, `babavoss/kit`, `babavoss/ui`, and `babavoss/styles.css` instead of internal source paths (`babavoss/core/index.ts`, `babavoss/kit/index.ts`, `babavoss/shell/ui/index.tsx`, `babavoss/shell/ui/styles.css`).
- **Pure `babavoss/ui` SDK (`framework/ui/`):** Extracted `mountSurface`, `TabProvider`, `useTab`, `useLive`, `useShell`, `useConventions`, `matchRoute`, and the door client/bridge out of the host chrome (`<Shell />`, Edit Mode, Rail, Settings), cutting surface UI JS bundle sizes by ~72%.
- **Pure `babavoss/core` & Host rename:** Narrowed `babavoss/core` to pure surface authoring, serving, and session actor helpers (excluding Host runtime internals) and renamed `framework/shell/` to `framework/host/`.
- **Kit cleanup:** Removed unused `createStore` and `theme-picker` exports from `babavoss/kit`.

### On-demand skills & CLI

- **`baba skill`:** Added `baba skill [--project] [--claude]` to install the bundled `baba` skill into `~/.agents/skills/baba` (and symlink `~/.claude/skills/baba` when `.claude/` exists).
- **`baba add`:** Added `baba add <name-or-repo> [--global] [--no-install] [--from DIR]` to install optional skills on demand (`canvas`, `files`, or any `owner/repo[/subpath]`).
- **Leaner core repo layout:** Moved `canvas` and `files` out of the core package install into `skills/{canvas,files}/` (symlinked under `.agents/skills/` and `.claude/skills/` for repo development).
- **CLI polish:** Added `baba --help` / `-h` and `baba --version` / `-v`; fixed `baba open` disambiguation for local files and directories; `baba new` now scaffolds a strict `tsconfig.json` alongside clean SDK imports.

### Package & build hygiene

- Removed `shadcn` CLI and `@types/*` from production `dependencies`.
- Added explicit `"files"` publish whitelist and `"os": ["darwin", "linux"]` to `package.json`.
- Restored clean `bun check` (`tsc --noEmit`) across the framework and specs.

### Host spine, pull-based diffs, `--gen`, & security

- **Removed legacy modules:** Deleted the pre-0.88 `bv` self-copier and dead modules (`reach.ts`, `session-dir.ts`, duplicate server `conventions.ts`).
- **Unified `~/.baba/` layout:** Consolidated all machine-local runtime state under `~/.baba/{settings.json, sessions/<id>/, projects/<hash>/prefs.json}` (removing `.state/`).
- **Per-route pull diffs & synchronous proxy `gen`:** Diff baselines are now tracked per route—covering sub-routes and `detail()` views—while proxied browser writes (`POST /_s/<name>/*`) bump `gen` synchronously and preserve `quiet: true` bookkeeping actions so they never bump `gen` or pollute agent diffs.
- **Actor-aware views & security fixes:** Root views receive the reading actor cleanly; blocked `babavoss-actor` header spoofing through the proxy; tightened standalone surface CSRF checks; eliminated the 4×/sec idle scan and O(N) SSE broadcast storm.

### Lean Shell UI & Edit Mode workbench

- **Two-tab Edit Mode workbench:** Replaced the React Fiber walker (`fiber.ts`) and mock layout showroom (`layout-catalog.tsx`) with a fast two-tab inspector: **Overview** (`useInspector()` controls/metrics, DOM `data-baba-layout` X-Ray overlay, live **Route Map**, live handles & facts) and **Checks** (live `story()` narrative & scenario tree backed by a robust XML test-output parser in `checks.ts`).
- **Instant 1-click tab close:** Hover-to-× and middle-click close tabs immediately without an inline `Close?` confirmation step.
- **UI fixes:** Fixed `baba / show` pointing, `useInspector()` status reporting, and `Cmd/Ctrl+P` Print dialog hijacking inside surface iframes; expanded the Lucide icon set in the rail and launcher.

### Upgrading from 0.88.x

1. Update your global CLI: `bun add -g github:alanremarc/babavoss` and refresh the `baba` skill with `baba skill`.
2. In each skill's `surface/package.json`, bump `"babavoss"` to `"github:alanremarc/babavoss#v0.89.0"` and run `bun install`.
3. Update surface imports to the clean SDK entries:
   - `babavoss/core/index.ts` → `babavoss/core`
   - `babavoss/kit/index.ts` → `babavoss/kit`
   - `babavoss/shell/ui/index.tsx` → `babavoss/ui`
   - `babavoss/shell/ui/styles.css` → `babavoss/styles.css`

## 0.88.1

**A surface's page is built again once any file it was made of changed, wherever the file is.** The build of a page now says which files it took in, and the stamp that decides whether the kept page still stands covers each of them beside `ui/` and the framework: the surface's own `src/`, a workspace package reached through its link in `node_modules`, a file of another package of the repository imported by a relative path, an installed package, a stylesheet another imports. Before, only `ui/` and the framework counted, so an edit elsewhere left the old page served, through `baba restart` too, and in dev mode as well. The first open after the update builds each page once more, as the kept stamp is written anew.

**Tailwind scans the scripts a page imports from outside `ui/`.** A utility class used in the surface's `src/`, or in a package of the repository the page imports, is now generated as one used under `ui/` is. Files under `node_modules` are still left out: a `@source` line in `ui/styles.css` remains the way to have an installed package's classes generated. A `@source` line written for a directory the page imports from may stay or go.

**A surface's process says when its own code changed, wherever that code is.** It looks at every file it loaded, and tells the host once one is no longer what was loaded: a file of its package, of a linked workspace package, of another package of the repository, of a global skill or one opened by path. In normal mode `/` says the code changed on disk and names `baba restart`, as it did before only for files under the project's skill directories. In dev mode the runtime restarts at once, cutting what runs, and its surfaces start again with the code on disk; before, dev mode restarted for no file of a surface. A file only touched is not a change. A surface that writes a file it also imports changes its own code by doing so.

**In dev mode a page that does not build is tried again each time it is asked for,** and answers with why until it builds. Before, the first request after the edit was given the last page with assets that failed, and a mend in a file imported for the first time was not seen.

Raise the `babavoss` pin in each `surface/package.json` to `#v0.88.1` and install: the page and the process are served by the version the surface pins, and the host that hears a process say its code changed is the `baba` command's. Nothing else to adapt.

## 0.88.0

**Breaking architectural release: skill-native surfaces, evergreen host, zero hooks, pull-based diffs, opt-in `--gen` locks, 2-layer kit layouts, and Edit Mode.**

### Summary of changes since 0.87.1

- **Skill-native discovery & evergreen host (replaces `.baba/` and hooks):** Harness hooks (`SessionStart`, `PreInvocation`, `PostToolUse`, `Stop`), `baba init`, `baba sync`, `baba provision`, `.baba/baba.config.ts`, `.baba/harnesses.json`, `.baba/.root/`, `.baba/surfaces/`, and `babavoss/core/config.ts` are **removed**. Every UI-capable skill bundles a standalone `surface/` Bun package beside its `SKILL.md` under `.agents/skills/<name>/`, `.claude/skills/<name>/`, `~/.agents/skills/<name>/`, or `~/.claude/skills/<name>/` (project overrides global; any external path also opens on the fly via `baba open <path>`). The evergreen CLI (`baba` / `bunx babavoss`) discovers skills lazily, installs missing dependencies on first launch, supervises each surface in its own isolated OS process with its own pinned `babavoss` SDK, and reverse-proxies HTTP/SSE/UI under `/_s/<name>/*`. All runtime state lives under `~/.baba/` so repositories stay git-clean.
- **Pull-based diffs & opt-in `--gen N` locks:** Hooks, push notices, and turn/owner locks are gone. Reading `/` or `/<name>` pulls only the net diff of non-agent changes (`changed by the person:` / `changed by the surface:`). Unlocked action calls (`baba /<name> ACTION ...`) succeed immediately and prepend any pending non-agent diff plus the new `gen: N`, saving a turn. Passing `--gen N` guards destructive or overwrite writes — refusing with `409`, the net diff, refreshed view (including supervised sub-routes), and current `gen` if state drifted. `-e` scripts auto-track `gen` after `read()`.
- **Singleton tabs & agent acknowledgement:** Supervised skill surfaces run as singletons per skill. The person can open any discovered skill from the top rail's `+` launcher (`⌘P`) — person-opened tabs show a subtle dashed outline (`unacknowledged: true` in `/`) until the agent runs `baba open <name>`, which registers acknowledgement and focuses the tab.
- **Northern agent identities:** Every session deterministically hashes to a two-word Northern name (e.g. `Jorunn Icebound`), printed as `agent: <Name>` by `baba open`, exposed on `/`, shown in the browser footer and `document.title`. Skills instruct the agent to introduce itself by that name on first use so the person can match concurrent chats to their Baba Voss windows.
- **Zero built-in surfaces, Settings modal, and Edit Mode:** The shell ships with zero built-in surfaces (old built-in Settings/Lab/Design/Guide/Activity/Archive surfaces and `/activity` are removed). Settings is a compact shell modal opened from the right-edge gear icon (Mode, Neutral/Absolutely/Ocean + 2D OKLCH Dynamic pad with Wash moods & Surprise dice, Text size slider, Sidebar side, Motion; rail is always top). Right-clicking any tab opens **Edit Mode** (persisted per tab in `sessionStorage`, zero iframe remount) with three tabs: **Overview** (`useInspector()` ports), **Layouts** (live L1/L2 hierarchy + interactive kit layout gallery modal), and **Checks** (live `story()` narrative from `bun test`).
- **Keep-alive while UI is open:** The runtime stays awake indefinitely while any browser SSE stream is connected, counts proxied `POST /_s/<name>/*` actions as strong person activity, and multiplexes one Shell SSE stream to all iframes over `postMessage`.
- **2-layer Kit Layout System & SDK:** Replaced `WorkbenchSidebar` and `workbenchSidebarRow` with namespaced Level 1 (`Frame.Split`, `Frame.Sheet`, `Frame.Canvas`) and Level 2 (`Sidebar.*`, `Content.*`, `Header.*`, `Toolbar.*`) layouts, plus `usePref()`, `createStore()`, and `useInspector()`. `useConventions()` returns `{ mode, motion, scale, side }` (`rail` removed); `useShell()` returns `{ open, go, notify, confirm, appearance }` (`modal` removed). Framework-level `past`/`undo` is removed.
- **Declarative Canvas v2 & Files skills:** HTML canvases (`canvases/*.html`) are removed in favor of declarative spatial boards (`*.canvas.json` v2 mounting composable React view trees + custom `canvases/views/*.tsx`). A read-only `files` skill explorer is bundled in `.agents/skills/files/`.

---

### Migrating an existing 0.87.1 `.baba/` project to 0.88.0 (Agent Playbook)

Follow these steps in order to migrate a repository currently running on `0.87.1` (with `.baba/` and harness hooks) to `0.88.0`.

#### 1. Stop any running 0.87.1 runtime and upgrade the `baba` CLI & skill

```sh
# Put any running 0.87.1 runtime to sleep first (ignore if already asleep):
bun run --cwd .baba baba sleep 2>/dev/null || true
```

- Ensure the host CLI is `babavoss@0.88.0` (either global `bun install -g github:alanremarc/babavoss#v0.88.0`, or invoke on demand via `bunx github:alanremarc/babavoss#v0.88.0`).
- Replace the old `baba` skill folder(s) (`.agents/skills/baba/` and `.claude/skills/baba/`) with the `skill/` directory from `v0.88.0` (`SKILL.md` + `references/{author,layouts,primitives,surface}.md`). Delete obsolete `making-surfaces.md` if present.

#### 2. Remove all Baba Voss harness hooks (hooks are gone)

Inspect these files if they exist in the repository and remove **only** the Baba Voss entries (leave any non-Baba hooks or sandbox settings intact):

- **Claude Code:** `.claude/settings.json` and `.claude/settings.local.json` — remove any `SessionStart`, `UserPromptSubmit`, `PostToolUse`, or `Stop` hook entries that invoke `baba`, `bv`, or `.baba/`.
- **Codex:** `.codex/hooks.json` — remove any `"babavoss"` / `.baba/` hook entries (keep `.codex/config.toml` loopback sandbox rules if present).
- **Antigravity:** `.agents/hooks.json` — remove the `"babavoss"` hook entries (`SessionStart`, `PreInvocation`, `Stop`).

#### 3. Move every surface from `.baba/surfaces/<name>/` into an Agent Skill

For each custom surface directory `<name>` that existed under `.baba/surfaces/<name>/`:

1. Create `.agents/skills/<name>/` (and if the project uses Claude Code, symlink `.claude/skills/<name> -> ../../.agents/skills/<name>`).
2. Move your surface source into `.agents/skills/<name>/surface/`:
   ```text
   .agents/skills/<name>/
   ├── SKILL.md
   └── surface/
       ├── package.json
       ├── src/
       │   ├── surface.ts          # moved from .baba/surfaces/<name>/src/surface.ts (plus any helper files)
       │   └── serve.ts            # new 4-line standalone process entrypoint
       ├── ui/
       │   ├── index.tsx           # moved from .baba/surfaces/<name>/ui/index.tsx
       │   └── styles.css          # optional: surface-only CSS (do NOT import from index.tsx)
       └── spec/
           └── surface.spec.ts     # moved from .baba/surfaces/<name>/spec/
   ```
   *(You can also run `baba new <name>` first to generate the skeleton, then copy your `src/`, `ui/`, and `spec/` files into it.)*
3. Write `.agents/skills/<name>/SKILL.md` describing **when** to use the skill and requiring `baba open <name>`:
   ```markdown
   ---
   name: <name>
   description: <one-sentence description of what this surface is for and when to use it>
   ---

   # <Title>

   Always run `baba open <name>` first to open this skill's live Baba Voss surface (or acknowledge it if the person already opened its tab). Introduce yourself on first use by the Northern `agent:` name printed by `baba open` so the person can match this chat to their Baba Voss window.

   ```bash
   baba open <name>
   baba /<name>
   ```
   ```
4. Write `.agents/skills/<name>/surface/package.json` (copy any extra third-party dependencies your surface used from the old `.baba/package.json`):
   ```json
   {
     "name": "<name>",
     "version": "0.1.0",
     "private": true,
     "type": "module",
     "dependencies": {
       "babavoss": "github:alanremarc/babavoss#v0.88.0"
     },
     "baba": {
       "description": "<short description shown on / and in the launcher>",
       "icon": "<lucide icon name, e.g. layout-template, folder-tree, box>",
       "serve": "bun src/serve.ts"
     }
   }
   ```
5. Create `.agents/skills/<name>/surface/src/serve.ts`:
   ```ts
   import { serveSurface } from "babavoss/core/index.ts"
   import page from "./surface.ts"

   await serveSurface(page, { ui: new URL("../ui", import.meta.url) })
   ```
   Delete any old `ui/main.tsx` or `ui/index.html` copied from 0.87 templates — `serveSurface()` mounts `ui/index.tsx` automatically via `mountSurface()`.

#### 4. Adapt surface code to 0.88.0 APIs

Check each migrated surface for these breaking changes:

- **Project directory resolution:** Each surface process runs with its own `surface/` as cwd and receives the active repo path in `process.env.BABAVOSS_PROJECT_DIR`. Replace any relative `..` / `process.cwd()` project path lookups in `src/surface.ts` with `process.env.BABAVOSS_PROJECT_DIR ?? process.cwd()`.
- **Allowed SDK imports only:** Import exclusively from `babavoss/core/index.ts`, `babavoss/kit/index.ts`, `babavoss/shell/ui/index.tsx`, and `babavoss/shell/ui/styles.css`. Remove any `babavoss/core/config.ts` imports.
- **Layout & hook renames:**
  - Replace `WorkbenchSidebar` / `workbenchSidebarRow` with `Frame.Split` + `Sidebar.Tree` / `Sidebar.List` / `Sidebar.Item` (see `skill/references/layouts.md`).
  - Remove `useConventions().rail` (rail is always top).
  - Replace `useShell().modal(...)` with `useShell().confirm(...)` or kit `<Dialog>`.
  - Remove any `past`/`undo` logic or `attention` fields.
  - Ensure `view(model, "/")` returns a `title: string` (used as the live tab label) and `ui/index.tsx` exports `export const icon = <...Icon aria-hidden />` and `export default function Page()`.
  - Optionally add 1–2 focal `useInspector(...)` calls (see `skill/references/author.md`) so the surface exposes live diagnostics and controls in Edit Mode.
- **Built-in surfaces you no longer maintain:** If `.baba/surfaces/` only contained copies of old built-in `settings`, `lab`, `design`, or `guide` surfaces, drop them — Settings is now a shell modal, and layout previews live in Edit Mode's **Layouts** gallery. If you used `canvas` or want `files`, copy `.agents/skills/canvas/` and `.agents/skills/files/` from `v0.88.0` (and convert any tracked `canvases/*.html` files to declarative `*.canvas.json` v2 boards, or remove stale drafts).

#### 5. Delete `.baba/` and verify

1. Once every custom surface has been moved and checked, delete the legacy `.baba/` directory from the repository (runtime state now lives in `~/.baba/`).
2. Inside each migrated `.agents/skills/<name>/surface/`, install dependencies and run its specs:
   ```sh
   cd .agents/skills/<name>/surface && bun install && bun test
   ```
3. From the project root, open each surface and verify it boots cleanly:
   ```sh
   baba open <name>
   baba /<name>
   ```
   Confirm `baba open` prints `agent: <Northern Name>` and `page: http://127.0.0.1:<port>`, and confirm `git status` is clean of any runtime state files.

## 0.87.1

**A runtime outlives the harness process that woke it.** On Linux under the person's systemd manager, a runtime now starts in a systemd scope of its own, through `systemd-run --user --scope`. A harness that runs its agent in a scope, as T3 Code does, stops that whole scope when the agent's process ends; a detached runtime was stopped with it, minutes after each turn, whatever its page or its wake rules said. Now it sleeps only by its own rules. The client, `bv`, takes this as it is copied again on the next start. Elsewhere, or where no scope can be made, it starts as before. Nothing to adapt.

## 0.87.0

**Canvas is an HTML viewer for visual explanations.** Put shared canvases in `canvases/` and worktree-only canvases in `.local/canvases/`. Canvas follows the shell theme, supports links to sections, and can render a PNG with layout diagnostics. Its former ticket, plan, and journal views are gone. Lab still uses its Queue fixture.

**The Home mark fits its circle in the rail and in Settings.** Hovering the rail button changes its tint, and both eyes look straight ahead at rest.

**Navigation sidebars use dense, full-width rows and a fixed header.** With the Home mark at the top of a side rail, the header divider sits between it and the first surface tab. The kit exports `WorkbenchSidebar` and `workbenchSidebarRow` for surface pages.

**Harness connections have their own Settings page.** Each adapter lists the project files it manages with their Git status. Connection actions and Codex hook approval now live at `/settings/harnesses`. General holds session behavior.

**Absolutely replaces Clay.** Saved Clay and Claude choices migrate to the warm Codex-inspired preset. Use `theme=absolutely` and `presetOf("absolutely")` in calls and code. Pass the preset id to `derive` for its fixed palette. Dynamic vividness colors selected Settings toggles and previews in its swatch as you drag. Selected sidebar rows use a neutral shade.

**Appearance offers Neutral, Absolutely, Ocean, and Dynamic.** Saved Slate, Sand, Moss, and Plum selections keep their colors as Dynamic themes. For calls and code that used those presets, pass their hue, tint, and vividness as a Dynamic theme.

**The tab drawer is a floating command palette.** A compact recent-activity footer opens the full history in place, with a back button where search was.

**The rail defaults to the right, with Home and the newest tabs at the top.** Saved rail settings still apply.

## 0.86.0

**This repository uses Canvas for project work.** Its first open imports the worktree’s Queue tickets. Lab keeps its Queue fixture for existing evaluations. Orchestration mode is available on request.

**Add and remove harness connections in General settings.** Baba provisions or withdraws its integration for the selected harness. The project's `.baba/harnesses.json` overrides only the enable switches in `baba.config.ts`; existing event and network options still apply. Codex hook approval remains a separate step.

**Baba shows the harness connection in General settings.** It lists configured hooks by harness, whether the session's startup hook was heard, and whether an agent command reached this runtime. The first prompt hook can give the agent its full present if startup was missed. After context loss, an agent that received no fresh present can read the root.

**Sleep on session exit is opt-in.** The runtime follows its inactivity timer by default, and a visible page can keep it awake. An existing saved choice is respected.

**Antigravity resumes after interruption.** The next message in a headless session starts a new `agy` process in the same conversation. Messages waiting behind the interrupted turn keep their order.

**Surface edits point to dev mode.** In normal mode, the code-change notice for `.baba/` points to live reload and the Baba skill. Session guidance tells the agent when to suggest it during UI review and explains that runtime restarts can interrupt work.

## 0.85.0

**Settings has pages.** The Settings tab opens to General, with Appearance, Shortcuts, Data & Storage and About in its navigation. For agents, `/settings` lists the pages. Appearance actions now live at `/settings/appearance`, and `sleepAtEnd` lives at `/settings/general`. Shortcuts and archive actions keep their paths. About shows the running version. Saved settings carry over unchanged.

**Review Codex hooks in Settings.** In `.baba/`, `bun run baba start --setup` gives a Settings link before any harness hook has run. Settings shows the commands Codex is waiting to run. On Codex 0.172.0, the person can approve those commands there. Other versions use Codex's `/hooks` review. Start or resume the Codex session after approval so it takes the approved startup hook.

The kit's empty-state components resolve their React types from their own package, so a project's separate React types can coexist.

## 0.84.0

**The session's end can leave the runtime awake.** A new setting, `runtime.sleepAtEnd` in `~/.baba/settings.json`, is on by default and keeps today's behavior: the session's end leaves the runtime one minute. Turned off, through the settings surface's `sleepAtEnd on=false` or its page, the session's end cuts nothing. The runtime keeps the deadline it had, and a visible page keeps renewing its lease, so it sleeps only once idle or its page is hidden. This is for a harness that ends a session it means to resume, as T3 Code does when it hibernates one. The runtime reads the setting when the end is heard, so a change needs no restart.

Nothing in a project's surfaces needs to change.

## 0.83.1

**A visible page keeps its runtime awake.** While connected, the page renews a 90-second lease every 30 seconds. Once the lease expires, the activity deadline applies again. The session's end still caps the remaining time at one minute, and `baba sleep` starts shutdown immediately. The agent leaves routine shutdown to the runtime, which logs why it slept and the last activity it heard.

Nothing in a project's surfaces needs to change.

## 0.83.0

**Antigravity is supported alongside Claude Code and Codex.** `baba init antigravity` (or `harnesses.antigravity` in `.baba/baba.config.ts`) sets up baba's skill in `.agents/skills/baba/` (shared with Codex, kept while either is enabled) and baba's hooks under `"babavoss"` in `.agents/hooks.json` (`SessionStart`, `PreInvocation`, `Stop`), among any hooks already there. Because Antigravity's `PostToolUse` returns `{}` and injects no context, `PreInvocation` carries both turn-start changes (`invocationNum === 0`) and mid-turn notices (`invocationNum > 0`) via `injectSteps.systemMessage`. The standalone client reads `ANTIGRAVITY_CONVERSATION_ID` (client `VERSION` is 22 and replaces itself), and `antigravityCli()` drives headless `agy --input-format stream-json --output-format stream-json` sessions.

Nothing in a project's surfaces needs to change. A `.baba/` whose configuration leaves out `harnesses.antigravity` enables it at the next `bun install` or `bun run baba provision`; set `antigravity: { enable: false }` in `.baba/baba.config.ts` to keep it out.

## 0.82.0

**Every surface gives an icon.** The skill says a surface's page exports `icon`, its mark on the rail, its tabs and home, a `lucide-react` icon chosen for what the surface is, where it named the export as optional; the template a new surface starts from exports one, a placeholder to change. A surface without one is still drawn with a dot.

A surface whose `ui/index.tsx` exports no `icon`: add one, `export const icon = <BookOpenIcon aria-hidden />`, imported from `lucide-react`.

## 0.81.0

**A desktop read no longer slows with the rows a tab lists, and a client's probe builds no view.** Reading `/` asked each tab's surface for its view at `/` once for every row it lists, to find the rows' actions: a tab of 300 rows was asked 301 times, on every read of `/` and after every change. It is asked once; the rows' actions and a broken tab are said as before. The command's probe for whether its runtime is up is answered `204` with the service's token and no body, where it was answered the whole of `/`: a runtime busy with large tabs is no longer taken for one that is down.

Nothing in a project's surfaces needs to change. A surface's view at a row's own path is still read once for each row on every read of `/`: keep it cheap.

## 0.80.0

**The session-start hook teaches the agent how to work with surfaces.** It gives the operating guidance and the whole present together, including when a session resumes, compacts or forks. The skill baba covers authoring and maintaining `.baba/`, in a single `SKILL.md`.

Nothing in a project's surfaces needs to change. Installing in `.baba/` refreshes the skill and removes the previous `making-surfaces.md` where it matches the text moved into the skill. Harnesses need the session-start hook to get the operating guidance automatically.

## 0.79.0

**The skill baba is set up whole: `making-surfaces.md` is beside `SKILL.md`** in `.claude/skills/baba/` and `.agents/skills/baba/`, where before a project had only `SKILL.md` and the manual was read from `.baba/node_modules/babavoss/skill/`. Baba's words name it as beside them; given by a hook, where they come with no file, they name its path in that harness's skill folder. `baba init`, the shell's answer with no surfaces, the template and `site/llms.txt` name it there too.

Nothing in a project's surfaces needs to change. `bun install` in `.baba/` provisions, and the second file appears in each skill folder: commit it with the project.

## 0.78.1

**Nothing a project's surfaces use changes.** The framework's own specs are in two tiers, and three things they waited on can be given by a spec: a runtime's options take `now`, `lookMs` and `reloadMs`; `shellKeep` takes the log's size bound; and `BABAVOSS_HUSH_MS` sets how long the hooks' silence is before it is said. In use each is as it was.

## 0.78.0

**Breaking: every harness is set up the same way, and `baba init` is given the harnesses to set up.** `baba init claude` sets up Claude Code, `baba init codex` Codex, `baba init claude codex` both. With none named, or a name that is no harness, it makes nothing and says which there are. It writes `.baba/baba.config.ts` with each harness named enabled and each other not, so installing a clone sets up the same; before, it wrote no configuration and set up both.

A harness is set up by one method: baba's skill as a file, `.claude/skills/baba/SKILL.md` or `.agents/skills/baba/SKILL.md`, and baba's hook for each event among the person's own in the harness's project file, `.claude/settings.json` or `.codex/hooks.json`. Claude Code no longer gets a link to a plugin in the package: `plugin/claude/` is gone.

- **The person's files are changed safely.** Only baba's own hook groups change; every other key, event, group and handler stays as it was, in its order, and that is checked before anything is written. The file as it was is copied to `.babavoss/backups/` first, the ten newest of each file kept. The new text is written beside the file, read back and checked, then moved into place in one step. The file keeps its indent and line ends. `.codex/config.toml` is written the same way.
- **A file that is not valid is not written.** Provisioning stops and says why where a hooks file is not a JSON object, where its `hooks` are not lists by event, or where it holds what could not be written back exactly: a number as `1.0` or a very large one, a key given twice, an escaped character. JSON with comments is not JSON.
- The hook's command is one for both harnesses but for the name: it finds the nearest `.baba/` up from the session's project.
- `site/llms.txt` has the installing agent name the harness it runs in; the README names both commands. An adapter has a `title`, what the person calls its harness.

- **Breaking: what sessions write is in `.baba/.state/`,** not `.babavoss/` beside `.baba/`: each tab's state and log, the archive of closed tabs, the backups, and the command, now `.baba/.state/bin/baba`, run from the project's directory as before. The folder ignores itself, so a project's `.gitignore` needs no line for it. An existing `.babavoss/` is moved there once, by the first provision or session's start after the update; remove `.babavoss` from the project's `.gitignore`. The person's own settings are in `~/.baba/settings.json`, moved there once from `~/.babavoss/settings.json`; a `.baba/` in the person's home has its older state moved the same way. Nothing is named `.babavoss` any more. The client's `VERSION` is 21 and replaces itself.

Nothing in a project's surfaces needs to change. After taking this release, `bun install` in `.baba/` provisions: `.claude/skills/baba` becomes a folder with the skill, baba's hooks are added to `.claude/settings.json`, and both are committed with the project. A `.baba/` made before has no `harnesses` in its configuration, or no configuration, and keeps both set up; to withdraw one, give it `enable: false` in `.baba/baba.config.ts` and run `bun run baba provision` there. A Claude Code session started before the update keeps the hooks it loaded: start a new one.

## 0.77.0

**Making a surface is learned from the manual alone.** `skill/making-surfaces.md` is rewritten in the order a first surface is made, each statement checked against the code. It covers route params, `view(...)`, the rule that puts an action in a list's pattern, hearing the world by a session command named for what it hears, highlights, and stories that `await` the world's events and name a command by a test. It no longer teaches `useShell().toast`. The template's comments teach the same shape.

- `baba init`, the shell's answer in a project with no surfaces of its own, and the note of a later release say what is there and how: they no longer urge a surface or an update. Whether a later release is taken is the person's.
- The command ends quietly where its reader closed early, as with `| head`. The line about reviewing Codex's hooks says it is for those who use Codex. The client's `VERSION` is 20 and replaces itself.
- The site, babavoss.org, is in this repository's `site/`: its page, and `llms.txt`, what an agent asked to install follows.

Measured on a fresh project, against the release before: a first surface takes a median 6 tool calls where it took 14, and the agent reads nothing past the manual, where it read the framework's source about 7 times a run; every rule of a correct surface passed in both. An agent given only the README's line installed, started the shell and gave the page's address in 10 runs of 10.

Nothing in a project's surfaces needs to change.

## 0.76.0

**Baba's words are rewritten: the agent holds the state and carries the intent.** They say that the present is given whole once and every change after it as a change, so the agent does not read again to check; that a surface says what is true and what can be done, never what to do; that values from a surface are read by the program that uses them; that what is printed is the whole of the syntax; that a refusal is news about the state.

- **Breaking: no more reminder.** `skill/reminder.md` is removed. After a compaction, a resume or a fork the agent is given the same words and the whole present as at a start. A project that copied the reminder anywhere removes the copy.
- **Each open tab's actions are printed with their commands at `/`,** and the actions every row of a list offers at its own path once, as a pattern, `/NAME/items/N ACTION n=N`: acting on a row needs no read. For a surface's action to be in the pattern, give each row its own path under `at`, and offer the action there with the same inputs and the row's value as its argument. The shell's `/` view carries `actions` as `[{ at, offers }]`, where it was a list of names.
- **Opening a tab answers with the tab whole.** A short change in a tab the agent is not working in is told in full, where it was "read it". A program's `read(path)` of a fact's path returns that fact, as the command does.
- **`baba new` copies the template's own files only,** not what a file manager left beside them.

**Adapt each surface to mechanics only.** Its `how`, descriptions and facts say what things are, what actions do and what must hold for them: never when to act, how to run the work, or who decides. A standing behaviour a project wants is the person's to write in the project's own instructions to its agent; babavoss writes it nowhere.

- Before: `how: "Start an issue when a subagent takes it in a lane, note where it stands, and mark it done only once it is merged"`
- After: `how: "Each of the 5 lanes holds one issue at a time. Done means the issue's work is merged into main. A note is one line on where an issue stands."`

Measured, on 23 tasks against the release before it: every run passed where 5 of 115 had failed; a single action is one call and no read, where it was a read of a whole view and a call; what an agent is told after a session's start is down by more than half. A `how` that dictated made agents take actions nobody asked for, whatever the words said.

## 0.75.0

**Breaking: handles are printed once a view, descriptions follow one convention, and inputs declare what they mean.**

An answer prints a view's handles as one block: `actions: COMMAND PATH ACTION <shared args> name=value…`, then a line a handle with its name, its own arguments and its description. A view's key is never printed for a handle; its name is.

**Rewrite every handle's description** to one clause that adds what the name does not say: the effect, or when to use it. Never repeat the name, its subject or the command; lower case, no full stop; empty where the name says it all. A surface's own `description` stays a phrase and a "use when".

- Before: ``description: ({ n }) => `Give issue ${n} to a lane, 1 to 5, when a subagent begins on it` ``
- After: `description: "when a subagent begins on it"`

**Declare what an input means** where its type alone does not say: `{ type, kind }`, `{ type, choices }` or `{ type, range }` in place of the bare type.

- Before: `inputs: { lane: "number", about: "string", mode: "string" }`
- After: `inputs: { lane: { type: "number", range: [1, 5] }, about: { type: "string", kind: "markdown" }, mode: { type: "string", choices: ["light", "dark"] } }`
- `line`, `markdown` and `path` are text the form knows. Any other kind is the surface's own word, printed with its type, as `id(string)`.
- Admission refuses a value outside the choices or the range and says what is allowed: drop your own checks for these. The refusal reads `HANDLE: INPUT must be …`: update a spec that expected your old wording.
- The shell's form draws a picker for choices or a narrow range, and a box of several lines for markdown.

**Menu entries** for one handle bound to several subjects are named by the `title` or `name` of the row the handle stands in, "Close Queue", no longer by its description: put such handles in rows that have one.

Baba's line on reading an answer changed with the form. Measured against the form before it: the same pass rate, an issue's page about 30% smaller.

## 0.74.0

**The drawer shows highlights; the rest is folded.** A tab's drawer shows its highlights, each with who raised it, when and where it goes. Every other entry, a surface's ordinary notice lines among them, sits in a fold between the highlights, one line saying how many and by whom ("14 actions: 9 by the agent, 3 by you, 2 heard"), opened in place. Only the newest ordinary entry shows unasked, as one faint line under the fold at the foot.

- So a line the person must see is a highlight, `notices: [{ text, highlight: true }]`; an ordinary notice is found only by opening the fold.
- The calls of one `-e` program fold into one line, "12 calls by the agent, one command", saying where a refusal stopped it.
- Home's drawer lists the closed tabs under its thread, newest first, each opening its log read only.
- A custom `.baba/home.tsx` changes nothing: the drawer is the shell's, and `HomeProps` is as it was.

## 0.73.0

**The program door.** `COMMAND [PATH] -e - <<'EOF' … EOF` runs the JavaScript or TypeScript that follows. In scope: `await read(path)`, a view as data with each action as `{ handle, args, inputs }` and each input as `{ type }`; `await call(path, handle, {name: value})`, which returns what the call changed and throws on a refusal; and `print(…)`.

- A path before `-e` is the base for relative paths.
- The answer is what the program printed, then one summary of its calls: the same change grouped once with its count, and each refusal with why.
- A refusal ends the program unless it is caught; the calls before it stay done. A program that arrives split into words, or put after a handle, is refused with the reason.
- `root.read`, `root.call`, `root.wait` and `root.page` still work.
- Every call of one program carries the id `program:XXXXXXXX` in `/activity`, and the drawer folds them into one line: "Agent made 12 calls in one command, the 12th refused".
- Baba's line about batches teaches the heredoc program. The client's `VERSION` is 19 and replaces itself.

Measured against the door before it, on four batch tasks: the same pass rate, a fifth less cost and fewer tool calls, no refusal. Nothing in a project's surfaces needs to change.

## 0.72.0

**Breaking: highlight replaces `attention`, `show` and `/activity/notices`.** A surface no longer says who is needed at `/`. Where it said `attention` because something waits on the person, mark the notice that tells what happened as a highlight: their tab gets a bubble and a dot until they open its drawer, and the agent hears it first among its notices.

Before:

```ts
"/": (m) => ({ …, ...(m.proposed && { attention: { who: "person", why: "to accept or decline" } }) })
update: … ({ model: { ...m, proposed: text } })
```

After:

```ts
"/": (m) => ({ … })
update: … ({ model: { ...m, proposed: text }, notices: [{ text: `"${text}" is proposed, to accept or decline`, highlight: true }] })
```

- Remove every `attention` fact. One that was for the agent goes too, or becomes a plain fact or a highlighted notice. `/` no longer has `needs`.
- A bubble appears only for a highlight; an ordinary notice is kept in its entry of the log and told to the agent once, as before.
- The agent's `show at=…` is `highlight at=… why=… front=true`: a place marked for the person, with why, and brought to the front where asked.
- `/activity/notices` is gone: the surfaces' lines are in `/activity`, the highlights in `/activity/highlights`. The person's `seen` and `looked` are gone; opening a tab's drawer is what clears its dot.
- In stories, `noticed()` gives a highlight as `highlight: TEXT`, and `agent.told()` no longer has `- attention` or `need` lines.
- A home page's `HomeProps.tabs[].mark` is `"broken" | "highlight"`, where it was `"broken" | "person" | "agent"`.

**The shell's state is kept per tab, and closed tabs are archived.** A session's root no longer keeps one `model.json`: `shell.json` holds the shell's own part, and each open tab has `tabs/N/state.json` and `tabs/N/log.jsonl`. A session kept from before is migrated on its first start.

- Closing a tab no longer drops its state: it is kept read only in `closed/N`, and the agent reads it at `/activity/closed` and `/activity/closed/N`. A closed tab is never reopened with its state.
- The archive clears itself as a runtime starts, at most once a day: closed tabs and the folders of sessions that are over go after 30 days, and the oldest first past 200 MB a project. Both numbers are the person's settings, at `/settings/archive`, which also clears this session's closed tabs or the project's.
- The log holds a tab's newest 200 entries in the model, per tab; the rest stay on disk.
- Surfaces need no change. A tool that read `.babavoss/sessions/S/ROOT/model.json` reads `shell.json` and `tabs/N/state.json` instead.

## 0.71.0

Three changes to the shape of a surface and its page.

**Breaking: `ask` is removed.** An action no longer takes `ask`, `handle()` no longer takes a fifth argument, and a handle carries no `ask` mark. The agent is offered and may call every handle the person can. A tab's surface is no longer given the reading actor in `view(model, path, actor)`. To adapt:

- Delete `ask: true` from every `action({...})`, and the fifth argument of `handle(...)`. Drop any `actor` branching in a surface's `view`.
- A page that read `handle.ask`, or a tab row's `asks`, reads nothing in their place.
- Where a decision is the person's, say so in the view, in `how` or where it stands: "Approving it is the person's decision: ask them in the conversation, and approve or reopen it as they say; they may do it on the page instead." Keep `attention` while their word is waited for. Since 0.76.0 a surface's words say mechanics only: write neither this nor `attention`; see "Adapting across several releases" above.
- Rewrite specs that asserted the agent was refused an ask: both actors are offered it.

**The activity is a log of actions, each with its actor.** An entry at `/activity` is one action: `who` (`person`, `agent` or `world`), `by` (the world's hearer), `at`, `did` (the handle and its inputs, or the event heard), `times`, `refused`, `said` (the surface's lines), `own` and `id`; `surface` only where `at` does not name it. It replaces `kind`, `tab` and `what`.

- Refused calls are kept, with why. Inputs past 200 characters are cut, with their length; values that look like credentials are kept as `(hidden)`.
- An event from a session command is the world's, named by the command's `kind`: name commands for what they hear. Its silent events in a row fold into one entry with a count; one that changed nothing and said nothing leaves no entry.
- `/activity/notices` lists the entries that carry `said`. A surface may give `refused(model, call, reason)`; the shell uses it.
- To adapt: code that reads `/activity` reads `did` and `said` for `what`, `who: "world"` for `"surface"`, and `own` for `tab`. State kept from before is migrated as it is restored.

**The page opens at its bare address again.** `page:` is `http://127.0.0.1:PORT`, with no `?key=`: give the person that address. `page.key`, its cookie and the "opened by the link" page are gone, with `pageKey`, `pageKeyFile`, `pageLink` and `PAGE_KEY_PARAM`.

- A request a browser labels `cross-site` or `same-site` is refused, 403, except a GET navigation to the page's HTML: into a window from another site, or into a window or frame from another port of this host. A page that frames a root's page uses the same host name as it.
- Without the service token `babavoss-actor` is ignored: such a request is the person's.
- The session's state folder is private: directories 0700, files 0600, older folders made so as a runtime starts.
- The client's `VERSION` is 18 and replaces itself.

## 0.70.0

A runtime stays up for what woke it, in place of 30 minutes after any request.

- A session's start, resume or compaction keeps it 5 minutes. The person's message, the agent's commands, a hook after a tool call and the person's actions on the page keep it 30 minutes. A page that only watches no longer keeps it up. The session's end leaves 1 minute.
- It sleeps, its state kept, once that time is spent and nothing runs; any command wakes it. A restart keeps the time that was left.
- `<word> sleep` puts the root to sleep when the agent's work with the surfaces is over; baba's words say so. `close` still works and means the same.
- The page says when the runtime is asleep: "Asleep; it wakes when the agent next works with it". It finds the runtime again once it is back, and never wakes it.
- Breaking, for code that starts a runtime itself: the `idleMs` option is gone, use `strengths: { weak, strong, end }` in milliseconds or `BABAVOSS_WAKE_MS=weak=…,strong=…,end=…`; `IDLE_MS` is no longer exported; the door's option `touched` is `woken(signal)`.
- The client's `VERSION` is 17 and replaces itself.

No surface code needs to change.

## 0.69.0

Breaking: the package exports only its entries. A surface's source and specs import `babavoss/core/index.ts`; a page `babavoss/kit/index.ts` and `babavoss/shell/ui/index.tsx`; `.baba/baba.config.ts` imports `babavoss/core/config.ts`; the generated root's stylesheet `babavoss/shell/ui/styles.css`. Any other path into the package no longer resolves. Search the surfaces for `babavoss/` and change each import:

- `babavoss/kit/cn.ts` → `cn` from `babavoss/kit/index.ts`
- `babavoss/kit/components/*.tsx` → `babavoss/kit/index.ts` (`Toggle` and `toggleVariants` are there too now)
- `babavoss/kit/theme.ts` → `babavoss/kit/index.ts` (`PRESETS`, `presetOf`, `derive`, `varsOf`, `Theme`, `PresetId`)
- `babavoss/kit/layouts/*` → `babavoss/kit/index.ts` (`MenuItem`, `WorkbenchToolbar`, `WorkbenchSpacer`, `WorkbenchSegments`, `WorkbenchPage`, `WorkbenchEmpty`, `useNarrow`); what is not exported there, copy into the surface's own folder
- `babavoss/kit/styles.css` → nothing: the root's stylesheet already brings the kit's design language, and a surface's `ui/styles.css` is scoped under it
- `babavoss/core/state/session-dir.ts` → `sessionDir` from `babavoss/core/index.ts`
- `babavoss/core/harness/index.ts` → `babavoss/core/index.ts`: `claudeCode`, `fakeHarness`, `sessionEnv`, `NONE`, and the types `Harness`, `HarnessEvent`, `Tokens`, `FakeHarness` and `ClaudeOptions`; its `Session` type is `HarnessSession` there
- `babavoss/core/surface/*`, `babavoss/core/runtime/*` → `babavoss/core/index.ts`, which exports what a surface uses from them
- `babavoss/shell/ui/*` other than `index.tsx`, `babavoss/shell/src/*`, `babavoss/shell/settings/*`, `babavoss/core/hook.ts`, `babavoss/core/update.ts`, `babavoss/core/bv/*` → not for surfaces. Use `useTab`, `useLive`, `useShell`, `useConventions`, `read`, `call`, `changes` and their types from `babavoss/shell/ui/index.tsx`, and keep anything more in the surface's own folder.

The kit and the shell keep to the type scale of four: `text-badge`, `text-meta`, `text-body`, `text-large`. The kit's titles (`EmptyTitle`, `DialogTitle`, `PopoverTitle`) are 13px where they were 14px, and `Input` and `Textarea` are 13px where they were 14px below 768px wide. For a surface the scale is advice: one that wants another size sets it by its own class.

To adapt: run `bun check` in `.baba/`; each import it cannot find is in the list above.

## 0.68.0

Breaking: the page is opened only by its link.

- The shell's answer names the page as `page: http://127.0.0.1:PORT/?key=…`: give the person that link whole. It opens the page in any browser, which then keeps a cookie for 30 days, so reloads and runtime restarts need nothing more. `localhost` and `127.0.0.1` each need the link once.
- Opened without the key, the page says only that it is opened by the link its agent gives. A tab open before this release shows that once: give the person the link again.
- The key is the session's, kept in its state directory as `page.key`, readable by its owner alone. Never write it into files, commits or notices.
- A program that fetches the page or its `/_/` files sends the service token from `service.json` in the `babavoss-service` header, as it already does for reads and calls.
- The runtime no longer sends the token back in answers, except to a request that carried it, and no longer replaces `%TOKEN%` in a root's `index.html`.
- The client's `VERSION` is 16 and replaces itself.

No surface code needs to change.

## 0.67.0

Breaking: the shell no longer reloads its code under running work. There are two modes, each simple.

- **Normal mode, the default.** A runtime runs the code it started with; it no longer runs under `bun --hot`. After changing `.baba/` or taking a release, run `<word> restart`. Until then `/` and the hooks say `code: changed on disk since instance … started; it runs once restarted`.
- **Restart with work under way drains.** The runtime takes no new calls, restarts once the work has ended, and the command exits at once, naming the instance. `<word> follow ID [SECONDS]` returns when the next instance answers, or at once where that instance is already gone. `<word> close` cuts the work instead.
- **Dev mode.** `dev: true` in `.baba/baba.config.ts`, or `BABAVOSS_DEV=1` (`0` turns it off). Any change to the code the runtime loaded restarts it at once and cuts running commands; the next answer says what was cut. Use it while surfaces are being built.
- A restart, in either mode, is a fresh process at the same address with the state as saved; an open page reloads itself.
- The version told is the one running. The client's `VERSION` is 15 and replaces itself.
- A runtime ends within a moment of its state directory being removed, so none is left behind by a deleted project.

To adapt a project's surfaces:

- A cut command sends no event: make long work resumable from the model, and do not count running jobs in the model.
- Nothing on `globalThis` survives a reload any more.
- A spec that starts a real runtime and expects an edit to be live sets `BABAVOSS_DEV=1`.
- Decide the project's mode: set `dev: true` while its surfaces are being made, and leave it out otherwise.

## 0.66.0

Conventions: the shell hands every page, home included, how the person wants pages to be.

- `motion`: `full` or `reduced`. `scale`: the text size, 1 by default. `side`: `left` or `right`, where a page's own sidebar stands. `rail`: where the shell's tabs stand. `mode`: `light` or `dark`, as shown.
- Read them with `useConventions()` from `babavoss/shell/ui/index.tsx`, or in CSS: each stands on the page's root as `data-NAME`, a number also as `--NAME`, with the variants `motion-safe:`, `motion-reduce:`, `side-left:`, `side-right:`, `rail-left:`, `rail-right:`, `rail-top:` and `rail-bottom:`.
- The kit follows them unasked: nothing animates where motion is reduced, and everything sized in rem follows the scale. `motion-safe:` and `motion-reduce:` now follow the person's setting, and the browser's preference only where there is none.
- The settings gain `preferences`: `motion` (system, full, reduced), `scale` (0.9, 1, 1.1, 1.25, 1.5) and `side`, each with an action of its name at `/settings`, and a row under Appearance.
- A page follows them by its own code. It is expected and never enforced: a page that follows none works as before.

To adapt a project's surfaces: stand a page's sidebar at `side`, for example `side-left:flex-row-reverse` on its row with the border swapped; check `motion` before animating or scrolling smoothly in script; size text in rem, never px.

## 0.65.0

Breaking: the kit is shadcn's primitives with one layer of opinions, and nothing else. What it no longer holds, and what to use instead:

- `Workbench`, `Plain`, `Welcome` and their types: draw the page in the surface's own `ui/`, with the kit's `WorkbenchToolbar`, `WorkbenchSpacer`, `WorkbenchSegments`, `WorkbenchPage` and `WorkbenchEmpty` where they fit; `useNarrow` stays too.
- `WorkbenchButton`, `WorkbenchProperties`, `WorkbenchCode`, `WorkbenchInfo`, `WorkbenchPicker`, `WorkbenchMark`, `WorkbenchMeter`, `WorkbenchNotice`, `WorkbenchSection`, `WorkbenchFold`, `WorkbenchSetting`, `WorkbenchList`, `WorkbenchTree`, `WorkbenchSplitter`, `Dismiss`, and the types `WorkbenchAction`, `WorkbenchChoice`, `WorkbenchIcon`, `WorkbenchFacts`, `WorkbenchOption`, `WorkbenchRow`, `WorkbenchGroup`, `WorkbenchNode`: write what you use in the surface's own folder. For a fold, `bunx shadcn@latest add collapsible` in `.baba/`; for a splitter, the kit's `ResizableHandle`; for a picker, the kit's `DropdownMenu`.
- From `babavoss/kit/layouts/menu.tsx`: `MenuItems`, `SearchMenu`, `MenuDropdown`, `MenuTriggers`, `ContextKit`, `DropdownKit`, `menuContent`, `menuRow`, the `Menu` type and `muted`. A menu of actions in a page is the kit's `DropdownMenu`. `MenuItem`, `filtered`, `matches` and `quietScroll` stay.
- From `babavoss/kit/layouts/parts.tsx`: `SearchField` and the class constants `muted`, `ring`, `iconButton` and `bar`.
- `Command…`: `bunx shadcn@latest add command` in `.baba/`. `Sheet`, `SheetContent`, `SheetTitle`: `bunx shadcn@latest add sheet`.
- `Toasts`, `TOAST_MS`, `ToastItem`: `useShell().toast(text, at?)`, a bubble beside the tab.
- The conversation set, `Thread…`, `useThreadDetail`, `Composer`, `ComposerCompletion`, `Message…`, `Bubble…`, `MessageScroller…`, `useMessageScroller`, `Trace…`, `Marker…`, `CodeBlock…`, `InputGroup…`, `Collapsible…`: it is the lab's own now. Copy what you use from this repository's `.baba/surfaces/lab/ui/components/` into the surface's own `ui/`, or add shadcn's own with its CLI. A copied message scroller needs `bun add @shadcn/react` in `.baba/`.
- The files `babavoss/kit/components/{command,sheet,toast,thread,composer,bubble,message,message-scroller,trace,marker,code-block,collapsible,input-group}.tsx`, `babavoss/kit/layouts/{workbench,plain,welcome}.tsx` and `babavoss/kit/layouts/arrange.ts` are gone.
- `cmdk` and `@shadcn/react` are no longer the package's dependencies: a project that imports either adds it to `.baba/`.
- The `.markdown-body` styles are gone from the kit's CSS: a page that renders markdown with that class styles it itself.

To adapt: run `bun check` in `.baba/`; each import it cannot find is in the list above.

## 0.64.1

- A tab's close, offered at `/`, names what runs in the tab beside its number: "close tab 3, Queue; its state is dropped". Home's menu, drawn from it, tells several tabs apart. The command is unchanged: `close n=3`.
- docs/DESIGN.md says the rail and a tab's drawer, as built in 0.61.0.

Nothing to adapt in a project's surfaces.

## 0.64.0

- Home tells the person when the session's hooks are not heard, never heard or heard and gone quiet: a bubble beside the mark, kept in home's thread, a dot on the mark, and a line pinned in home's drawer that says what to do. The dot and the line clear when a hook is heard again. It begins when the runtime tells the agent its one line of the silence, never from a timer of the page's.
- The runtime's turn carries `unheard: { ever, since }` while that lasts, and the session's `hooks.json` keeps `since`. What the agent is told is unchanged. Nothing to adapt.

## 0.63.0

- An agent run non-interactively through an adapter gets baba's hooks. Claude Code's run loads the project's plugin by `--plugin-dir`: a plugin in `.claude/skills` runs its hooks only in a folder trusted in the home, and a `-p` run does not count as trust, so the skill loaded and no hook ran. The plugin's manifest says `"skills": []`, so its `SKILL.md` stays one skill.
- Codex's adapter has a run face: `codex exec`, a process a turn, the later ones resuming the thread, with `--trust` and `--dangerously-bypass-hook-trust` for that run alone, the person's login linked into the run's home and never copied. What a hook added is read from Codex's session file, whose format is not documented.
- A run's stream carries `hook` for a hook that ran and added nothing.
- In this repository a lab run lists the hooks it heard, and says "no hook heard" on its timeline and its page when there were none. The lab still starts Claude Code only.
- Nothing to adapt in a project's surfaces.

## 0.62.0

- `baba init`, `provision` and `start` say in one line when Claude Code's managed settings keep baba's plugin or its hook from running, naming the settings file and what to do: `strictPluginOnlyCustomization`, a `strictKnownMarketplaces` without `{ "source": "skills-dir" }`, `blockedMarketplaces` naming it, `enabledPlugins` turning `baba@skills-dir` off, `disableAllHooks`, or `allowManagedHooksOnly`. Settings given from the claude.ai console and the Windows registry are not read. An adapter may say the same of its harness by an optional `blocked()`.
- "This session's hooks are not being heard" is no longer said because of runs made in the session's name from elsewhere, another session's agent using `--session` or a script: only the session's own agent's runs count. The client is version 14 and replaces installed copies.
- After a resume followed at once by a compaction, baba's short words and the present are given once, not again at each start with nothing heard between.
- Nothing to adapt in a project's surfaces.

## 0.61.1

- In this repository the queue's map is replaced by Narratives: a list of the narratives and a page for each with its issues as an outline of what came out of what, links to other narratives said in words. The agent reads it at `/queue/narratives`, `/queue/narratives/ID` and `/queue/narratives/ID/open`; `/queue/map` is gone. The package is unchanged. Nothing to adapt.

## 0.61.0

- Breaking: the strip, the activity button and its drawer, toasts, the tab's dropdown menu and home's palette are gone. The tabs stand on a rail at a side of the page the person chooses, left, right, top or bottom, and every tab, home included, has a drawer: its menu at the head, drawn from its surface's views as before, over its activity as a thread, newest at the foot. A click shows a tab; a click on the tab shown, a right click, the menu key or the shortcut opens its drawer.
- Breaking: the `home` shortcut is `drawer`, mod+p by default: it opens and closes the shown tab's drawer. A person's own `home` binding carries over to it. The `menu` command is gone; shift+F10 and the menu key still open the drawer of a focused tab.
- Breaking: when a tab closes its activity entries go with it; home's thread keeps the line that it closed. An entry of `/activity` no longer gives `title`. `show` at `/` is offered to the agent alone.
- Breaking, for code that imported the shell's page: `babavoss/shell/ui/home.tsx`, `notifications.tsx`, `activity.tsx`, `channels.ts` and `strip.ts` are gone; there are `rail.ts` and `rail.tsx`, `thread.ts`, `drawer.tsx` and `feed.ts`, and `TabMenu` is `useTabMenu`. A surface that used `useShell().toast` needs no change: it shows a bubble beside the tab.
- A notice appears as a bubble beside the tab it is in, beside the mark where it is in none, for three seconds; hovering keeps it and a click opens that tab's drawer. Opening a drawer marks its tab's notices seen.
- Home is a desktop, an icon a surface. A project draws its own with `.baba/home.tsx`: its default export, given `HomeProps` from `babavoss/shell/ui/index.tsx`, the title, the surfaces each with a way to open one, the open tabs each with a way to go there, and what home's foot says. See `skill/making-surfaces.md`.
- The person's settings have `appearance.rail: { side, from, drawer }`: where the rail stands, the end it starts from at a side, and the side a drawer opens at under a rail along the top or bottom; left, bottom and left by default, and a file from before reads so. The settings surface sets it by one quiet action, `rail`, and its page has the mark's animation under Appearance.
- What a surface's people were told of "the strip" or "notifications" should speak of the rail and a tab's drawer. An action's description shown as a menu's entry starts with a capital.

## 0.60.0

- The mark is drawn exactly: its eyes are two round patches of one size on a sphere, seen by a camera three and a half of its radii away, and each is the true outline of its edge as that camera sees it. Near the middle an eye is large; towards the limb it is smaller and, faster, narrower; over the camera's horizon it is cut by the sphere's own outline, and behind it is gone. The ellipse squashed by one rule and shrunk by a lens is gone.
- Breaking, for code that drew the mark itself: `framework/shell/ui/gaze.ts` no longer has `drawn`, `EYES`, `Eye`, `Drawn`, `TURNED` or the old `SPHERE`. It has `SPHERE`, a `Sphere` of `camera`, `radius`, `eye`, `apart` and `turned`; `SIDES`; `outline(side, gaze, sphere?)`, an eye as an SVG path; `edgeOf`, its points and whether it is cut; `centreOf` and `seen`. `Logo` and `Eyes` are as they were. The moves turn the head a fifth further. Nothing to adapt in a project that only uses the shell.
- This repository's Design Guide tunes the sphere at `/guide/mark/sphere`: its numbers on sliders beside the shell's mark, through each move, and following the pointer.

## 0.59.4

- The exact sphere tried in this repository's Design Guide starts from the numbers the person chose. Nothing to adapt.

## 0.59.3

- This repository's Design Guide has a pad at `/guide/mark/sphere` where the exact sphere and the shell's mark both look where the pointer is, so any pose can be held and looked at with no move played. Nothing to adapt.

## 0.59.2

- This repository's Design Guide tries the mark as an exact sphere at `/guide/mark/sphere`: two round patches of one size seen by a close camera, each drawn as the true outline of its edge and cut by the sphere's horizon, beside the shell's mark, with the camera's distance, the sphere's and the eyes' size, their spacing and the resting turn on sliders. The shell's mark is unchanged. Nothing to adapt.

## 0.59.1

- The mark's lens is one smooth curve: an eye that turns away from the middle shrinks all the way to nothing at the sphere's edge as it narrows. It used to stop at a least size a third of the way round and go on narrowing, a sliver of fixed height. At rest the eyes are as they were. Nothing to adapt.

## 0.59.0

- A caller may name a call: the request header `babavoss-call-id`, `CALL_ID_HEADER`, which `serviceClient` can send. The name is on the call, `Call.id`, and the shell's activity keeps it on the entry, given as `id` at `/activity`, so whoever made a call can tell its entry from another's made at the same moment. Nothing to adapt.
- `Harness.release` is said as it is: it leaves the transcripts to whoever made the home.
- In this repository the lab reads a run cleared at its start as cleared, with nothing to close; tells its own act from the person's click by the call's name, not by time; and answers its timeline empty when no run is shown. Two specs that failed on a busy machine wait for what they test.

## 0.58.1

- This repository's Design Document plays dependably: a play always ends, played or failed with its reason; a full play takes 3 seconds where it took 13, a scenario's pause passing on a clock the demo reads; a play removes its directory and its demo runtime on every way out, and the next one sweeps what a killed one left; the strip tells a hook that ran and said nothing, `0 tok`, from no hook, `—`; and the preview puts in front the tab the shell's page would, home until the person moves. The package is unchanged. Nothing to adapt.

## 0.58.0

- A call's value may be a file: `name=@PATH`, where PATH begins `/`, `./`, `../` or `~/`, is read from that file, and refused where there is none; it used to be sent as that text. `name=@-` reads standard input as before, and is how text that looks like such a path is given. Other text that begins with `@` is sent as written. The client is version 13 and replaces installed copies.
- In a story, `world.idle()` no longer waits for a session command, which never ends, only for work that does: a spec that waited by a timer for a surface with a store can call `idle()`.
- In this repository the queue shows a tab just opened as reading, not as empty; begins again when the session's `work.json` is removed; and groups its archive by narrative, newest first, saying so when nothing is done. Nothing to adapt.

## 0.57.0

- The root's title is the project's: an optional `title` in `.baba/baba.config.ts`, else the name of the project's directory, where it was the word "baba". It is home's heading, the page's title and the `title` the agent is told at `/`. The root reads it as it starts. A spec that matched `title: "baba"` must match the directory's name, or the project sets `title`.
- A tab not shown is dotted for an ask at any depth of its surface, not only at its top or where it was last shown: at `/` the person's row of each tab carries `asks`, how many are offered anywhere in it. The agent's `/` has no such fact.
- The activity names each channel for one tab: a closed tab keeps the title it had across a reload, a row of `/activity` giving it as `title`, and channels that would share a name add their tab's address, "Queue · /tabs/3".
- A tab's menu no longer reads a place above its route that no view names, so the browser's console is not told of a 404 each time.
- Home's foot says that Enter with the command key opens another tab while the chosen line is an open tab; the alert for a place the agent points to wraps a long path beside its buttons.
- In the framework's code `shell()` takes `title` as its fifth parameter and `activityView` takes `{ at, title }` where it took a function. Nothing else to adapt.

## 0.56.0

- Breaking: an ask inside a list is kept from the agent, as one that is an object's property always was; it used to reach the agent as an ordinary action it could call. A surface that relied on the agent calling such an action must offer it as an ordinary one.
- Breaking: `laterRelease` is gone from `babavoss/core/update.ts`. `latestRelease` gives the latest release whatever runs, and `running()` the package's version as it is now; the runtime's `latest` option gives the latest release, unfiltered. A later release is told against the version running, so a root whose package was updated under it no longer offers the release it runs.
- A surface broken by importing a file that does not exist comes back by itself once the file is made, where the file is under `surfaces/`. Nothing to adapt.

## 0.55.0

- The mark is redrawn: two eyes of one size on the sphere, under a lens that stays at its middle. The head rests turned to the right, so at rest the left eye, near the middle, is whole and round and the right one smaller and narrower; as the head turns, an eye grows towards the middle and shrinks towards the edge. The two circles of unequal size are gone.
- While the agent works the head may also spin once round, a move named spin.
- A page that lost its runtime dims the eyes and has them look slowly from one side to the other. The red eye and the eye going round it are gone, with `orbiting` and `ORBIT_MS`; `Logo` and `Eyes` no longer take `pair` or `lostAs`, an eye no `lens`, `yaw` or `lid`. Nothing to adapt in a project.

## 0.54.3

- An eye of the mark has no `dx`: a lens stays at the mark's middle, and a face that rests turned rests its eyes to one side of it. Only this repository's Design Guide used it. Nothing to adapt.

## 0.54.2

- The mark's eye model, for variants being tried in this repository's Design Guide: an eye's `lens` now draws it as a patch of the sphere as seen, whole at the middle and smaller and narrower towards the edge, with `yaw`, a turn the face rests at, and `dx`; a gaze may say `lid`, how open the eyes are; and `Logo` and `Eyes` take `lostAs`, how a lost runtime is said: "orbit", as now and by default, or "doze", "search" or "pulse". The shell's mark is unchanged. Nothing to adapt.

## 0.54.1

- The preset claude is named clay, "Clay": `theme=clay`, `presetOf("clay")`. A settings file that says claude reads as clay; a call or code that names the preset must say clay.
- An eye of the mark may have a `lens`: it grows as a turn brings it to the sphere's middle and shrinks towards the edge. The brand's eyes have none and the shell's mark is unchanged; this repository's Design Guide tries it at `/guide/mark/variants`, beside the brand's.

## 0.54.0

- Breaking: the kit's palettes are generated. A theme is three numbers, `{ hue, tint, vivid }`: a hue from 0 to 360, how strongly the greys are tinted toward it and how vivid the accent is, each from 0 to 100. Every colour token is derived from them in CSS, over lightness fixed per mode, so text keeps its contrast at any hue; `framework/kit/theme.ts` is the source and `theme.css` is written from it. The token names are unchanged, so a component that reads them, shadcn's among them, follows the theme as before.
- Breaking: the root's `data-theme` no longer selects a palette and `:root[data-theme="claude"]` rules are gone: the colours come from `--theme-hue`, `--theme-tint` and `--theme-vivid`. A surface's stylesheet that keyed on `data-theme` must stop. Any element with `data-theme` and those three variables takes that theme's tokens, in its own mode where it has the class `dark` or `light`.
- The presets are neutral, claude, slate, sand, moss, ocean and plum, a row each in `PRESETS`; "dynamic" is a theme whose numbers are the person's. The generated claude keeps its accent; its light ground is white where it was cream, and its dark ground is darker. Light `success`, `warning` and the thread's context colour are a little darker, and `chart-1` to `chart-5` are a ramp of the accent: greys under neutral.
- The person's settings: `appearance` is `{ mode, same, themes: { light, dark } }`, a theme a preset's id or `{ hue, tint, vivid }`; with `same`, the default, `themes.light` is both modes'. A file from before reads as it was. The settings surface's actions: `theme mode=both|light|dark theme=PRESET|dynamic`, `dynamic mode= hue= tint= vivid=`, and `same on=`; `mode=both` is for modes that are the same, `light` and `dark` for distinct ones.
- `useShell().appearance` is `{ mode, theme, numbers }`: `theme` a preset's id or "dynamic", `numbers` the theme's three numbers, current while a dynamic theme is dragged.
- The kit has `ThemePicker` (`babavoss/kit/components/theme-picker.tsx`): `value`, `onChange` on every move, `onCommit` on release; and exports `PRESETS`, `presetOf`, `derive` and `varsOf`.

## 0.53.2

- The mark takes the two eyes it draws and moves: `pair` on `Logo` and `Eyes`, and as `orbiting`'s third argument, the brand's `EYES` by default, so a variant of the mark can be tried. This repository's Design Guide shows such variants at `/guide/mark/variants`, eyes of one size among them. The mark in the shell is unchanged. Nothing to adapt.

## 0.53.1

- This repository's Design Document surface opens on a scenario picker, and a scenario is two screens of one frame over a strip of its steps: the person's page after the chosen step, and what the agent was given at it. The scenario and the step are the tab's route, `/design/scenarios/NAME/N`. Each scenario's row at `/design` carries `about` as detail. The package is unchanged. Nothing to adapt.

## 0.53.0

- The shell's page exports the parts of it that only show: `ActivityButton` and `ActivityLevels` (notifications.tsx), `RefusedAlert` and `PointedAlert` (connection.tsx), `TabBroken`, `TabFailed` and `TabNoPage` (tabs.tsx), `RefusedLine` (actions.tsx). `TabMenu` takes an optional door, and a tab's own controls are one function, `controlsOf` in commands.ts. The mark takes an optional named move, `MOVES` in gaze.ts, and repeats it. The shell looks and behaves as before. Nothing to adapt.
- This repository's `.baba/` has a surface `guide`, the Design Guide: the mark in each state, the kit's tokens, components and layouts, and the shell's elements, each drawn by the real component. Its spec fails when a file of `framework/kit/components` or `framework/kit/layouts` has no specimen.

## 0.52.0

- A session's runtime knows which harness its agent runs in: a hook names its adapter with what it tells of the turn, in the header `babavoss-harness`, and the runtime keeps the one last heard beside the session's state. The page is given it in the turn, as `harness`, and home's foot says it after the session: Claude Code, Codex, or an adapter's own name. A session whose hooks were never heard has none. `hookContext(event, baba, harness)` takes the adapter's name as its third argument. Nothing to adapt in a project.

## 0.51.4

- An open tab's line in home's list carries its mark on its icon, as its pill in the strip does: broken, waiting on the person, or needing the agent. The words beside its name are gone, what it needs and "previous" alike; hovering the icon says them. Nothing to adapt.

## 0.51.3

- A line of home's list ends with its action alone, without the Enter sign, and a surface with no tab open says "Open in new tab". Nothing to adapt.

## 0.51.2

- Each line of home's list says at its end what Enter does on it, "Go to tab" or "Open", the same whether it is the chosen line or not; it no longer says what kind of thing the line is, and home's foot no longer repeats the chosen line's action. Enter with the command key still opens another tab of an open tab's surface. Nothing to adapt.

## 0.51.1

- Home no longer offers a command that ends the person's move, "End my move" or "Copy the message that ends my move": the person writes to the agent themselves. What they did on the page still waits for its next turn and is counted on the activity's button. Nothing to adapt.

## 0.51.0

- The appearance's mode "system" follows the machine the runtime is on, where the runtime can tell its mode, and the browser's `prefers-color-scheme` only where it cannot: an embedded browser can report light on a dark machine. The page is served with the machine's mode, so its first frame is right, and a page shown in system mode asks again every five seconds. Today the runtime can tell on macOS, from `AppleInterfaceStyle`; elsewhere nothing changes. `BABAVOSS_SYSTEM_MODE=browser` in the runtime's environment leaves the answer to the browser.
- How a machine is asked is an adapter, `framework/shell/settings/src/system/`: one file per operating system with `name`, `fits(platform)` and `read()`, named in `ADAPTERS` in its `index.ts`. Nothing to adapt in a project.

## 0.50.3

- The activity's button in the strip shows a log's lines in place of a stack. Nothing to adapt.

## 0.50.2

- The tab shortcuts' defaults are swapped: `mod+j` goes to the previous tab, the one to the left, and `mod+k` to the next, to the right. A person who bound their own keys keeps them. Nothing to adapt.

## 0.50.1

- A tab's menu opens from three dots that take the icon's place only while the pointer is on the icon, no longer from a caret shown wherever the tab is hovered. A click on the icon opens the menu; a click on the rest of the tab selects it, and a right click anywhere on it still opens the menu. Nothing to adapt.

## 0.50.0

- A session's runtime no longer stays alive and deaf after changed code is loaded. After a failed hot reload, a file gone for a moment in a checkout or code that does not parse, bun stops waking the process for its timers, and a runtime restarting for the framework's changed code then waited for ever with its port closed. A runtime now gives way to a fresh process once bun has said a reload failed in it. Its close is bounded by the clock, and after every load in place it checks that its door still answers; where it does not, it ends and a fresh runtime takes the state. Nothing to adapt.
- A command whose runtime is alive but refuses connections for longer than a close takes ends that process, only if it is this session's runtime, starts a fresh one with the state kept, and says so in one line. The client is version 12 and replaces installed copies.

## 0.49.0

- A surface's page may use any React library: `bun add NAME` in `.baba/` and import it. The page always has one React, the framework's, whatever a library or the install brings, so "Invalid hook call … more than one copy of React" no longer happens.
- `.baba/` is ready for shadcn: `bunx shadcn@latest add NAME` in `.baba/` writes the component to `components/ui/`, shared by every surface and imported as `@/components/ui/NAME`. It reads the shell's tokens, so it follows the palette and the mode. `baba init` writes `components.json` and the `@/` alias in `tsconfig.json`; provisioning adds both to an existing `.baba/` where they are missing. Commit them.
- Tailwind scans the whole of `.baba/` except `node_modules`, so the project's own components are styled. A `@source` line in a surface's `ui/styles.css` now works, its path from that file, for a package whose classes must be generated.
- `useShell()` from `babavoss/shell/ui/index.tsx` gives a page the shell's services by convention: `toast(text, at?)`, a toast from the tab that is not kept and not told to the agent; `open(surface)`; `go(at)`; and `appearance`, `{ mode, theme }`. A surface's notices from `update` remain how both sides are told what happened.
- The kit's theme defines shadcn's `sidebar-*` tokens from each palette.
- Nothing to adapt.

## 0.48.0

- What the agent is told is cut to what it needs. A quiet action, `action({ quiet: true })`, or an update returning `quiet: true`, is the page's own bookkeeping, told to the agent in no way and kept out of the activity; the shell's seen and looked and every settings change are quiet. A change no one made, as changed code or a restored state makes, is not told. A notice stands for the changes of the update that gave it; a need of the agent's is told all the same. A tab the agent neither read nor called in this turn or the last, and that does not need it, is one line at a boundary.
- `detail(value)` from `babavoss/core/index.ts` marks a fact or a row as detail: read whole at the tab's path and by the page, counted in one line in the present at `/`. Mark finished rows and counters with it.
- Breaking for specs that match tellings: a tab opened is one line, `+ PATH "TITLE", actions: a, b; read PATH`; an action offered or withdrawn reads `+ action NAME` and `- action NAME`, also in a story's `told()`; a reorder reads `PATH moved up` and never `order now …`. A path names one fact of the view above it, as `/queue/issues`.

## 0.47.0

- Kit: `DropdownMenu` and its parts, `Badge`, `Marker`, an inline line or labelled separator in a conversation, and `ResizablePanelGroup`, `ResizablePanel` and `ResizableHandle`, from shadcn, in the type scale. `ThreadStep` takes `onOpenChange` and `ThreadSteps` takes `initial`, so a page can keep the open step in its route. The kit's class merger keeps a type-scale size, `text-meta` and the others, beside a text colour; it used to drop it, so some small labels in messages, the composer and the shell were the wrong size. Nothing to adapt.
- In this repository the lab shows a run as a conversation: bubbles for what is said, folded steps for what entered the context between, a divider per turn, a header for the run's lifecycle and the runs kept, and a composer that picks the model and starts a run from its first message.

## 0.46.0

- Breaking: a tab stands at its surface's name. The tab opened while no other tab of its surface holds the name is `/NAME` until it closes, so `/queue/issues/42` survives the tab being closed and opened again; a second tab of a surface is `/tabs/N`, and `/tabs/N` still reaches any tab. Reads, calls, `show at=` and the page's URLs take either; every path the shell gives, tab rows, `at` facts, notices, needs, `pointed` and activity, is said by the address. At `/` a tab's heading is `/queue "Queue" (tab 10)`, and a second one `/tabs/11 queue "Queue"`. A spec matching `/tabs/1 NAME "Title"`, `at: "/tabs/1…"` or `NAME /tabs/1` in what the agent is told now matches `/NAME "Title" (tab 1)`, `at: "/NAME…"` and `/NAME`.
- A path into a tab that is closed, or into a surface with no tab open, is answered with what happened and where to go, `/tabs/3, the queue tab 3, was closed by the person; queue is now at /queue (tab 10)`, instead of `nothing at`. A surface may say the same for its own paths with the optional `absent(model, path)`.
- Breaking: `tabs` and `activity` are reserved names, like `baba` and `settings`. Rename a project surface called either.

## 0.45.0

- A session resumed, forked or compacted is given a short reminder of baba's words (`skill/reminder.md`, also in the plugin) and then the whole present, instead of the whole words again. A new or cleared session still gets them whole.
- The first answer names the page and the command, and no longer says where `bv` and `baba` were put or repeats the skill's help.
- A command's answer says once when this session's hooks have gone quiet, or never spoke, and calls alone no longer keep the page's turn reading as working.
- While changed surface code loads, reads and calls are held, up to about 40s, and answered by the new code. A call the old code took as it stopped is given to the new one. The agent is told of a reload only when work was cut or the new code did not start.
- A call whose answer was lost says its outcome is unknown: read before retrying.
- The client is version 11 and replaces installed copies.

## 0.44.1

- Home is one list with each thing once, and no headings: the open tabs, the surfaces with no tab open, then the shell's commands. A line names the thing and says what kind it is; the chosen line and the foot say what Enter does on it, Go to tab, Open or Run. Enter with the command key opens another tab of an open tab's surface. Nothing to adapt.

## 0.44.0

- The activity is gathered into channels, one a tab, as a messaging app lists its conversations. A channel shows its surface's icon, its name and when it last said something, then a preview of that, or what the tab needs of the person. Channels go newest first, and a tab that needs the person is pinned above. The shell's own opening and closing of tabs is one more channel, named after the root. A closed tab's channel stays, marked closed. Choosing a channel shows its history, newest first, grouped by when, each entry opening to its whole. Escape, Backspace or the left arrow go back, and Go to tab brings the tab forward. Notices · All stays, and Needs you is gone, since a need is shown on its channel. The agent sees next is one folded item at the top that opens into the person's waiting calls. Nothing to adapt.
- Seeing is per channel: opening the activity no longer sees everything. Opening a channel sees its notices, which stay dotted until it is left. Mark all seen sees them all, and clicking a toast opens the activity on its channel. For the person, `/activity/notices` also gives `fresh`, the numbers of the notices not yet seen. Every row of `/activity` gives `tab`, the tab it was in, even once that tab is closed; the shell's own opening, closing and showing of tabs has none. Nothing to adapt.

## 0.43.8

- A submenu stands a little off its parent, by the gap a tab's menu keeps from the strip, and no longer over it. Nothing to adapt.

## 0.43.7

- A tab's menu is an ordinary one again, rounded and lined all round, standing a little under the strip. A submenu opens over its parent's edge, covering the arrow it grew from, its first entry level with the entry it grew from. Nothing to adapt.

## 0.43.6

- The activity's button is a stack, and carries the count of the person's changes that wait for the agent's next turn, which the mark no longer does. The activity opens on them, under The agent sees next: what the agent is told with the person's next message. Nothing to adapt.

## 0.43.5

- A tab's menu hangs from the same spot however it is opened: the caret's button keeps its place and size, and only the caret in it grows into view. It used to hang a few pixels high and to the right when opened before the caret had grown. Nothing to adapt.

## 0.43.4

- A tab's menu has no line along its top and starts on the pixel under the strip's lower border, which is its top edge. Nothing to adapt.

## 0.43.3

- A page that lost its runtime shows it in the mark alone: the larger eye comes to the centre and turns red, the smaller goes round it, and hovering the mark says Reconnecting. The bubble under the mark is gone. Nothing to adapt.

## 0.43.2

- Home lists a surface by its name alone. Its description, written for the agent to choose it by, still finds it in the search and is told on hover. Nothing to adapt.

## 0.43.1

- A menu that is longer than its room scrolls up and down with no bar to show for it, the search being the way through it, and never sideways: every entry is cut at the menu's edge. The kit exports `quietScroll` for a list that scrolls so. Nothing to adapt.
- In this repository the queue switches between its list and its map from a toolbar of icons floating at the page's foot.

## 0.43.0

- A refresh is drawn whole in its first frame: the root's door serves the page with an island of JSON, `<script type="application/json" id="babavoss-boot">`, holding the stream's version, the turn and the views the root names for the page's path (`RootDefinition.boot`); the shell names `/`, the notices and the shown tab's views at its `/` and route. Nothing says connecting on a normal load, and the shell's alerts stand over the content without moving it.
- A tab's page is shown once its first `useLive` reads have answered, dependent ones too, on its quiet ground meanwhile; a new path keeps the old view until its own lands, and a change replaces views in place. Each tab keeps one cache of its views, for its page and its menu. Nothing to adapt, but a page should draw no loading state of its own: an empty state it draws is now always true.
- While the runtime is out of reach a page keeps the views it read, with no error; `useLive`'s `error` is for a path that refuses or is not there.

## 0.42.2

- A page whose runtime is gone stays as it is, reconnecting, and loads again only once its address answers; it used to load into the browser's own error page. Nothing to adapt.

## 0.42.1

- A page that lost its runtime says so in a small bubble under the mark, Reconnecting, and the mark's eyes shut until it is back; the bar under the strip is gone, and a page still loading shows neither. The dot on a tab stands still while its icon gives way to the caret. Nothing to adapt.

## 0.42.0

- Breaking: ⌘P or Ctrl+P goes home and back; ⌘K no longer does. ⌘J and ⌘K go to the next and previous tab, home first, wrapping round. They work anywhere on the page but in a text field, so a page should not bind them itself.
- Breaking: home is the shell's own page: the surfaces to open, the tabs to switch to, and the shell's commands. A surface's actions and places are only in its tab's menu. Check that nothing tells the person to find them on home.
- Settings is a surface that comes with the shell, listed as `settings`. It holds the appearance, the shortcuts (`bind command= keys=`, `reset command=NAME|all`) and whether the mark animates while the agent works (`animate on=`). They are the person's, kept in `~/.babavoss/settings.json` (`BABAVOSS_SETTINGS` names another file), the same in every session and project. A browser's earlier appearance cookie is taken in once.
- Breaking: `settings` is a reserved name, like `baba`. Rename a project surface called `settings`.

## 0.41.0

- The notifications are an activity log: one line an entry, who as a small mark, what, its place as a quiet token, how long ago, grouped Now, Earlier today, Yesterday, then by date, with what needs the person pinned above under Needs you. Hierarchy is carried by type and colour alone: what was new when the log opened stays in the foreground with a dot until it closes. It opens on Notices; All adds a line for every call; Mark all seen clears what is new. The bell carries one dot. While the log is open no toast is shown: a toast on screen leaves into it and a notice heard comes in as its newest line. Toasts are one line. Nothing to adapt.
- Kit: `ToastItem.title` is optional, and a toast takes `mark`; `Toasts` takes `away` to send every toast away at once. The `Sheet` sets the frame's body size on its content. Nothing to adapt.

## 0.40.2

- A tab's menu's search also finds an entry by its way in the menu: "go" finds every place, Go being where they are listed, and a word of where an action is offered finds it. What meets the query by its label comes first, then by its way, then by its path or description; among equals what waits on the person. A place found says Go beside it. Nothing to adapt.

## 0.40.1

- In a menu the mark of what waits on the person stands at an entry's right, so a menu keeps no room at its left for it. Nothing to adapt.

## 0.40.0

- `sessionDir()` from `babavoss/core/state/session-dir.ts` gives a surface's command the session's own directory under the project's `.babavoss/`, where a surface may keep what belongs to the session and not to a tab; it gives nothing outside a runtime. Nothing to adapt.
- In this repository the queue and the map are one surface, the session's work seen as a list and as a map, kept in the session's directory and shared by its tabs.

## 0.39.5

- A tab's menu hangs from the strip: its top is square and on the strip's lower border. It opens from a caret that takes the tab's icon's place and turns over as it opens, and from a right click anywhere on the tab. The surface's own actions stand in it without the surface's title, which the tab has. `MenuDropdown` in the kit takes `sideOffset`, `alignOffset` and `className`. Nothing to adapt.

## 0.39.4

- A tab under the keyboard's focus has no ring: it reads as one hovered, with its ground and its dots. Nothing to adapt.

## 0.39.3

- A menu keeps room at its left only where it has something to put there, a mark of what waits on the person or a tick; without one its entries start at its edge. The kit's `menuItem` class is now `menuRow`, without the padding. Nothing else to adapt.

## 0.39.2

- A working agent unheard by the hooks for 90 seconds, with no call of its own under way, reads as unknown; it was five minutes. So a turn whose end the hooks missed stops showing as work soon. The mark's eyes settle to rest from wherever they were. Nothing to adapt.

## 0.39.1

- The mark's ground changes at once, as a tab's does. Nothing to adapt.

## 0.39.0

Harnesses are set up by adapters, and `.baba/baba.config.ts` chooses them.

- Breaking: Claude Code is made aware by a project plugin: `.claude/skills/baba` is a link to `node_modules/babavoss/plugin/claude`, which holds the skill and the hook. Provisioning removes babavoss's hooks from `.claude/settings.json` and replaces the old skill folder; reinstall in `.baba/` and commit the link. A folder of your own named `.claude/skills/baba` stops provisioning.
- Breaking: `baba hook` takes the harness, `baba hook claude` or `baba hook codex`, defaulting to `claude`. `provision()` is async and answers `{ written, withdrawn, said }`. `provisionHooks`, `SKILL_FOLDERS`, `HOOK_EVENTS`, `HookInput` and `hookOutput` are gone from core. `hookContext` takes a `HookEvent`.
- Codex gets the hook in `.codex/hooks.json`, among your own hooks; Codex asks you to review it once with `/hooks`.
- Optional `.baba/baba.config.ts`: `config({ harnesses: { claude: { enable, events }, codex: { enable, events, network } } })` from `babavoss/core/config.ts`. `enable: false` withdraws at the next provisioning; `events` is read as the hook runs. A config that does not load stops provisioning and keeps the hooks silent, and `baba start` says so.
- The Claude run face trusts the session's project, and a worktree's main checkout, in its own home, so the plugin loads in lab runs.
- The mark has a dim ground while the agent works.

## 0.38.1

- The mark's eyes sit on an invisible sphere, the circle of home's tab: while the agent works the face looks about as one that thinks, down, aside, across, narrowing to focus, each turn eased and in no fixed order, an eye narrowing as it nears the sphere's edge. Frames run only while the eyes turn, and not on a page that is not shown. Nothing to adapt.

## 0.38.0

- The bar above every tab is gone; a page fills its tab under the strip. Each tab in the strip carries its surface's menu behind dots that replace its icon on hover or focus, and on a right click or Shift+F10. The menu holds a search of the tree's actions and places, the actions at `/` under the surface's `title`, the current place's actions under its name, `Go`, and the shell's Close tab, Close other tabs, Copy link and Reload. `menu` facts, `title` or `name` on rows, and drawers work as before. Nothing to adapt, but check that a page does not assume a bar above it.
- What waits on the person carries one dot, on the tab and on every step of the way to it in the menu: an ask, or a notice not yet seen about a place. Give asks and notices an `at` where they belong, so the dot leads there.
- Home is the babavoss mark, which also shows whose move it is: still, looking about while the agent works, and counting the person's changes that wait for its next turn. Home offers to end the person's move. The turn indicator at the strip's right is gone.
- The notifications open as a drawer from the right edge.
- The menu-bar setting and ⌘\ are gone. The kit gains `MenuDropdown`, `SearchMenu`, `DropdownKit` and `Sheet`.

## 0.37.0

- Breaking: the bar above every tab is the shell's alone, made from the surface's views. A menu named by the surface's `title` holds the actions at `/`. Where the route is below `/`, a menu for that place holds its actions, asks first. `Go` lists the places the view names under `at`, by their row's `title` or `name`, and the way back up. `Help` searches the actions and places of the tree below the tab. `useMenus`, `MenuBar`, `MenuHostContext` and `MenuHost` are gone from `babavoss/kit`, and `Plain` and `Workbench` no longer take `label`, `menus` or `viewMenu`. Move every entry a page put in the header into the page's content, a toggle or a button in its own toolbar, as page state; none of it becomes an action of the surface.
- An action with inputs opens a modal: the shell's form, or the page's own drawer, `export const drawers = { NAME: Component }` with `{ handle, path, view, submit, close }` (`DrawerProps` from `babavoss/shell/ui/index.tsx`). `submit` resolves with the refusal reason, which the modal shows while staying open.
- A view may order its actions in the bar with a `menu` fact, `[{ label, actions: [names] }]`. Give it below `/` so it stays out of the present.
- Name each place by a `title` or `name` in its row, so `Go` and `Help` can name it.
- The person can hide the menu bar from home, Settings or ⌘\. Nothing to adapt.

## 0.36.0

- The strip is the page's header, at the top: home's `+`, the tabs newest first, and at its right whose move it is and the notifications. Below it stand a tab's frame and its content. The notifications panel opens downward and toasts come in under the bell. A surface whose page assumed a strip at the bottom should check its layout.
- The `+` is home, the first tab, at `/`. It is the palette filling the page: the asks, actions and menus of the tab shown before it, the surfaces to open, the open tabs and the settings. ⌘K or Ctrl+K goes home from any tab, and back; Escape returns. A surface that does not load is listed there as broken, with its error, and cannot be opened. The popover launcher is gone.
- `Toasts` in the kit takes `from: "top" | "bottom"`, the edge the stack stands at. Nothing else to adapt; what the agent reads is unchanged.

## 0.35.0

- What was heard and not yet told to the agent is kept on disk, so a root that sleeps, reloads or starts again still tells each notice once; more than 20 waiting are told as the newest 20 after `N earlier notices; read /activity/notices`. Nothing to adapt.
- A surface whose code does not load no longer takes the root down: `/` lists it in `surfaces` as `{ name, broken }` with the error and where it is, it cannot be opened, and its open tabs are broken with why and come back with their state when the code loads. `.baba/.root/surfaces.ts` now names each surface as `() => import(…)`; installing in `.baba/` generates it again.
- While the page does not build, the root serves the last page that did, also after its code is loaded again.
- The version a running root tells is read from the package each time, so it is right after a release is taken without a restart.

## 0.34.0

- Claude Code's adapter hands on no account, organisation or user id and no address, in any field or text, the process's stderr included. An adapter for another harness should do the same.
- In this repository's lab, a closed run keeps only its record, `run.json` and the timeline: its project and home, the harness's transcripts among them, are deleted. `/runs` offers `forget id=`, and only the last 20 records are kept. When the lab starts, it clears what a lab that is gone left behind.
- What the person does on the page under test joins the lab's timeline as entries of kind `person`, read from the root's `/activity`. A run's first entry says the lab is left out of the copy.

## 0.33.0

- A handle the person alone may call carries `ask: true` in the view the person reads, and the frame knows an ask from that view alone. `action({ ask: true })` sets it. A surface that offers a person-only handle through its own `view` instead of `action` should pass `ask` as `handle()`'s fifth argument, or the frame shows it as an ordinary action. The agent's views and text are unchanged.
- A story can drive a command that keeps running: `world.send(command, event)` gives one event and leaves the command running, and the actors see and are told between events; `world.end(command)` ends it. Nothing to adapt.
- The kit's components size all text by the type scale, `text-badge`, `text-meta`, `text-body` and `text-large`; some small labels moved by 1px. A surface's page should do the same.
- What the agent reads calls the root of `.baba/` the shell: the skill baba, the hook's lead lines, "In the shell of .baba/: …", "Heard in the shell of .baba/ while you worked:" and "The shell of .baba/ was started…", and `baba`'s usage. A spec that matches those lines must follow. Installing in `.baba/` provisions the skill again.
- In this repository `bun check` and `bun test` cover `.baba/surfaces` too.

## 0.32.0

- The present is told as events on things. Each open tab is one heading, `PATH SURFACE "TITLE"`, with its facts under it and its actions by name. List rows are named by `at`, `n`, `id`, `name` or `key`, so a reorder is one line and a changed row is one line of what changed. `how` is told in a change only by where to read it, long texts are cut with where to read them, and a telling stops at 40 lines. `needs` is a table first at `/`, and each need added, gone or changed is one line. One `open` per surface is printed once as `open surface=NAME`. A read of `/`, by the word or by a program's `root.read("/")`, gives the present whole, and changes are counted from it.
- During work the agent is told only what was heard: notices, and "the person acted on SURFACE PATH" once per tab. The present's changes come with the person's message, at the end of a wait, or whole on a read of `/`. A call answers with its own change and what was heard. A wait ends on a notice or a change to `needs`, not on a fact a surface changed by itself.
- A surface whose change should reach the agent mid-turn should give a notice; a fact alone waits for the boundary. A fact that is not at `/` is in no telling: only a notice or a read reaches it.
- Breaking: `flatten` and `changes` are no longer exported from `babavoss/core/index.ts`; `whole`, `diff` and `tell` are. A story's `told()` uses the new shapes, so a spec matching `issues.0.status: …` now matches `/issues/1: status …`, and `- attention.who` reads `- attention`.

## 0.31.0

- The strip's right has one notifications button: a bell counting the notices others caused that the person has not seen. Its panel opens on Notifications, with a switch to All activity. A toast hides into the button when it passes.
- Activity entries say whether a surface said them: `notice` on the entry, `kind` (`notice` or `call`) at `/activity`, and `/activity/notices` for the notices alone. A call without a notice appears only under All activity, so give a notice where the person should hear of it.
- What the person has seen is kept in the shell's state per session, so a refresh or a page opened later shows the right count. `seen` and `looked` are person-only actions at `/activity/notices`, and the agent is told nothing of them.
- `Toasts` in the kit takes `into`, where a passed toast goes.

## 0.30.0

- The framework has a harness layer, `babavoss/core/harness/index.ts`: a `Harness` interface whose sessions report normalised events, Claude Code's adapter (`claudeCode()`, with the pure `claudeEvents(line)` parser), and `fakeHarness()` for stories. A surface that drives an agent uses it instead of spawning `claude` itself.
- A session the adapter starts has a home of its own, which reaches the person's login through a link, never a copy; the link and the account files the harness writes there are removed when the session's home is released.

## 0.29.0

- The framework's hook is now also provisioned for `Stop`, `StopFailure` and `SessionEnd`. It tells the session's runtime whose move it is, adds no context at those events and never blocks stopping. Installing in `.baba/` provisions it again.
- The shell's strip shows whose move it is: the agent working, idle, or unknown. When the agent is idle it shows how many of the person's changes wait for its next message, with a button that copies a message to send. A surface should drop any busy indicator or end-of-move button of its own.
- The door has `POST /_/turn` and a `turn` event on the page's stream; a page that counts stream events now receives `turn` after `change` when it connects. Nothing about the turn is in the present.

## 0.28.0

- The shell keeps the session's activity: every notice, every call into a tab that gave none (as its handle and arguments), and every tab opened, closed or shown. The agent reads it at `/activity`, named at `/` by `activity: { at: "/activity" }`, and is never told it. The person sees it in a panel at the strip's right. A surface that wants a meaningful line there instead of the mechanical one gives a notice.
- A call carries `t`, the time it was admitted, in ms since the epoch. An update that keeps time reads it there, never from a clock. Nothing to adapt.

## 0.27.0

- A surface no longer says who it waits on as free text (`waiting: "the person, to …"`). It says `attention: { who: "person" | "agent", why }` at `/`, or a list of them; replace each `waiting` fact with it, and drop `waiting` where nobody is needed.
- What `update` returns may now carry `notices`, short lines on what just happened, beside `model` and `commands`. Add one where a call or a command's event finishes something the other side should hear of, and assert them in specs with `agent.noticed()` / `person.noticed()`.
- The present now says first, under `needs`, which tabs need the person or the agent and why; `attention` is no longer among that tab's facts at `/`. Answers and hooks tell what was noticed since the last answer, once, under `notices:`, before what changed. A notice ends a `wait`. What only the agent's own call noticed is not told back to it.
- On the page a tab that needs the person is marked in the strip, a notice is a toast that goes to where it happened, a broken tab is marked, and the launcher says when a later babavoss is out.
- `Running` has a new `notices(fn)`. Anything that implements `Running` by hand must add it.

## 0.26.0

- The shell now frames every tab: the title, the page's menus, an Actions menu with the actions the surface offers at the tab's route and at `/`, and the asks on the right. ⌘K offers all of them first.
- A surface's `ui/index.tsx` should return its content alone: remove the `<Plain label="…">` wrapper, which only drew a bar. Give the page's own commands with `useMenus([{ id, label, items }])` from `babavoss/kit/index.ts`.
- `Plain`, `Workbench` and `MenuBar` still work; inside the shell their menus move into the frame. Keep a layout only for what it adds inside the content.
- Handle names and descriptions now also label buttons and menu items the person sees; name them for both readers.

## 0.25.0

- The shell offers `show at=PATH` at `/` while a tab is open: the person's page brings that tab to the front and opens that route. While the person is writing in a field, or acted on the page in the last few seconds, the page offers the place to click to instead. `/` carries `pointed`, the place last shown and its count.
- A place is a path the surface has a view for, so give each thing its own path (`/issues/:n`), name it under `at` in rows, and keep the page's selection in `useTab().route` with `navigate`, so a refresh, a link and the agent's pointing land on it.

## 0.24.0

- The shell is now the root surface of `.baba/`, and there is no picker tab. At `/`, `utils` is now `surfaces`, each `{ name, description, open }`. With no surfaces, `/` has `empty`, and with no `.baba/` it has `missing`.
- A tab row's `util` is now `surface`: `tabs.N.util` → `tabs.N.surface`. `open util=NAME` → `open surface=NAME`.
- Since the picker no longer takes tab 1 and `tabs.0`, the first surface opened in a new session is `/tabs/1` and `tabs.0`. A session's kept state is migrated: its picker tab is dropped and its other tabs keep their numbers.
- Import paths: `babavoss/shell/ui/index.ts` → `babavoss/shell/ui/index.tsx`; change it in each surface's `ui/index.tsx`. `useTab().util` is now `useTab().surface`.
- The element that wraps a tab's content carries `data-surface="NAME"`, no longer `data-util`; a surface's `ui/styles.css` is scoped with `@scope ([data-surface="NAME"])`.
- `babavoss/shell/index.ts` is gone; hosting is `babavoss/shell/src/hosting.ts`. `babavoss/root/*` is gone.
- `"surfaces"` is no longer a reserved surface name.

## 0.23.0

- The kit's theming tokens are now one named contract, listed in `framework/kit/defaults.css` and in the "Looks" section of `skill/making-surfaces.md`. Replace literal colours, fonts and sizes in a surface's page with them: `text-badge`, `text-meta`, `text-body` and `text-large` for UI text.
- New colour tokens `success`, `warning` and `info` are defined for every palette and mode. Use `text-success`, `bg-warning/10` and so on instead of Tailwind's palette colours.
- Breaking: `sidebar-foreground`, `sidebar-primary`, `sidebar-primary-foreground`, `sidebar-accent`, `sidebar-accent-foreground`, `sidebar-border` and `sidebar-ring` are removed. Use `foreground`, `primary`, `muted`, `border` and `ring`; `sidebar` remains.
- A surface may add `ui/styles.css`. The root includes it after the shell's styles, scoped to the surface's own tabs with `@scope ([data-util="NAME"])`. Set custom tokens, or override shell tokens for those tabs, on `:scope`, and do not import the file from `ui/index.tsx`. A file whose braces do not balance is left out.
- Every tab's content is now wrapped in an element carrying `data-util="NAME"`.

## 0.22.2

- The shell's strip now starts with a "+", the launcher: it opens a palette to open a surface, switch to an open tab or reach settings, filtered as you type, also on ⌘K / Ctrl+K anywhere on the page.
- Open tabs now run newest first: a new tab appears right after the "+". One the person opens becomes active; one the agent opens is marked with a dot until looked at and does not take focus.
- Closing the active tab now lands on the next older tab instead of the launcher page.
- Surfaces need no change.

## 0.22.1

- A running root no longer goes on serving old code after a hot reload fails or misses a change, as a checkout, a delete-and-recreate or briefly broken code can cause: its runtime notices before it answers, or when bun logs the failure, and gives way to a fresh one at the same address, which says so and what it cut.
- When a surface's code does not load, the answer now says why and in which file, instead of a message about the sandbox. While the code is broken the root is down; the next call after it is fixed wakes it.
- The root follows `surfaces/` again after that directory is replaced or made late.

## 0.22.0

- The UI kit left the shell and has its own name, `babavoss/kit`. In a surface's `ui/index.tsx`, components (`Button`, `Alert`, `Empty…`, `Dialog…`, `Popover…`, `Tooltip…`, `ToggleGroup…`, `Command…`, `Trace…`, `CodeBlock…`, `Thread…`, `Composer`, `Message…`, `Bubble…`, `MessageScroller…`, `InputGroup…`), layouts (`Plain`, `Workbench`, `Welcome`, `MenuBar`) and the workbench parts (`Workbench*`, `Dismiss`, `useNarrow` and their types) now import from `babavoss/kit/index.ts` instead of `babavoss/shell/ui/index.ts`.
- `useTab`, `useLive`, `TabProvider`, `read`, `call`, `changes` and `Shell` stay at `babavoss/shell/ui/index.ts`.
- `<Workbench>` now takes `address` and `util` props: pass them from `useTab()`.
- Paths into `babavoss/shell/ui/components/…` or `…/layouts/…` become `babavoss/kit/components/…` and `babavoss/kit/layouts/…`. A stylesheet that imported `babavoss/shell/ui/styles.css` for the design language alone imports `babavoss/kit/styles.css`; the root's page is unchanged.

## 0.21.3

- A call into a broken tab is now refused with why it is broken. The core adds a view's string fact `broken` to the "not offered" refusal, and any surface may use that fact at any path.
- A broken tab's reason now says what is known: the kept state could not be restored, the surface fails on the kept state but not on a fresh one (close the tab or fix the code), or it fails on a fresh one too (fix the code; closing will not help).
- A path a tab's surface cannot show no longer breaks the whole tab: reading it returns `{ at, broken }` with what failed there, and the rest of the tab works.
- `open` is refused, and no tab is made, when the surface fails in `init`, `start` or its view at `/`. An always-open util that cannot init is listed as a broken tab and is made again at the next restore.

## 0.21.2

- What the root tells the agent of `/`, in the hook and in the "changed" part of an answer, now names who made each change: `changed by the person:`, `changed by the surface:` for a command's event, or a combination such as `changed by the person and you:`. A change of no known cause, such as code loaded again, stays under `changed:`.
- What only the agent's own calls changed is no longer told back to it, including calls made by a `-e` program. Such changes do not end a `wait`.
- The hook's lead line no longer guesses that the person may have acted. It says: "What changed in the root of .baba/ at / since this session was last answered, by who changed it:".
- The skill baba now says that a surface is shared and live, that the person's moves are to be taken up and never undone, and that where the person changed something first, their change stands. A surface's own `how` need not say so again.
- `Running` has a new `cause()` that gives who made the last commit and whether it was a call. Anything that implements `Running` by hand must add it.

## 0.21.1

- A tab whose surface throws on the state it keeps, for example after the surface's code changed, no longer breaks the root. `/` lists it with `broken` saying why, in place of `title` and `facts`, and keeps `close` offered. Reading the tab says the same, calls into it are refused, and its page shows the reason. A surface that changes the shape of its model should still give a `restore` that takes the earlier shape.
- The session's command is installed again where it was still the one from before 0.21.0, whose programs were given `role` and not `root`.

## 0.21.0

- What the agent works with is a surface, no longer an app. A project's surfaces are code in its `.baba/` directory: a Bun package that names the framework, `"babavoss": "github:alanremarc/babavoss#v0.21.0"`, with one directory per surface under `surfaces/`.
- A surface is two files: `src/surface.ts` default-exports the surface, and `ui/index.tsx` the component shown in its tab. It has no door, no page of its own, no runtime of its own, no skill and no file of instructions.
- `.baba/` has a root, with or without surfaces: one runtime and one page for the session, which the framework provides. Its first tab is the picker, which lists the surfaces with what each says it is for; each surface is a tab of it, opened by the agent or by the person, as often as wanted.
- An agent learns a surface from the surface alone: its `description` is how the picker lists it, and how it is worked is what its views say. The template's `how`, a fact at `/`, is the place for what always holds.
- The root follows `.baba/` by itself: a surface made or removed, and a change to one's code, are loaded into the running root. Nothing is provisioned for a surface.
- The package has a command, `baba`. `baba init` makes `.baba/` in a directory, installs the framework and provisions; `baba new NAME` makes a surface from the template; `baba start` starts the root; `baba provision` configures the harness beside `.baba/`.
- Provisioning writes the framework's hook into Claude Code's `.claude/settings.json`, for SessionStart, UserPromptSubmit and PostToolUse, beside the person's own settings and hooks, and one skill, baba, into `.claude/skills/baba` and `.agents/skills/baba`. Installing in `.baba/` provisions. baba is no longer installed with `bunx skills add`.
- The hook adds context and blocks nothing. At a session's start it gives baba's words and starts the root, whose answer is the framework's version, the page's address, the surfaces and the open tabs. With the person's message and after a tool call it gives what changed since the session was last answered, such as what the person did on the page. The skill baba is the same words, for a harness without hooks.
- A new page address is now told with: open it in the harness's browser if it has one, and otherwise give it to the person.
- The root's door says when a later babavoss is out, with the command that takes it. The repository is asked at most once a day.
- What the root's sessions write is kept beside `.baba/`: in `~/.babavoss/` for one in the person's home, in the project's `.babavoss/` otherwise.
- In a program run with the word's `-e`, the root is `root`: `root.read`, `root.call`, `root.wait`.
- Gone, until the design settles: the authoring app with its build, promptware and playground utils, the agent launcher and the harness adapters, scenarios, the references, the payments example.
- To move an app from 0.20.0: run `bunx github:alanremarc/babavoss init` in the project; move the app's `src/`, `ui/` and `spec/` into `.baba/surfaces/NAME/`; export its util's surface as the default of `src/surface.ts` and its util's component as the default of `ui/index.tsx`; give the surface a `description` that says what it does and when to use it, and say in its views what its SKILL.md said of working it; delete its door, its page's own index.html, main.tsx and styles.css, its package.json, tsconfig.json, SKILL.md and its installed copies among the skills.

## 0.20.0

- The version follows on from the framework's earlier releases on npm, which ended at 0.19.1; the product had been 0.2.0. The framework is no longer released to npm.
- The skill is named baba; babavoss is the framework. Install the skill with `bunx skills add alanremarc/babavoss`; its command is `baba`.
- An app no longer holds a copy of the framework. It names a release of it in its package.json, `"babavoss": "github:alanremarc/babavoss#v0.20.0"`, and imports it as `babavoss/core/…` and `babavoss/shell/…`.
- An app's door installs what the app depends on before it first opens, and says so only when that fails: what to allow, and how to install by hand.
- The framework an app depends on follows this skill: a new app names this skill's version, and this skill says once when an app it works on names an older one.
- The page's packages are installed by the door, no longer when the page is first asked for.
- To move an app from 0.2.0: delete its `framework/`, replace the `imports` entry in its package.json with `"babavoss": "github:alanremarc/babavoss#v0.20.0"` under `dependencies`, name what its page imports there too (react, react-dom), write `babavoss/` for `#babavoss/` in its imports and stylesheet, and take scripts/open.ts from the template.

## 0.2.0

- A build tab is open from the start. The agent writes the app's brief there before any code, asks what only the person can decide, and waits for the person to approve the brief on the page. The app is then made from the template with one action, and its page runs before the first step is built.
- A project's own apps live in `skills/NAME`. Build makes a new app there and installs it in the project by links from `.claude/skills` and `.agents/skills`.
- The template is a shell app of one util that is always open. Its page shows the surface and offers one decision; it has no form.
- In a shell, the agent is told at `/` what changes in any tab, paths named under `at` are given whole, and a util can be always open.
- An action can be declared an ask, offered to the person only.
- agent-config is now promptware: a list of the description, SKILL.md, the open answer and the references, in the order they reach the agent, with the one in view rendered beside it.
- A running app loads a change in its code in place: the process, its address and the person's open page stay, and code that does not load leaves the code before it running. An open page loads again by itself when the page's own code changes.
- A runtime that was asleep wakes at the address its session last had.
- A shell page has one stylesheet, the app's; the build says so when it is missing.
- The authoring app lists a folder as an app only where it has both SKILL.md and scripts/open.ts.
- An app that still holds the 0.1.0 framework runs as before: it ends when its code changes and is woken by the next call. To take the new behaviour, replace its `framework/` with this version's and adapt the app, as the start reference says. In a shell app, what a wrapper did to sum up tabs at `/`, give paths whole or open a util at the start, the shell now does.

## 0.1.0

The first public version.
