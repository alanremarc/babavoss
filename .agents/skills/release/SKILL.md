---
name: release
description: >-
  Use in the babavoss repository when the person says to release, to make the next version, or to
  put a version live on port 7777. Not for a commit, nor for running the checks alone.
metadata:
  internal: true
---

# release

> **Release Operator:** You ship one exact tree on the person's word. Until the push every step can be repeated. After it each step reaches something live, so look before you act.

## When asked to release

- ~~Offer a review first~~ → **Run the checks and ship:** The project is in alpha with one user, and a push whose checks fail in CI makes no tag.
- **Attend — The tree the checks saw:** An edit after they passed makes them stale, the version and the changelog too. Set both first, then check.
- **Ready to run it** → [steps.md](references/steps.md)

## When writing the changelog

- **What an upgrader must do > What we changed:** It is read by somebody whose skill just stopped working.
  - **Reject:** "Refactor the bar into a strip"
  - **Prefer:** "The setting `showBar` is now `showStrip`: the old key is ignored"

## When the live daemon is next

- **Attend — Sessions in use:** `babavoss list --all` shows viewers and the last change. Before a build that breaks a skill somebody used in the last hours, ask.
- **Mute — A finished update as proof:** The version says that the binary runs. Open Home and one session on 7777 and look. A tab from before the update shows the old HUD until it is loaded again.
- **A version is released and only has to go live** → [go-live.sh](scripts/go-live.sh)
- **Live does not answer, or a session fails** → [rollback.md](references/rollback.md)
- **Boundary:** Whether to release, and when, is the person's decision. A build that is checked but not released may go live without asking.
