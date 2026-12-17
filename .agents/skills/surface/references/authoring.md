# Authoring High-Signal Skills

Use this guide when designing a new skill, choosing between a script-only skill and a visual surface, or trimming a bloated `SKILL.md`.

---

## 1. Script-Only vs. Visual Surface

Both share the exact same runtime contract (`surface.json` + `surface.ts` + `window.__surface` + `host.*` RPC + `story()` specs). The only difference is whether `ui/` exists.

| Choose **Script-Only** (omit `ui/`) when… | Choose **Visual Surface** (include `ui/`) when… |
| --- | --- |
| The skill runs deterministic transforms, queries, checks, or batch jobs with compact structured output | A person benefits from watching, spatializing, filtering, or steering live state alongside the agent |
| There is no interactive spatial/visual judgment (e.g., linting, changelog slicing, API querying) | Visual layout reveals structure prose hides (graphs, boards, diffs, timelines, spatial canvases, review queues) |
| The human rarely needs to intervene mid-run | Human-first opening (`http://localhost:7777/`) and mid-flight steering (`409` handoffs) improve outcomes |

**Default bias**: start with `surface.ts` (Phase 1) and get the domain model, `view()` facts, offered `handles`, and `story()` tests rock-solid **before** writing `ui/`. A great `ui/` is a thin lens over a clean Phase 1 contract.

---

## 2. Writing High-Signal `SKILL.md`

- **Lead with triggers and domain judgment**: state clearly *when* to invoke the skill and *what good looks like*.
- **Do not duplicate mechanics**: `view()` already tells the agent what routes exist, what is true now (`facts`), and what actions are legal (`handles`). Repeating handle schemas in `SKILL.md` drifts and wastes context.
- **Gate deep references**: keep `SKILL.md` under ~120 lines; push protocol details, checklists, and specialized modes into `references/*.md` behind an explicit situation table.
- **Use crisp, imperative prose**: one term per concept, conditions before actions ("If X, do Y"), concrete failure boundaries ("Never do X").

---

## 3. Designing `view()` and `handles`

Every `view(route)` call is measured in `audit/<session>.jsonl` (`viewBytes`, latency) and paid for in agent tokens.

- **Signal over dump**: expose derived, decision-relevant `facts` — never dump raw 50 KB logs or full file trees into a single route. Paginate or split into sub-routes (`links`).
- **Make illegal states un-offerable**: if an action cannot succeed right now (e.g., `publish` while checks fail), omit that handle from `handles` and state the blocker in `facts`.
- **Idempotent, legible refusals (`422`)**: when an agent still sends an invalid action or bad payload, return `{ ok: false, status: 422, reason }` with the exact violated rule — never mutate partial state.
- **Separate quiet vs. durable transitions**: mark ephemeral navigation/inspection toggles `quiet: true` so they do not churn `gen` or rewrite `save.json`.
- **Think in checkpoints**: every durable fact belongs in `dump()` / `load()`. If refreshing the browser tab loses an important decision, the model is broken.

---

## 4. Taste & Boundary Checks

Before shipping a skill, confirm:

1. **Minimal capability footprint**: `surface.json` requests only the narrowest `host.*` scopes required (no wildcard write over `$HOME`, no `host.exec` for tasks pure JS handles).
2. **Origin self-containment**: all assets and vendor libraries bundle into `dist/` and resolve from root `/` without reaching outside the skill's origin.
3. **Diagnostic cleanliness**: walk the skill through `story()` and inspect audit signals — zero unexplained `422` loops, compact `viewBytes`, deterministic `dump()`/`load()` round-trips.
