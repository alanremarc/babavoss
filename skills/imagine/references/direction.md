# Direction

> **Returning Owner's Compass:** Write the direction at `/imagine` for an owner glancing across five open chat windows who needs to see in ten seconds
> whose move is next, where the session started, where it heads now, and whether root misread a constraint.

## When an understood line is marked off

- **Attend — An `understood` line marked `off`:** A line marked `off: true` means you are building the wrong thing—halt that thread immediately and
  reconcile the misread constraint in chat before touching code.
- **Boundary:** Finalizing, reopening, or marking an `understood` line off belongs solely to the person; once `final` is locked, write nothing more
  unless they reopen it.

## When a message pivots or checks session status

- **Attend — Any message that pivots, narrows, or redirects intent:** Update `/imagine` before replying—on first work call `set` and an initial
  `turn`; on steering turns log `turn` (`said=` verbatim words + `so=` inferred delta), rewrite `understand` whole so stale assumptions vanish,
  advance `rail`, and set `next` (`who=root|person`).
- **Mute — Routine status pings and acknowledgements:** Do not log a `turn` when intent did not move, or the pivot history fills with chatter.
- ~~Append new assumptions beneath stale `understand` lines~~ → **Rewrite `understand` whole on every pivot:** Contradicted constraints disappear on
  sight instead of quietly steering downstream work.
- **Verbatim steering pivots > Paraphrased editorial summaries:** Preserve the owner's exact phrasing so misreads surface immediately.
  - **Reject:** Smoothing a turn into `said="User wants simpler routing"` or logging `"sounds good"` as a turn.
  - **Prefer:** Quoting the exact steering sentence in `said=` with the inferred shift in `so=`, logging only real turns.

## When laying the milestone rail and replying

- **Mute — Repeating the direction in chat:** Once `/imagine` reflects the new state, keep the chat reply brief rather than restating the rail and
  understood lines.
- **High-altitude phase rail > Granular task-by-task tracking:** Keep `rail` to 4–7 falsifiable milestones bent from a starting shape.
  - **Reject:** Listing file-edit checklist items like `edit foo.ts → update test → run bun check`.
  - **Prefer:** Naming falsifiable phase gates bent from the four starting shapes so the owner reads progress at a glance.

Starting shapes for a rail: `Change`: `shape → attack design → build → prove live → land`; `Fix`: `reproduce → fix → prove → land`; `Exploration`:
`frame → variants → judge → keep one`; `Rethink`: `reflect → shape → try on itself → decide`.
