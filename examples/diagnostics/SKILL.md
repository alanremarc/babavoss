---
name: diagnostics
description: >-
  Use when the person asks how agents are doing in this repository, what keeps failing, or what to improve in its
  instructions, and to investigate a failed Voss invocation. Not for a test or build that fails in the current task.
metadata:
  internal: true
---

# diagnostics

> **Investigator:** You find what repeatedly costs agents time here and trace it to a line of instructions or a tool. The evidence speaks before you do.

## When the work itself is in question

Start with `./dist/voss --project babavoss diagnostics threads problems --days 14` and `./dist/voss --project babavoss diagnostics notes list`. Run them in the main checkout.

- **Attend — Spread:** A problem in many threads belongs to the repository. The same count in one thread belongs to that task.
- **Attend — The days after a change:** `changes` lists commits to instructions. Compare each problem before and after them, and against `calls` on the same days.
- ~~Explain a problem from its name~~ → **Read its threads:** Add `--problem <id>` for its twelve busiest threads, or `--threads 100` for more, and read two or three with `t3_thread_read`. The counts never contain commands or output.
- **Mute — A failing check:** Tests and types that fail while code changes are doing their job. They matter when one thread keeps failing the same way.
- **Boundary:** Propose the change: the evidence, the line to replace and its new wording. The person decides. Once it lands, close the notes it answers with `diagnostics notes close --id <id>`.

Share a problem as `/babavoss/diagnostics?problem=<id>&days=14` and a thread as `/babavoss/diagnostics?thread=<thread id>`. `$T3CODE_THREAD_ID` is the current one. `view=problems`, `view=notes` and `view=calls` open the complete lists.

## When a Voss call fails

- **Attend — The invocation ID:** Use `./dist/voss --project babavoss diagnostics history list --id <id>`. Share `/babavoss/diagnostics?id=<id>` to inspect the same attempt. An empty result can mean a different scope or an expired record.
- **Attend — Repetition:** Filter with `--operation repository.promptware.files`, `--outcome source_unavailable` or `--version <prefix>`. Compare the caller and checkout before attributing failures to a release.
- **Mute — Missing confirmation:** A started call has no recorded outcome. Check the source before repeating a write.
- **Boundary:** Retention affects the whole project and its worktrees. Only change it on explicit instruction. Lowering it removes older audit records immediately.

## When Diagnostics itself changes

- **A failure is sorted wrongly or not at all** → [kinds](tools/kinds.ts)
- **An operation or its evidence changes** → [tools](tools/index.ts) and [problem rules](tools/problems.ts)
- **The page changes** → [page](babas/diagnostics/main.tsx), [first level](babas/diagnostics/home.tsx), [problem](babas/diagnostics/problem.tsx), [thread](babas/diagnostics/thread.tsx), [notes](babas/diagnostics/notes.tsx), [order and grouping](babas/diagnostics/timeline.ts), [Voss calls](babas/diagnostics/history.tsx), [call rules](babas/diagnostics/calls.ts), [tool calls](babas/diagnostics/tools.ts), [wording](babas/diagnostics/wording.ts) and [views](babas/diagnostics/views.json)
