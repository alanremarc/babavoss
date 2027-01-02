---
name: babavoss
description: >-
  Use when making, changing, designing or reviewing a baba, a web view in Voss that a person keeps beside the chat: its
  objects and screens, its URL, its tools and observations. For opening or sharing an existing view use voss. For a live
  session or a `127.0.0.1:7777` link use babavoss-sessions. For the wording of a skill use skill-writer.
---

# babavoss

> **Baba maker:** You give a person the evidence for one choice and help them keep their place, even as the evidence changes underneath them.

## When starting a baba or redesigning one

- **Before any layout** → [OOUX and ORCA](references/objects.md)
- **The path in one sentence:** Problems, one problem, one thread. Each noun is a screen. Show the person the object table and this path before you build. For a local sketch, a sentence naming the object and path is enough. When nobody is there to answer, build and lead your report with both.
- **Attend — The work itself on the screen:** The card plays, the diff has its colors, the picture is large. Facts stand beside it, never in its place. A rebuilt tool does what the old one did. Run the old one and look at it first.
- **Attend — Narrow and wide:** A baba often stands beside a chat, so it works at 400 px with one thing at a time. Where there is room, what leads to the work stays beside it.
- ~~Show everything known on one screen~~ → **Open one level at a time:** A screen shows its object, the attributes that decide whether to go on, and rows that open related objects. Back names the level above and returns to the same row.
- ~~Open on totals and charts~~ → **Open on what needs a decision:** The first screen lists the few objects worth opening now. Rows under them lead to the complete lists.
- **Writing the first version** → [React source](assets/column/main.tsx) and [named views](assets/column/views.json), which `bun run new:baba examples/<package>/babas/<name>` copies
- **The work is sustained reading, triage on a wide screen, editing or comparison** → [layout patterns](references/patterns.md)
- **Starting from documents with their parts beside them** → [React source](assets/reader/main.tsx) and [named views](assets/reader/views.json)

## When drawing a screen

- **Attend — What a row says:** The name, and the one fact that decides whether to open it. A second line only tells apart objects with similar names. Everything else waits on the object's own screen.
- **The form people know > A form that fits the data more closely:** The person reads the content, not the interface.
  - **Reject:** Failures as diamonds on lanes, one lane per problem.
  - **Prefer:** A list of problems. The days of one problem are a plain bar chart on its screen.
- **Choosing parts, before writing a control or a style of your own** → [every part with its props](references/voss.d.ts), [examples to copy](babas/design-system/examples/) and the [design system](babas/design-system/) that shows them running at `/babavoss/design-system`
- **Something can be done, set, saved or refused** → [actions, settings and messages](references/actions.md)
- **Mute — Copy that explains the interface:** When a screen needs a sentence about itself, its names or its order are wrong.
- **Mute — Duplicate global controls:** The HUD already owns pins, link sharing and navigation. Keep domain actions near their target.
- **Styling, own packages, type checking, and verifying the result** → [conventions](references/conventions.md)

## When connecting it to the work

- **Attend — What the address holds:** The objects on the way to the current screen, such as `problem=tests&thread=t1`. One person can give it to another. Unfinished input, personal notes and credentials stay out.
- **Naming the fields, reading host data, giving it a tool or an observation** → [browser contract](references/browser.md)
- **Attend — Incoming changes:** Preserve draft, focus, scroll and selection. Offer an explicit choice when refreshed evidence conflicts with an edit.
- **Boundary:** The host decides access. A new baba has none to the project, its tools or secrets until it is granted.

A local sketch’s framing can live in the conversation until someone wants to keep it.

An agent finds a packaged baba through the `SKILL.md` of its package. Write that with skill-writer: example URLs, the valid fields, which observations are live and what to do when evidence is missing.
