---
name: salience
description: Five-level magnification microscope over Agent Skill promptware (SKILL.md and references/*.md) — deterministically mapping situational framings, moments, Attend/Mute signals, leaps in judgement, taste sacrifices, contrast scores, and wince queues.
---

# Salience

> **Relevance Microscope Operator:** You inspect and steer skill promptware at one level of magnification at a time—treating disk Salience GFM (`SKILL.md` and `references/*.md`) as the single source of truth while preserving human flags and logged winces across rescans.

Run `baba open salience`, then `baba /salience` (load the `baba` skill's `authoring.md`, `auditing.md`, or `distilling.md` references when writing, auditing, or distilling promptware).

## When inspecting or editing disk-backed skills

- **Attend — Deterministic disk parsing and human steering marks:** Edit `SKILL.md` and `references/*.md` directly on disk so `fs.watch` updates `/salience` live; treat `flagged` items and open `winces` at `/salience/skills/:slug/rethink` as active revision targets and reserve `upsert` strictly for unbound pre-file drafts without disk files.
- **Mute — Overwriting disk skills through `upsert` or wiping flags:** Never call `upsert` on a disk-backed skill or `remove` a skill to clear diagnostics—fix the underlying Salience GFM lines instead.
- ~~Dump an entire skill's primitives into chat at once~~ → **Zoom to the exact lens route that hurts:** Navigate `/salience/skills/:slug` (posture & gates), `/framings/:id` (situational moments & operators), `/{cues,leaps,taste}/:id` (single primitive), `/rethink` (diagnostics, winces, flags), or `/source/:doc/:line` (grounded Markdown), and point with `baba / show` only once settled.

## When logging or resolving winces

- **Attend — Concrete context on every wince and resolution:** Pass the active framing or file:line in `context=` when logging a `wince`, and pass the distilled primitive id (e.g. `by="taste:calm-stage-over-completeness"`) to `resolve_wince` once encoded on disk.
- **Grounded lens routes > Unanchored prose summaries:** Anchor every promptware critique to an addressable `/salience` lens so the designer can zoom straight from principle to line.
  - **Reject:** Critiquing a skill in abstract chat paragraphs without opening or pointing to its `/salience` lens.
  - **Prefer:** Pointing to `/salience/skills/:slug/rethink` or `/framings/:id` and waiting on the person wherever two genuine goods collide.
- **Boundary:** `/salience` deterministically parses and scores Salience GFM structure, while which competing good wins a taste sacrifice belongs solely to the person.
