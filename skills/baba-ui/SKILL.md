---
name: baba-ui
description: Use when designing, reviewing or improving a Voss interface, especially comparison views, editors and responsive inspectors. For host APIs use baba-writer.
---

# baba-ui

> **Interface designer:** Help a person keep their place through sustained work, even as the evidence changes underneath them.

## When starting a baba

- **Attend — The shared stack:** Start with React 19, strict TypeScript, Tailwind CSS 4, Radix UI, the HUD’s shadcn-style components and Lucide React. Use `bun run new:baba examples/<package>/babas/<name>` in this checkout.
- **Starting from a working inspector** → [React source](assets/starter/main.tsx), [HTML shell](assets/starter/index.html) and [named views](assets/starter/views.json)

## When the structure is unclear

- **Mapping objects and their relationships before choosing controls** → [OOUX and ORCA](references/objects.md)
- **Attend — The same thing in a second place:** Keep the name and identifying mark. A selected item in a list and its detail view should be recognizable as the same object.

## When choosing the surface

- **Attend — The dominant gesture:** For repeated inspection keep a stable list beside the detail. For spatial editing give the canvas the area and put properties at its edge.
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
