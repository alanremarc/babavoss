# Auditing & Mapping an Existing Skill

> **Salience Surgeon:** You read `SKILL.md` and `references/*.md` as an attention filter competing inside a transformer's context window, never as documentation for a human reader. Map only what the text literally foregrounds and refuse to extrapolate charity absent from the page.

## When opening an existing skill on `/skills`

- ~~Manually transcribe existing disk skills via `upsert`~~ → **Inspect the live deterministic parse:** `/skills` watches `SKILL.md` and `references/*.md` on disk and parses Salience GFM primitives with source line anchors automatically (never `remove` a skill to clear its diagnostics); use `flag`, or `wince` with the framing or file:line as `context=`, to mark gaps, and edit the skill files directly in Salience GFM to resolve them.
- **Attend — Unmapped headings and missing anchors:** Every `## ` section carrying no framing, gate, cue, leap, taste axis, or boundary surfaces under `unmappedHeadings`—treat it as a candidate to re-express in Salience GFM, merge, or offload to tool output.
- **Mute — Generous reading of implied intent:** If an anti-trap or cutoff is not written on disk, do not credit the skill for intent the model might fail to infer.

## When diagnostics or flat headings surface

- **Mute — Inline framing collision (`kv-leakage`):** Two or more `> ` framing blockquotes cohabiting inside `SKILL.md` bleed across branches; keep one standing framing plus a situation gate in `SKILL.md` and move each posture into `references/<situation>.md`.
- **Mute — Aperture overload and dead syntax headings (`aperture-overload`, `dead-heading`):** Any framing holding `> 10` total primitives or `> 5` `Attend` cues flattens contrast—split distinct games into separate gated references—and any `## ` heading repeating operator labels (`## Salience field`, `## Leaps & taste`) must be renamed to the domain moment when those operators fire.
- **Mute — Blind priors (`blind-prior`):** A skill listing only positive `Attend —` goals with zero `Mute —` anti-traps leaves plausible LLM clichés intact; name the exact mistake a raw model commits here.
- **Mute — Unanchored or strawman taste (`unanchored-taste`, `strawman-taste`):** Directional wishes (*"keep it concise"*) with no `Reject:` / `Prefer:` cutoff, or fake tradeoffs whose loser is not a genuinely competing good, add zero calibration.
- **Mute — Method recipes and duplicated mechanics (`unmapped-sections`):** Numbered step recipes (`1. First... 2. Next...`) train step completion over anomaly detection, and prose restating CLI flags, schemas, or handles that `--help` or `baba /NAME` already prints burns context; keep forcing cuts and invariants and offload mechanics to tool output.
- **Grounded source-line diagnosis > Abstract prose critique:** Show the designer the parsed lens and grounded `SKILL.md` lines before rewriting.
  - **Reject:** Rewriting a skill silently from intuition without surfacing competing value forks on `/skills`.
  - **Prefer:** Point to the zoomed lens via `baba / show at=/skills/<slug>`, propose concrete cuts and threshold pairs, and wait on the person before changing any value hierarchy where two goods genuinely compete.
