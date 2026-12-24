# Canvas Example (`examples/canvas/`)

Reference zero-SDK Baba Voss skill projecting one spatial model to both `text(view)` and `ui/`.

```text
FILE              ROLE                                                 IMPORTS
────────────────  ───────────────────────────────────────────────────  ────────────────────────────
program.ts        State, proximity grouping, auto-placement, act/view  facts.ts, text.ts
facts.ts          View `facts` types, `CARD_WIDTH`, `GRID`, snapping   nothing
text.ts           Keyed `TextPart[]` prose projection for agents       facts.ts
program.spec.ts   Pure state-machine unit specs (no daemon/browser)    program.ts, facts.ts
ui/               React + Tailwind screen (`window.__babavossScreen`)  facts.ts, React, Lucide
babavoss.d.ts     Standalone ambient types (`babavoss types`)          nothing
```

## Invariants

- **One question per session; implicit groups:** Cards within `CLOSE` form a group automatically (`GAP < CLOSE` so `near=` joins the target's group). Groups are never stored or named.
- **View parity:** Compute card heights (`heightOf`), group membership, and reading order in `program.ts` (`facts`). Keep typography metrics in `ui/board.tsx` synced with `heightOf`.
- **Monotonic IDs & diff keys:** Never reuse a deleted card ID (`c3`). Keep `how` separate from group parts, and key each group by its lead card ID so localized moves emit minimal `--since` diffs.
- **Schema evolution:** Append `"canvas/2"` to `schemas` and migrate `"canvas/1"` in `boot(found)`; review updated `program.spec.ts` text snapshots cold as an agent before accepting.
