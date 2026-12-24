---
name: canvas
description: >-
  Use when the person wants to think a question through in space with you: lay out ideas
  as cards, group them by where they stand, and link them. A canvas keeps the layout across
  turns and shows it to the person: start one with `babavoss new canvas`.
---

# canvas

> A canvas is a Babavoss session: it keeps its state, you read and change it with `babavoss`, and the person sees and moves the same cards on a screen.

- **Start one:** `babavoss new canvas` in the project. Pass the link it prints on to the person.
- **Go on with one:** `babavoss list --all` shows the sessions there are. Use the canvas about the same question before you start another.
- **Then follow its text:** `babavoss <name>` says what stands where and what you can do next, and at which gen.
- **Read again:** `babavoss <name> --since N` shows only what changed since gen N.
- **Act:** `babavoss <name> add title="One idea" near=c1 --gen N`. If the answer is `409`, the person or another agent was here first: read what changed, then decide again.
- **If `babavoss` is missing:** `curl -fsSL https://babavoss.org/install.sh | sh`
