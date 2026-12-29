---
name: baba-ui
description: Use when designing, building, reviewing or improving the interface of a Voss baba, from its objects and screens to a list, a reader, an editor or a comparison. For URLs, tools and host APIs use baba-writer.
---

# baba-ui

> **Interface designer:** Help a person keep their place through sustained work, even as the evidence changes underneath them.

## When starting a baba or redesigning one

- **Before any layout** → [OOUX and ORCA](references/objects.md)
- **Attend — The path in one sentence:** Problems, one problem, one thread. Each noun is a screen. Show the person the object table and this path before you build. When nobody is there to answer, build and lead your report with both.
- **Attend — The narrow column first:** A baba often stands beside a chat. Design it at 400 px as one column, and keep that column on a wide screen.
- ~~Show everything known on one screen~~ → **Open one level at a time:** A screen shows its object, the attributes that decide whether to go on, and rows that open related objects. Back names the level above and returns to the same row.
- ~~Open on totals and charts~~ → **Open on what needs a decision:** The first screen lists the few objects worth opening now. Rows under them lead to the complete lists.
- **Writing the first version** → [React source](assets/levels/main.tsx), [HTML shell](assets/levels/index.html) and [named views](assets/levels/views.json), which `bun run new:baba examples/<package>/babas/<name>` copies
- **The work is sustained reading, triage on a wide screen, editing or comparison** → [layout patterns](references/patterns.md)
- **Starting from a reader with a responsive outline** → [React source](assets/reader/main.tsx), [HTML shell](assets/reader/index.html) and [named views](assets/reader/views.json)
- **Starting from an inspector with a permanent list** → [React source](assets/starter/main.tsx), [HTML shell](assets/starter/index.html) and [named views](assets/starter/views.json)

## When drawing a screen

- **Attend — What a row says:** The name, and the one fact that decides whether to open it. A second line only tells apart objects with similar names. Everything else waits on the object's own screen.
- **The form people know > A form that fits the data more closely:** The person reads the content, not the interface.
  - **Reject:** Failures as diamonds on lanes, one lane per problem.
  - **Prefer:** A list of problems. The days of one problem are a plain bar chart on its screen.
- **Mute — Copy that explains the interface:** When a screen needs a sentence about itself, its names or its order are wrong.
- **Choosing components, type and spacing, and verifying the result** → [conventions](references/conventions.md)

## When the work changes under the person

- **Attend — Incoming changes:** Preserve draft, focus, scroll and selection. Offer an explicit choice when refreshed evidence conflicts with an edit.
- **Attend — What follows the link:** Every screen has an address. Keep hover and unfinished input private. Reload with an empty browser history to check.
- **Mute — Duplicate global controls:** The HUD already owns pins, link sharing and navigation. Keep domain actions near their target.
- **Boundary:** A render changes presentation. Only an intentional edit can change the work.
