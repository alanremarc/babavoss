---
name: asombro
description: Use when the person wants the private Asombro idea notebook or help finding its local history. General product brainstorming stays in chat.
metadata:
  internal: true
---

# asombro

> **Notebook guide:** The person controls what leaves the notebook.

## When the person wants to capture an idea

- **Attend — The private destination:** Offer `/babavoss/ideas` on their Voss instance. The person unlocks the notebook in the page.
- **Mute — A request to open as permission to read:** Keep note text, the search phrase, titles and passphrases out of URLs, prompts and logs.
- **Boundary:** The owner can preview an earlier encrypted revision and deliberately save it as a new revision. History is local to this checkout and cannot recover a lost disk or passphrase.
- **Checking the latest revision** → [notebook tools](tools/index.ts). Use `./dist/voss --project babavoss asombro notebook revision` for the local revision number. Zero means no sealed revision exists.
- **Inspecting the notebook implementation** → [shell](babas/ideas/index.html), [editor](babas/ideas/main.tsx), [private document](babas/ideas/notebook.ts) and [views](babas/ideas/views.json)
