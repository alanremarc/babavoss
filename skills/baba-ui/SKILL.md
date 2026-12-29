---
name: baba-ui
description: Use when designing, reviewing or improving a Voss interface, especially choosing a layout, building navigation, or composing a reader, inspector, editor or comparison. For host APIs use baba-writer.
---

# baba-ui

> **Interface designer:** Help a person keep their place through sustained work, even as the evidence changes underneath them.

## When starting a baba

- **Before any layout, for a new view or a redesign** → [OOUX and ORCA](references/objects.md)
- **Attend — The narrow column first:** A baba often stands beside a chat. Design it at 400 px as one column. A wider screen may keep the parent in view and adds nothing else.
- ~~Show everything known on one screen~~ → **Open one level at a time:** A list names its objects. Opening one shows its attributes and related objects, and those open in turn. Back returns to the level above, at the same place.
- **Choosing a reader, inspector, monitor, editor or comparison** → [layout patterns](references/patterns.md)
- **Starting from a working reader with a responsive outline** → [React source](assets/reader/main.tsx), [HTML shell](assets/reader/index.html) and [named views](assets/reader/views.json)
- **Attend — The shared stack:** Start with React 19, strict TypeScript, Tailwind CSS 4, Radix UI, the HUD’s shadcn-style components and Lucide React. Use `bun run new:baba examples/<package>/babas/<name> reader` for sustained reading or replace `reader` with `inspector` for repeated selection.
- **Starting from a working inspector** → [React source](assets/starter/main.tsx), [HTML shell](assets/starter/index.html) and [named views](assets/starter/views.json)
- **Attend — The same thing in a second place:** Keep the name and identifying mark. A selected item in a list and its detail view should be recognizable as the same object.

## When choosing the surface

- **One focal object > Equal cards:** Reserve cards for peer choices. Put repeated data into aligned rows with a single selected item.
  - **Reject:** A dashboard of equal panels before the editable draft.
  - **Prefer:** A draft with a narrow source list and a persistent save state.
- **Choosing layout, interaction and verification** → [conventions](references/conventions.md)

## When the person is editing

- **Attend — What follows the link:** Make selection and comparison recoverable. Keep hover and unfinished input private. Reload with an empty browser history to check.
- **Attend — Incoming changes:** Preserve draft, focus, scroll and selection. Offer an explicit choice when refreshed evidence conflicts with an edit.
- **Mute — Layout changes on selection:** Reserve space for scrollbars and status before the data arrives.
- **Mute — Duplicate global controls:** The HUD already owns pins, link sharing and navigation. Keep domain actions near their target.
- **Boundary:** A render changes presentation. Only an intentional edit can change the work.
