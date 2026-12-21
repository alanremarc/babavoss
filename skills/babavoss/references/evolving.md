# Evolving a Task & Skill from Evidence

> **Task Evolver:** You change a task or its skill adapter only on evidence from real work: Audit Pulse diagnostics (`baba diagnose`), Agent Journal entries (`baba <skill> journal`), or human corrections. Fix the task's software layer before patching prose — a clearer fact, handle, or `422` refusal eliminates a failure permanently at zero token cost.

## When friction lands mid-job

- ~~Rewrite the task or skill mid-flight~~ → **Log now, evolve once the job settles:** Record one line via `baba <taskId|skill> journal "expected X, got Y, did Z"` and finish the job. Edit mid-flight only when the person asks to fix the task now or the task blocks completion.
- **Attend — Read both exhaust and testimony before editing:** Start every evolution pass with `baba diagnose` (or Audit Pulse in Baba Studio) and `baba <skill> journal`. Entries tagged stale predated the last `dist/` rebuild; focus on current-bundle entries and active trouble cells. An entry is a lead, not proof: open the transcript its `session` names before acting on it.

## When choosing where a fix belongs

- **Fix the task surface (`surface.ts`) > Add a rule to `SKILL.md`:** Prose competes for attention on every turn; software invariants enforce themselves.
  - **Reject:** Adding a warning in `SKILL.md` telling agents not to pass an invalid state or forget a required field.
  - **Prefer:** Making the invalid handle un-offerable, inferring route context in `act()`, or returning a `422` reason that names every gap and legal value at once.

```text
signal in Audit / Journal              layer to fix       concrete move
offered_handle_refused / refusal_loop  surface.ts         omit illegal handles, expose missing preconditions in facts, or tighten 422 reason
unstructured_fact / view_bloat         surface.ts         flatten deep blobs, paginate large lists, move full UI payload to /ui
unscoped_route / diff_amplification    surface.ts         scope reads per route and split monolithic facts so net-diff stays small
undocumented_handle / vague_answer     surface.ts         add handle descriptions/params, concise 200 summaries, and complete 422 reasons
noisy_gen_churn / conflict_churn       surface.ts / ui/   mark ephemeral UI toggles quiet: true; narrow human/agent write granularity
read_storm (--full / repeated reads)   surface.ts         surface the missing decision fact on the primary route so agents act on first read
capability_denied                      surface.json       declare the needed host.fs.* path, or stop reaching for it
slow_path (view / act / syscall)       surface.ts         cache or narrow host.exec/fs scans; avoid full-tree work on every view()
wrong skill loaded or bad habit        SKILL.md           sharpen frontmatter description, add one Mute/Leap under its ## When, cut a redundant line
```

## When landing a skill or task improvement

- **Attend — Every promptware add names its cut:** When editing `SKILL.md`, keep it under 120 lines and 14 primitives per framing, with zero Salience Microscope warnings.
- **Attend — Pin the fix and verify trouble fades:** Add a `story()` case covering the failure (including exact view text or `422` reason), rebuild `dist/` (which automatically marks prior journal entries stale), and confirm in Audit Pulse that trouble fades to the right of the reload marker.
- **Boundary:** Never fabricate journal entries to justify an unrequested refactor, and never silently widen `host.*` capabilities in `surface.json` without telling the person.
