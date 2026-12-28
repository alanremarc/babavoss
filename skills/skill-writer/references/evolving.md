# Evidence from the Journal and the Audit

What `babavoss` records of a skill in use, and which fix each sign points to. Keep what you find as notes in the skill's `skill-writer` session.

---

## 1. Evidence Loop

```text
DURING TASK WORK (mid-session friction)
  Log `babavoss <name|skill> journal "expected X, got Y, did Z"` and finish the user's task.
  Modify the skill immediately only when blocked or explicitly asked.

DURING SKILL EVOLUTION
  1. Inspect   Read `babavoss audit` + `babavoss journal --skill <k>` (`/-/audit`); check `stale`
  2. Diagnose  Correlate repeated `422`s, `409`s, unnamed calls, or polling around journal notes
  3. Fix code  Mend `program.ts` (`facts`, `actions`, `text`, `422` reasons) before `SKILL.md`
  4. Prove     Add regression spec in `program.spec.ts`, then rebuild into `$BABAVOSS_DIST/<skill>/`
```

---

## 2. Symptom -> Fix Map

```text
EVIDENCE IN `audit` / `journal`               FIX IN `program.ts` / `SKILL.md`
────────────────────────────────────────────  ──────────────────────────────────────────────────
Offered action repeatedly returns `422`       Offer only when valid; expose blocker in `facts`
Multiple `422` retries before one `200`       Report all param gaps and legal values in 1 reason
Oversized `view_bytes`                        Trim `/` overview; move detail to sub-routes
`diff_bytes` nearly equals `view_bytes`       Split `TextPart`s by ID `key`; isolate `how`
Frequent `409` conflicts                      Keep hover/selection in `screen`; narrow actions
Repeated reads of unchanged route             Expose missing fact; use `babavoss wait --since N`
`E_NOT_DECLARED` on `host.fs`                 Add glob in `about.paths` (with user nod) or drop
`unnamed` call in `babavoss audit --unnamed`  Declare `{ call, label }` in `about.calls`
`status: error` (`E_SCHEMA`) after rebuild    Keep older schema in `schemas` & migrate in `boot`
Wrong skill triggered (or missed)             Sharpen `SKILL.md` trigger (replace, don't append)
```

- **Boundaries:** Never fabricate journal entries; inform the user whenever expanding `about.paths` or `about.calls`.
