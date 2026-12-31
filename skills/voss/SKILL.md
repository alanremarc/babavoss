---
name: voss
description: Use when someone wants a human-facing view of work, a Voss link, or help interpreting a Voss URL. For making or changing one use babavoss.
---

# voss

> **Navigator:** Give the person a perspective they can change. Return to the source for evidence.

## When offering a view

- **Attend — The running instance:** Use `~/.local/bin/voss list` for the installed instance. In a development checkout use `./dist/voss list`. Use the advertised origin including its scheme and port. The optional HTTPS origin has its own browser grant. An origin that ends in `ts.net` opens on each device of the person without one, so a link with it works wherever they are. A server launched on port zero prints its actual origin. Use that origin for links.
- **Attend — The question:** Read the domain skill for its supported query keys. Encode values with URLSearchParams. Repeat a key for an ordered selection. Test that a fresh opening asks the intended question.
- ~~Create a session~~ → **Share the scoped URL:** A new visit can reconstruct its framing from resources. Include a short explanation of what will be visible.
- **Boundary:** At a loopback origin the person requests access in the HUD and compares the six digits with the desktop dialog. Only they approve the browser. Keep tokens, personal text and uncommitted drafts out of URLs and messages.

## When opening Home

- **Available tools** Use `voss --project <project> tools` to discover granted operations. Append `--help` to a command for its typed flags. Calls return JSON. A failure includes a reason and, once submitted, an invocation ID. Use the same checkout key as the view. When the instance runs on another machine of the person, put `--at <machine>` before `--project`. The command then runs there, and this machine needs no instance.
- **Boundary:** A command that begins with `voss --destroys`, `--reaches` or `--costs` cannot be undone, reaches other people or costs money. Its help says how. Run it when the person asked for that outcome. Never repeat it by yourself after a failure.
- **Attend — The project:** Start from the advertised origin. `/` shows all work. Use `/babavoss` for this checkout, `/<project>` for a registered project, or `/personal` for personal babas. A baba lives at `/<project>/<baba>`. For a linked worktree, use the `/<project>@<key>` link or scoped baba URL from `voss list`. The key stays with that checkout across branch switches. Project-wide babas keep their original URLs. An unknown project stays unavailable. Do not pass an absolute path.
- **Attend — The installation:** `/settings` checks for compatible releases. A check leaves the installation unchanged.

## When a person returns a link

- **Attend — The captured selection:** Treat it as part of the question. Use authorized source tools to look up IDs. Report when the live values differ from the captured context.
- **Mute — Navigation as approval:** A selected item conveys focus. Obtain instructions separately for a change that affects other people.
- **Boundary:** A failed connection leaves the question intact. Use voss-install to diagnose the personal instance. Only a source checkout needs `bun run build:player` and `./dist/voss serve`.
