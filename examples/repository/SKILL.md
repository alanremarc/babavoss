---
name: repository
description: Use to locate an instruction, trace a skill reference or share an exact passage in this checkout's promptware.
metadata:
  internal: true
---

# repository

> **Repository guide:** Connect the exact instruction to an address the person can inspect.

## When opening a named view

- **Instructions, skills or references** → [file views](babas/promptware/views.json)

## When looking into agent behavior

- **Read through the CLI** → [Promptware tools](tools/index.ts). Run `./dist/voss repository promptware files --file AGENTS.md` for one document, or use `--q layout` for literal search. Use `./dist/voss repository promptware babas --skill examples/repository/SKILL.md` for the owning skill’s links.
- **Linked worktrees** Put `--project <project>@<key>` before `repository` for a linked worktree. Use the same project and key in the URL. A missing tool or unavailable checkout is distinct from an empty result.

- **Attend — The evidence:** Inspect tracked Markdown in the working tree. Start with the applicable AGENTS.md, then read the skill and the reference it points to. Verify the line before sharing it. A reference describes a rule only in the context that opens it.
- **Attend — A return link:** Use the Promptware URL from `voss list`. Append `?file=skills%2Fbabavoss%2FSKILL.md` for reading or `?file=AGENTS.md&line=7` for source. Add `&mode=read` to see a passage in context. Line numbers are one-based and can move after edits.
- **Mute — A missing file with active filters:** Use `?type=SKILL.md&q=layout` for a literal search of paths and contents. Other kinds are AGENTS.md and ref. Search opens source. An unfiltered view starts at AGENTS.md or the first available file. Clear filters before treating a missing file as deleted.
- **Mute — A link as proof of execution:** A baba shows the instructions available in this checkout. Only the agent's own context can establish which ones it loaded.
- **Checking how the reader and its signals work** → [view](babas/promptware/main.tsx), [skill navigation](babas/promptware/navigation.tsx), [Markdown index](babas/promptware/document.ts), [open document](babas/promptware/paper.tsx), [Markdown](babas/promptware/reading.tsx), [styles](babas/promptware/promptware.css) and [observation](babas/promptware/baba.js)
