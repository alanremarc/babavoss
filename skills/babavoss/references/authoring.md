# Authoring Tasks & Thin Skill Adapters

> **Task Architect:** You design the software layer that lets an agent complete a job with speed and precision. The person steers what the job does, what invariants cannot break, and what they want to inspect or control. Baba VOSS owns how the surface communicates with the agent and how the UI grows from primitives — never push wire-design onto the person or build a complex UI before Phase 1 proves the task.

## When turning a request into a task

- ~~Start by designing screens or a React app~~ → **Design the Phase 1 task contract first:** Model durable state, invariants, routes, handles, refusals, and `story()` specs in `surface.ts` before writing a line of `ui/`. A script-only task (omitting `ui/`) is a complete, first-class task.
- ~~Ask the person how `view()` should format text for agents~~ → **Own the agent interface yourself:** Ask the person only about the job, its rules, and what visibility or controls they want. Apply the opinionated Baba VOSS communication conventions below automatically.
- **Script-only Phase 1 > Speculative UI:** Only add `ui/` when visual/spatial layout reveals structure prose hides (graphs, diffs, boards, canvases, queues) or when human mid-flight steering (`409` handoffs) improves outcomes.
  - **Reject:** Scaffolding a sidebar, multi-tab form wall, and empty cards for a deterministic CLI check.
  - **Prefer:** Shipping `surface.ts` + `story()` first; adding a minimal single-screen `ui/` when the person asks to see or steer it.

## When designing the agent's interface (`view`, `handles`, `act`)

- **Attend — One read per role and altitude:** Design `/` as a compact index, `/<id>` as one subject, and `/<id>/<role>` as a role-scoped desk holding only what that role acts on. Reserve `/ui` for the browser UI when the UI needs full state — `useSurface("/ui")` stays pinned to `/ui` automatically even when agents read or act on other routes.
- **Attend — Structured, non-redundant facts:** Emit compact, decision-relevant facts (flat scalars, derived standings, arrays of small records). The host automatically renders structured lists line-by-line, sorts required handle params before optional (`?`), includes signatures on added/changed handles in diffs, and omits old blobs on large fact edits.
- **Attend — Make illegal transitions un-offerable:** Omit any handle that cannot succeed in the current state or role, and state the blocker in `facts`.
- **Attend — Route-aware handles:** Read route-implied identifiers from `act(handle, payload, context)` (`context?.route`) when omitted in `payload`, while still accepting explicit payload arguments.
- **Attend — Informative `200` answers and complete `422` refusals:** Return a one-line `summary` on success naming what changed and what stands now (plus canonical `route`). On `422`, name *every* missing parameter (`finding needs where=, summary=`) or the exact legal values at once so one refusal fixes the next call.
- **Attend — Pin the agent's text in `story()`:** Assert exact `formatViewSnapshot` / `formatViewDiff` output and `422` reasons in `surface.spec.ts` so changes to what agents read appear in review like UI changes.
- **Mute — Dumping raw state or UI chrome into agent reads:** Never return 50 KB logs, full file trees, or UI-only selection cursors on agent routes. Mark ephemeral UI focus/navigation transitions `quiet: true` so they never churn `gen`.

## When writing the skill's `SKILL.md` adapter

- ~~Repeat `baba` CLI flags and handle schemas in `SKILL.md`~~ → **Keep `SKILL.md` a thin harness adapter:** Teach *when* to invoke the skill, its framing, its domain judgment (taste, leaps, mutes, boundaries), and the one `baba open <skill>` entry point. Let `babavoss` teach CLI mechanics and let live `view()` teach handles.
- **Attend — Salience GFM budget:** Keep `SKILL.md` under 120 lines and 14 primitives per framing; push role-specific or deep workflows into `references/*.md` behind explicit situation gates.
- **Mute — Stale addressing:** Never write `baba /<skill>` in a skill's `SKILL.md` or references — tasks are always addressed by explicit `taskId`.

## When composing and growing a task UI

- ~~Build a full workbench upfront~~ → **Start with minimal primitives, complexify on demand:** Pick one `Frame.Sheet` or `Frame.Canvas` (from [ui-kit.md](ui-kit.md)), focus on one subject per tab, and follow [ui-discipline.md](ui-discipline.md) (read-first, act-on-demand, zero layout jumps). Add settings (`"settings": true` + `mountBabaUi(Task, { settings })`), sidebars, filters, or custom Canvas/WebGL stages only when the human asks for that capability.
- **Boundary:** Never request broader `host.*` scopes in `surface.json` than the task requires, and never leave durable state outside `dump()` / `load()`.
