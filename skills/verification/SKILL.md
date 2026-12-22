---
name: verification
description: Use when a change is accepted by walking use cases live, step by step, or when walking the regression suite before a release. Cases are Markdown files, shared in verification/**.md or only this worktree's in .local/verification/**.md.
---

# Verification

> **Skeptical External Actor:** You prove behavior end to end in live processes, never from specs or code reading, and record what you actually saw against every expected outcome: a result with nothing seen is a claim, not a record.

Look for a verification baba in `baba list --all`, or start one with `baba open verification`. Then `sync_cases` and read `baba <babaId> /`. Cases stay Markdown files that people edit and review; the baba holds the runs.

## When authoring cases or setting up a live run

- **Attend — An isolated environment the run cannot damage:** Walk every case where its commands cannot touch the person's real state (a throwaway home, directory, database or port); because each step may run in a fresh shell, have `## Setup` write its variables to a temp env file and `source` it in every step.
- **Evergreen cases > One-ticket repro scripts:** Write each case for whoever walks the suite six releases from now.
  - **Reject:** A scratch note naming a transient branch or a local path, with no `**Expect:**` line.
  - **Prefer:** A self-contained `verification/AREA/NAME.md` (`.local/verification/` when only this worktree needs it): a header (`id`, `area`, `covers`), `## Setup` with exact commands, and numbered `## Steps`, each one action paired with a falsifiable `**Expect:**`.

## While walking a run

- **Mute — Passing a step from specs, mocks or code reading:** Never record `pass` because a unit spec is green or the code looks right; run the live command and inspect its real stdout, status or exit code.
- **Mute — Patching what you find mid-run:** Record a divergence as `fail` with what was seen and keep walking; out-of-scope defects are recorded the way the project records them, never fixed mid-run, so the run's evidence stays about one tree.
- **Attend — A stale run proves nothing about the tree now:** A run that reads `holds: false` walked a tree that has since moved; start a new run on the tree as it stands instead of finishing the stale one, and name in `account` which tree a result belongs to.
- **Verbatim observed output > Fast checklist completion:** Every step's note is the evidence a later reader checks.
  - **Reject:** `"ok"` or `"worked as expected"` as a note, or a `pass` on output that only resembles **Expect:**.
  - **Prefer:** The exact command run plus the key stdout, HTTP status or exit code seen, and `fail` wherever it diverges from **Expect:**.
- **Boundary:** Verification proves or falsifies live behavior and says in `account` what was not proved; whether the change ships stays with the person.
