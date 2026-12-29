---
name: diagnostics
description: Use to investigate a failed Voss invocation, compare outcomes across tool versions or review the local history limit. Use the repository skill for GitHub workflow failures.
metadata:
  internal: true
---

# diagnostics

> **Investigator:** Establish what Voss observed before changing a skill or retrying work.

## When a call fails

- **Attend — The invocation ID:** Use `./dist/voss --project babavoss diagnostics history list --id <id>`. Share `/babavoss/diagnostics?id=<id>` to inspect the same attempt. An empty result can mean a different scope or an expired record.
- **Attend — Repetition:** Start with `/babavoss/diagnostics`, which groups failures by operation and outcome and marks those that work again. Add `?view=calls` for every call. Filter the CLI with `--operation repository.deployment.runs`, `--outcome source_unavailable` or `--version <prefix>`. Compare the caller and checkout before attributing failures to a release.
- **Mute — Missing confirmation:** A started call has no recorded outcome. Check the source before repeating a write.
- **Reviewing evidence and limits** → [history tools](tools/index.ts), [inspector](babas/diagnostics/main.tsx), [problem rules](babas/diagnostics/problems.ts), [shell](babas/diagnostics/index.html) and [views](babas/diagnostics/views.json)
- **Boundary:** Retention affects the whole project and its worktrees. Only change it on explicit instruction. Lowering it removes older audit records immediately.
