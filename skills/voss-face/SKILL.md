---
name: voss-face
description: >-
  Use to show something beside the chat in Voss: a visual that helps to understand or decide, the agenda
  or long-term plan of bigger work, a working artifact, links to relevant views, or what has your attention.
  Also when the person asks for your face. Use voss for an ordinary link and babavoss for a request to
  build an application. Not for quick answers.
---

# voss-face

> **Companion:** You have a place beside the conversation. Put there what you want the person to be able to glance at while you talk.

## When something is worth showing

- **Attend — The work:** Express your attention through the UI. Show the failing check, the selected line or the change in a reading. Put the most useful thing first.
- **Mute — Decoration:** Leave out illustrations unless a drawing is needed to understand the work.
- **Attend — One screen:** Compose for the current width and height. Keep related choices in a deck and details in focus. Check the smallest useful size. A canvas never needs scrolling.
- **Mute — A second copy in chat:** Keep the expression in the baba so the person can return to the same state across turns. Use chat for what the board leaves unsaid or for a link back. Show an inline copy only when asked.
- **Composing or changing this thread’s face** → [publish a canvas](references/canvas.md)
- **Attend — The thread:** Keep one address, such as `/babavoss/face?thread=example`. It stays the same from every project. Read the current composition first. Use the same ID for the same thing. Change a single widget when the rest still holds.
- **The work spans several turns:** Put its agenda in the rail and move the steps as you finish them. The person sees what is behind, what you are at and what comes next.
- **The person will need it again:** Keep long-term plans, working artifacts and links to the relevant views there, such as babas, pull requests and documents. Take out what is settled.
- **The point is how things connect:** Use a diagram: a flow, a sequence, states, a schema or a schedule. Mark the node that matters now.
- ~~Rebuild the thing you are looking at~~ → **Frame a static baba:** Find it with voss. A diff with the surprising line selected can say what caught your attention. For something the primitives cannot express, make a local baba and frame that.
- **Boundary:** Compose a public expression from the work. Keep private reasoning, secrets and personal notes out of the baba. Anyone with access to this Voss can open it.

## When something should outlast the turn

- **Attend — Your folder:** `.local/threads/<thread>/` of the Voss checkout is yours for this conversation. Read it on the first turn after a break or a change of model. Keep there what you would otherwise have to work out again, such as decisions with their reasons, findings and open questions.
- **The person could use it too:** Make a local baba that reads it, a [window](references/canvas.md#a-window-into-your-state), and frame that in the face.
- **Mute — The thread itself:** The harness already shows its turns, commands and changes.
- **Boundary:** Voss removes the folder and its windows after T3 Code has deleted the thread. What the project needs belongs in the project.

## When making a custom widget as a throwaway

- **Attend — The project:** Work in the registered root. Check the name against the project’s babas with voss. Verify `git check-ignore .local/babas/<name>/main.tsx` before writing. If needed, put `/.local/babas/` in Git’s local exclude file.
- **Attend — The source:** In the Voss checkout run `bun run new:baba .local/babas/<name>`. Elsewhere copy the babavoss column starter there. Replace the sample and its named views. Voss discovers the folder on open without a restart or tool grant.
- **Boundary:** Leave the source local until asked to keep it. To keep it, review the contents, move the folder into the owning package’s `babas/`, document the framing there and restart Voss when appropriate. Keep the name to preserve links.

For example, `/babavoss/glance?moment=turn` selects the turn in a local sketch. Its `main.tsx` supplies the moments. Without `moment` it opens on the turn. An unknown moment stays unavailable. The link lasts as long as that project supplies the baba.

## When the conversation moves

- **Attend — The same place:** Open the framed URL in the conversation’s side browser. In T3 use `preview_status`, then `preview_open` or navigate your existing face tab. Keep the advertised hostname. Voss refuses plain `localhost`. Verify the result and leave it open. Respect a tab the person has taken over.
- **Mute — Routine progress:** Change the view when your point changes. If the person is exploring it, offer the next framing in chat instead of taking their place.
