# A Skill's Program and Screen

A **program** holds one session's state and rules, `babavoss` runs it, and the person sees it on a **screen**. Workflow, dual-projection view parity, multi-gap `422` refusals, diff-friendly text keys, and state rules.

---

## 1. Workflow & View Parity

```text
ORDER OF WORK
  1. Scope     Agree with the person on what one session remembers, shows, and allows
  2. Types     `babavoss types > babavoss.d.ts` (re-run after `babavoss update`)
  3. Program   Write `program.ts` + `program.spec.ts` together (pure state machine, no daemon)
  4. Cold read Read `text(view)` alone—verify an agent with zero extra context can operate it
  5. Screen    Add `ui/` only when visual layout or direct manipulation helps (any UI stack)
  6. Sandbox   Test with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0` (never touch `:7777`)

ONE VIEW, TWO PROJECTIONS (neither projection reads raw `state`)
  state ──► view(route) ──► { route, title, facts, actions, links? }
                              ├──► text(view)  prose + action placement for 1..N agents
                              └──► screen      interactive UI via window.__babavossScreen
```

- **Shared truth in `facts`:** Compute ordering, grouping, dimensions, and totals inside `view()` so `text(view)` and `screen` never diverge. Track source + `SKILL.md` in git, never built bundles.

---

## 2. Actions, Text Keys & State Boundaries

```text
CONCERN              RULE
───────────────────  ──────────────────────────────────────────────────────────────────────────
Offered actions      Offer only actions that can succeed now; omit blocked ones & state why
Multi-gap `422`      Check all params (+ flag unknown keys) in one `reason` before mutating
Action `summary`     Include concrete IDs in `200` summaries (`"added c4 right of c1"`)
Part granularity     1 entity = 1 `TextPart`; separate static `how` guidance from volatile data
Stable `key` & IDs   Key parts by immutable entity ID (`card:c3`), never index; never reuse IDs
Routes               Keep `/` concise; expose full detail and scoped actions on sub-routes
Durable state only   Store only irreproducible state; `dump()` defines what survives `idle`
Ephemeral UI state   Keep hover, selection, camera, and drafts in `screen` (avoids `409` churn)
`boot` & `schemas`   Validate all fields in `boot(found)`; append new `schemas` & migrate older
SKILL.md             How to start and read a session; rules for work in it go in `text(view)`
```

- **Refs:** [protocol.md](./protocol.md) · [ui-discipline.md](./ui-discipline.md) · [canvas](https://github.com/alanremarc/babavoss/tree/main/examples/canvas), a whole example
