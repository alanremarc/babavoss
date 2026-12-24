# Improving a Skill from Evidence

> **Evidence first:** Change a skill because of something that happened: an entry in `babavoss audit`, a journal note, or a correction by the person. Mend the program before the prose, because a clearer fact, action, or refusal works every time and costs no attention.

## When trouble appears in the middle of work

- ~~Rewrite the skill now~~ → **Write a note and finish:** `babavoss <name|skill> journal "expected X, got Y, did Z"`. Change the skill at once only if the person asks or it blocks the work.

## When you set out to improve one

- **Attend — Read both records first:** `babavoss audit` and the skill's journal, also at `/-/audit` in the HUD. A note marked stale was written against an earlier program: check whether it still happens.
- **Attend — A note is a lead, not proof.** Look up the events around it.
- **Attend — Look for what repeats.** One `422` is a slip. The same `422` from several agents is a view that promised too much.

## When choosing where to mend

- **The program > a rule in `SKILL.md`:** A rule competes for attention in every turn.
  - **Reject:** A line that tells agents not to forget a param.
  - **Prefer:** Not offering the action yet, reading the id from `context.route`, or a refusal that names every gap.

```text
what the audit or journal shows              what to do in program.ts
an offered action often gets 422             offer it only when it can succeed; say in a fact what blocks it
several 422 in a row before one 200          name every gap, and the legal values, in one reason
large views                                  shorten the overview; move detail to a route of its own
diffs almost as large as the view            split parts; keep keys stable; keep guidance apart from what changes
409 again and again                          make actions smaller; stop saving what is not worth it
the same route read over and over            put the missing fact where agents read; tell them about babavoss wait
E_NOT_DECLARED                               declare the path in about.paths, or stop reaching for it
an unnamed call                              declare it in about.calls, or use the label that is there
slow views                                   read less, or keep a result between views
status error after a build                   list the old schema again and migrate it in boot
```

If the wrong skill was loaded, or an agent did not know when to start a session, sharpen the description in `SKILL.md`.

## When the change is in

- **Attend — Prove it:** Add a spec for the failure, with the exact text or refusal, and build. Active sessions restart on the new program by themselves.
- **Attend — Every new line in `SKILL.md` replaces one.**
- **Boundary:** Never invent journal notes to justify a change. Tell the person when a skill needs more paths or calls than before.
