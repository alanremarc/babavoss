---
name: orchestration-mode
description: "Coordinate Baba Voss work through subagents in separate worktrees when the person explicitly invokes orchestration mode."
disable-model-invocation: true
---

# Orchestration mode

Enter this mode only when the person explicitly invokes it. The main agent plans, dispatches, reviews, integrates, and communicates with the person. Delegate implementation tickets to subagents in separate worktrees.

## Plan and dispatch

- Plan each deliverable with its scope, dependencies, expected result, and checks. Start ready work in plan order. Run up to three independent workers at a time. Sequence work that depends on an unpublished change.
- Have the harness create the worker's worktree. In T3 use `isolation: "worktree"`. Use the orchestrator's committed head when work depends on it. Verify the starting commit.
- Give the worker its scope and the checks from `AGENTS.md`. In a fresh checkout, install dependencies at the root and in `.baba/` if setup has not run.
- Workers report meaningful milestones, blockers, and results through the harness. They make local Conventional Commits and report the checked commit. The orchestrator handles publishing.
- Follow the harness's completion mechanism. Use the model and settings the person requests. When delegated to choose, prefer Claude Opus 5.5 for design and GPT-6.2 Sol for mechanical implementation or review. When a required model or worktree is unavailable, record the blocker and tell the person.

## Integrate

Review each result against its scope and integrate compatible commits in the orchestrator's branch. Send substantial revisions back to a worker and handle small review fixes directly. Run the repository checks on the integrated result and record the commit and checks for each deliverable.

Publishing follows `AGENTS.md` and the person's authorization. Open or update a pull request when asked. Leave worktrees with unfinished work available.
