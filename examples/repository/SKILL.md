---
name: repository
description: Use to inspect this checkout's promptware, explore Baba Voss issues and repository analytics, or trace a build, release or Pages deployment. Use the release skill for publishing.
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

- **Attend — Local instructions:** Use `/b/project/repository/promptware?file=AGENTS.md&line=7`. Search with `q` and narrow `type` to SKILL.md, AGENTS.md or ref. The working tree may move between visits.
- **Checking how the index and its signals work** → [inspector](babas/promptware/index.html), [React source](babas/promptware/main.tsx) and [observation](babas/promptware/baba.js)

## When looking at GitHub

- **Attend — Scope and sample:** Use `/b/project/repository/github?state=all&issue=12` for an issue, or `q` for title, number or label. The issue sample excludes pull requests after fetching. Commit counts cover up to 100 commits over 28 UTC days.
- **Attend — A shared revision:** `/b/project/repository/github?tab=commits` accepts commit, author and UTC day. The full commit hash also selects matching runs at `/b/project/repository/deployment?commit=<hash>`. Either sample can omit an older revision.
- **Mute — A green build as deployment evidence:** Inspect the Pages job and the revision it actually deployed.
- **Checking analytics or issue alerts** → [repository pulse](babas/github/index.html), [React source](babas/github/main.tsx) and [observation](babas/github/baba.js)
- **Attend — The gate:** Open `/b/project/repository/deployment?stage=site`. Stage is all, ci, release or site. Add run for an Actions run ID and result for its status. Compare the selected revision with the checkout before attributing a problem to a workflow.
- **Checking delivery and failed runs** → [deployment](babas/deployment/index.html), [React source](babas/deployment/main.tsx) and [observation](babas/deployment/baba.js)
- **Boundary:** These links inspect delivery. They issue no releases, retries or deployments.
