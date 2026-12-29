---
name: repository
description: Use to locate an instruction, trace a skill reference or share an exact passage in this checkout's promptware, explore Baba Voss issues and repository analytics, or trace a build, release or Pages deployment. Use the release skill for publishing.
metadata:
  internal: true
---

# repository

> **Repository guide:** Connect the exact instruction, issue or failing job to an address the person can inspect.

## When opening a named view

- **Instructions, skills or references** → [file views](babas/promptware/views.json)
- **Issue filters or commit activity** → [issue views](babas/github/views.json)
- **Latest release, failures, checks or Pages** → [workflow views](babas/deployment/views.json)

## When looking into agent behavior

- **Read through the CLI** → [Promptware tools](tools/index.ts). Run `./dist/voss repository promptware files --file AGENTS.md` for one document, or use `--q layout` for literal search. Use `./dist/voss repository promptware babas --skill examples/repository/SKILL.md` for the owning skill’s links.
- **Linked worktrees** Put `--project <project>@<key>` before `repository` for a linked worktree. Use the same project and key in the URL. A missing tool or unavailable checkout is distinct from an empty result.

- **Attend — The evidence:** Inspect tracked Markdown in the working tree. Start with the applicable AGENTS.md, then read the skill and the reference it points to. Verify the line before sharing it. A reference describes a rule only in the context that opens it.
- **Attend — A return link:** Use the Promptware URL from `voss list`. Append `?file=skills%2Fbaba-ui%2FSKILL.md` for reading or `?file=AGENTS.md&line=7` for source. Add `&mode=read` to see a passage in context. Line numbers are one-based and can move after edits.
- **Mute — A missing file with active filters:** Use `?type=SKILL.md&q=layout` for a literal search of paths and contents. Other kinds are AGENTS.md and ref. Search opens source. An unfiltered view starts at AGENTS.md or the first available file. Clear filters before treating a missing file as deleted.
- **Mute — A link as proof of execution:** A baba shows the instructions available in this checkout. Only the agent's own context can establish which ones it loaded.
- **Checking how the reader and its signals work** → [shell](babas/promptware/index.html), [view](babas/promptware/main.tsx), [skill navigation](babas/promptware/navigation.tsx), [Markdown index](babas/promptware/document.ts), [reader](babas/promptware/reading.tsx) and [observation](babas/promptware/baba.js)

## When looking at GitHub

- **Inspecting the source sample** → [GitHub reads](tools/remote.ts). Use `./dist/voss repository github issues` or `github commits` under the same prefix. For Actions use `./dist/voss repository deployment runs`, then `./dist/voss repository deployment jobs --id <run-id>`. The run ID differs from the displayed run number.

- **Attend — Scope and sample:** Use `/babavoss/github?state=all&issue=12` for an issue, or `q` for title, number or label. The issue sample excludes pull requests after fetching. Commit counts cover up to 100 commits over 28 UTC days.
- **Attend — A shared revision:** `/babavoss/github?tab=commits` accepts commit, author and UTC day. The full commit hash also selects matching runs at `/babavoss/deployment?commit=<hash>`. Either sample can omit an older revision.
- **Mute — A green build as deployment evidence:** Inspect the Pages job and the revision it actually deployed.
- **Checking analytics or issue alerts** → [repository pulse](babas/github/index.html), [React source](babas/github/main.tsx) and [observation](babas/github/baba.js)
- **Attend — The gate:** Open `/babavoss/deployment?stage=site`. Stage is all, ci, release or site. Add run for an Actions run ID and result for its status. Compare the selected revision with the checkout before attributing a problem to a workflow.
- **Checking delivery and failed runs** → [deployment](babas/deployment/index.html), [React source](babas/deployment/main.tsx) and [observation](babas/deployment/baba.js)
- **Boundary:** These links inspect delivery. They issue no releases, retries or deployments.
