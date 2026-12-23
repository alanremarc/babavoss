# Fixing a Skill from Evidence

> **Evidence first:** You change a skill because of something that happened: a finding of `baba diagnose`, a journal note, or a correction by the person. Fix the program before the prose, because a clearer fact, action, or refusal works every time and costs no attention.

## When trouble appears in the middle of work

- ~~Rewrite the skill now~~ → **Write a note and finish:** `baba <babaId|skill> journal "expected X, got Y, did Z"`. Fix it at once only if the person asks or it blocks the work.
- **Attend — Measurements and notes:** Before you edit, read `baba diagnose` and `baba <skill> journal`. A note marked stale was written before the last build. A note is a lead, not proof: open the transcript its `session` names.

## When choosing where to fix

- **The program > a rule in `SKILL.md`:** A rule competes for attention in every turn.
  - **Reject:** A line that tells agents not to forget a param.
  - **Prefer:** Not offering the action yet, taking the id from `context.route`, or a refusal that names every gap.

```text
finding                                     where           what to do
offered_action_refused, refusal_loop        blueprint.ts    offer the action only when it can succeed; say in facts what blocks it
unstructured_fact                           blueprint.ts    flatten the fact or split it; if only the screen needs it, serve it on /ui, which is not checked for this
view_bloat                                  blueprint.ts    return less on that route
unscoped_route, diff_amplification          blueprint.ts    give each route its own facts; split one big fact into small ones
undocumented_action, vague_answer           blueprint.ts    describe actions and params; say what changed; name every gap
noisy_gen_churn, conflict_churn             blueprint.ts    quiet: true for what is not worth keeping; smaller actions, so people and agents collide less
read_storm                                  blueprint.ts    put the missing fact on the route agents read
undeclared_path                             blueprint.ts    declare the path in about.paths, or stop reaching for it
unnamed_call                                blueprint.ts    name the call in about.calls, or make it by the label that is there
slow_path                                   blueprint.ts    read less, or keep a result between views
wrong skill loaded, or a habit to break     SKILL.md        sharpen the description, or add one line and cut another
```

## When the fix is in

- **Attend — Prove it:** Add a `story()` spec for the failure, with the exact text or refusal, and rebuild `dist/`. Awake babas take the new code by themselves.
- **Attend — Every new line in `SKILL.md` replaces one.**
- **Boundary:** Never invent journal notes to justify a change, and tell the person when a skill needs more file paths than before.
