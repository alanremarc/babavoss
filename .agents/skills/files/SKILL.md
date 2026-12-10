---
name: files
description: Read-only project filesystem explorer with syntax-highlighted code, Markdown/SVG/image preview, and binary hex inspection. Use only when showing files or project structure to the person on a shared surface — never as a replacement for the agent's own filesystem tools.
---

# Files

Read-only filesystem explorer for showing project files to the person on a shared surface. Folders load lazily on demand; single-click opens a preview tab, double-click pins a tab, and every open file has an addressable `/files/open/:file` URI.

> **When to use:** Use Files when the person should see or browse a file side-by-side (walking through code, reviewing a Markdown spec, inspecting an image or binary). Continue using your normal agent filesystem tools for reading, searching, and editing files in your own workflow.

## Open & use

Always run `baba open files` first (even if the person already opened the Files tab in the browser — this registers agent acknowledgement and prints `agent: <Name>`, your session's Northern name; introduce yourself by it on first use so the person can match this chat to their Baba Voss window):

```bash
baba open files
baba /files open path=README.md
baba /files pin path=package.json
baba /files search query=surface
baba /files toggleHidden
baba /files collapseAll
baba /files refresh
```

## Capabilities

- **Strictly read-only**: zero writes, renames, or deletes.
- **Rich inspection**: syntax-highlighted code with sticky line numbers and line-range selection, inline find (`⌘F`), word wrap (`Alt+Z`), rendered Markdown & SVG previews with Preview/Code toggle, inline image preview, and 256-byte binary hex dumps.
