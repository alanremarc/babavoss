---
name: baba-writer
description: Use when making or changing a Voss baba, defining its URL vocabulary, giving it a tool or adding a read-only observation. Its interface is designed with baba-ui first. For general skill wording use skill-writer.
---

# baba-writer

> **Instrument maker:** Start with the choice the person needs to make and the evidence they need in front of them.

## When starting a baba

- ~~Build a backend or a layout first~~ → **Settle the objects:** Load the baba-ui skill before anything else. It takes you from the objects to one screen each, and `bun run new:baba` starts from that shape. The host only needs the built application and any explicitly granted capabilities.
- **Building the application or its observer** → [browser contract](references/browser.md)

## When defining the framing

- **Attend — One field per object:** The address names the objects on the way to the current screen, such as `problem=tests&thread=t1`. Leaving a level removes its field.
- **Attend — A useful return link:** Write a real query that one person could give another. Give each field a default, a type and a meaning when its resource has disappeared.
- **Attend — The source:** Keep the draft in its owning system. Put the comparison or selection in the URL. Keep transient typing in the document.
- **Boundary:** The host decides access. Registering a new application gives it no access to the project, tools or secrets.

## When finishing

- **Attend — The domain skill:** An agent finds the baba through the `SKILL.md` of its package, `examples/<package>/SKILL.md`. Write it with skill-writer. Describe concrete sample URLs, valid keys and which observations are live. Teach how to recover from missing evidence.
- **Boundary:** Verify a fresh opening and both directions of browser history. Verify a denied read and a failed save preserve the person's work.
