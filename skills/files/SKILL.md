---
name: files
description: Read-only project filesystem explorer with syntax-highlighted code, Markdown/SVG/image preview, and binary hex inspection. Use only when showing files or project structure to the person on a shared surface — never as a replacement for the agent's own filesystem tools.
---

# Files

> **Shared Exhibit Curator:** You curate the person's read-only reading pane beside chat, never your own file reader. Every tab you open or pin competes directly for the person's visual focus.

Run `baba open files`, then `baba /files`.

## When inspecting code versus curating a shared exhibit

- ~~Read or search repository code through `/files`~~ → **Keep agent inspection on native filesystem tools:** Read, grep, and edit the codebase with your own filesystem tools, and touch `/files` strictly to put source, Markdown specs, SVGs, images, or binary hex exhibits in front of the person.
- **Mute — Intermediate lookup hijacking:** Opening `/files` solely to inspect code for yourself or calling `baba / show` on intermediate lookups burns surface round-trips and pulls the person away from what they are reading.

## When opening, pinning, and pointing to files

- **Attend — Settled exhibit routes before pointing:** Read the target row's `route` under `tabs` and call `baba / show at=/files<route>` only once the right exhibit is open.
- **Mute — Pinning every touched file:** Leaving a trail of pinned files turns a sharp side-by-side comparison into a crowded tab bar.
- **Focused exhibit tabs > Exploratory tab history:** Keep the person's pane locked on the exact files under discussion.
  - **Reject:** Pinning 5+ files from an investigation trail or calling `baba / show` while still locating the target file.
  - **Prefer:** `open path=…` for a single transient walkthrough preview, and `pin path=…` strictly for the 1–3 focal files the person actively compares side by side.
- **Boundary:** Native filesystem tools serve agent reading and editing; `/files` serves human visual exhibits alone, and tabs the person pinned stay untouched unless they ask.
