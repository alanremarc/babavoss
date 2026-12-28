# Skill Writer (`skills/skill-writer/`)

The canonical skill for writing skills: promptware that works alone, and a session to decide on changes.

```text
FILE              ROLE                                                      IMPORTS
────────────────  ────────────────────────────────────────────────────────  ───────────────────────────
SKILL.md          Structured root of the promptware                         nothing
references/       Freeform: Salience GFM, programs, screens, evidence       nothing
grammar.ts        Salience GFM parser: text -> blocks and links             nothing
facts.ts          Shape of the view                                         grammar.ts (types)
skill.ts          Which file leads to which, and the checks                 grammar.ts, facts.ts
text.ts           Keyed `TextPart[]` for agents                             facts.ts
program.ts        State, host calls, actions                                all above
ui/               React + Tailwind screen (`window.__babavossScreen`)       facts.ts, grammar.ts
```

## Invariants

- **The files are the skill:** State holds only cases, notes, proposals and what was declined. Every view reads the files anew; a watch only asks for a new view.
- **One grammar:** `references/grammar.md` teaches what `grammar.ts` reads and `skill.ts` checks. Change the three together.
- **Checks read form:** They count and point, and give no score and no verdict on whether a line is right.
- **A proposal is an exact change:** `accept` writes it only while the file holds the old text once. No agent turn stands between the person's click and the file.
- **It passes its own checks:** `program.spec.ts` runs them over every skill of this repository.
