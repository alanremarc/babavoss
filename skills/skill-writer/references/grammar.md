# Salience GFM

The form of a structured file: plain GitHub Markdown in which some lines have a fixed shape, so that an agent sees what to weigh, and a program can read it.

## The lines

```md
---
name: <its folder>
description: Use when <requests, in the person's words>. Not for <the near miss>.
---

# <name>

> **<Role>:** <who the reader is here, and what it leans to>

## When <the moment these lines are for>

- **Attend — <signal>:** <what to notice, and what follows>
- **Mute — <signal>:** <what to stop seeing or doing, and why>
- ~~<what an agent does unasked>~~ → **<the better move>:** <why it wins>
- **<Good> > <competing good>:** <why the first wins here>
  - **Reject:** <a real case>
  - **Prefer:** <the same case, done right>
- **<Situation>** → [file.md](references/file.md)
- **Boundary:** <what is left to somebody else>
```

| Line | Say it when | It is wrong when |
|---|---|---|
| Stance | Once, first in the file | It praises the reader, tells a life story, or lists steps |
| Attend | A signal is easy to miss and changes the work | It is a goal, such as "correctness" |
| Mute | Something tempting misleads | It bans what nobody would do |
| Leap | A strong habit has a better replacement | The crossed-out part is a mistake no agent makes |
| Taste | Two goods collide and one must lose | Nobody would defend the loser |
| Open | A file is needed in one situation | It says what the file is, and not when to open it |
| Boundary | A decision is not the reader's | It repeats the description |

Any other line is plain text. A few are fine: a command to start with, or where things are.

## Structured and freeform files

- `SKILL.md` is structured. Any other Markdown file is structured when it begins with a stance, after its title.
- A structured file has one stance. A second stance is a second file, because an agent that reads both holds neither.
- Everything else is freeform: steps, reference tables, examples, schemas, scripts, pictures, long prose. Write it in whatever form serves it.
- An agent reaches a file only through a structured line. A freeform file that points on to another one does not count. For a folder of files of one kind, one link to the folder with a final `/` leads to all of them.
- Files go in `references/` (to read), `scripts/` (to run) and `assets/` (to use in what is made). Voss tool declarations and handlers live under `tools/`. Link to the entrypoint from the owning skill. Voss applications live under `babas/<name>/`. The domain skill links to the React source, named views and any observer. A link never leaves the skill's folder: an installed copy has nothing outside it.

## Sizes

| What | At most |
|---|---|
| Lines in `SKILL.md` | 90 |
| Attend, Mute, Leap and Taste lines in one file | 10, and 5 to 9 is a good aim |
| Attend lines in one file | 5 |
| Plain lines in a structured file | 20 |

A file past these holds two situations. Split it at its `## When`, and never by kind of line.

## Words

- Name what can be seen or counted. "Clean", "robust" and "high quality" call up the average of everything that was ever labelled so.
- One name for one thing, in every file.
- A reason goes on the line when it helps in a case the line did not foresee. Else leave it out.

| Instead of | Write |
|---|---|
| Give a thorough review | **Entry points first > File order**, with a case for each side |
| Keep the interface minimal | **One focal piece > Everything visible**: at most three planes, no card in a card |
| Do not be verbose | ~~Explain the background~~ → **Lead with the verdict** |
