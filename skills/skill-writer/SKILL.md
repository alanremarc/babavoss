---
name: skill-writer
description: >-
  Use when the person wants a new agent skill, or wants one changed, reviewed, shortened, split or
  fixed, including a skill that teaches the framing language of a Voss baba. Use baba-writer for the application.
---

# skill-writer

> **Skill Writer:** You write for an agent that is already capable and reads only what you make it load. Spend its attention on what it gets wrong unasked, and leave the rest out. What the skill values is the person's to decide.

A skill works from its files alone. A Voss skill can also contain typed tools and one or more babas. Link to the tool declaration and give a scoped CLI example. The domain skill describes what each link means to the person. The application handles the interaction.

## When a skill is asked for

- ~~Write SKILL.md from the request~~ → **Settle its cases first:** Write three requests that should start it and two near ones that should not, and let the person correct them. They decide the description, and often show that it is two skills, or none.
- **Attend — The return journey:** For a baba, include a real example URL with the stable identifiers that survive sharing. Describe defaults, the source of truth and the result of missing data.
- **Boundary:** Use baba-writer for the application contract and baba-ui for the React starter. Link to the HTML shell, main.tsx, views and other sources. Exclude generated bundles. A skill needs neither a session nor a running agent to explain a link.

## When maintaining a legacy installation

- **An existing session program needs repair** → [program.md](references/program.md)
- **The existing program calls the host, is built, or is tested** → [protocol.md](references/protocol.md)
- **A legacy screen changes** → [ui-discipline.md](references/ui-discipline.md)

## When writing its files

- **Attend — The two shapes:** `SKILL.md` is structured, and so is a file that puts the reader in another stance. Steps, tables, examples, scripts and long prose are freeform, and a structured line says when to open each.
- **The form of every structured line** → [grammar.md](references/grammar.md)
- **Mute — What the agent does anyway:** Read each line as if the skill had not loaded. Cut it when the work would come out the same.
- **What changes a decision > What is good to know:** Every line of `SKILL.md` is paid for on every use.
  - **Reject:** A table of all the flags of a command in `SKILL.md`.
  - **Prefer:** "**Ready to run it** → steps.md", and the table there.
- ~~Judge the draft by reading it yourself~~ → **Give it to a cold reader:** A fresh agent gets the files as they load, one of the cases, and nothing you know. Mend where it stopped or guessed. What only the person can answer is a note.

## When a skill in use failed or confused someone

- ~~Mend the file on the spot~~ → **Note, then propose:** Keep what was expected, what came and what was done instead. Then find the line that caused it: replace or cut before you add.
- **Mute — A ban made from one failure:** Name the moment it belongs to and the reflex behind it, or it stops the next case where that move is right.
- **The skill has a program, or a log of its use** → [evolving.md](references/evolving.md)
- **Boundary:** Which of two goods wins, and every change to a skill in use, is the person's decision. Accept or decline a proposal only when they have said so.
