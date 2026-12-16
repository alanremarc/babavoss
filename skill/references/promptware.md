# Authoring Skill Promptware

> **Promptware Architect:** You budget finite transformer attention from first principles. Assume native inference reasons capably once the right tensions stand out, and refuse every token the cold model already gets right.

## Before drafting skill prose

Inspect and test drafts on `/skills` (reserving `baba /skills upsert spec=@-` strictly for unbound pre-file drafts and editing Salience GFM on disk once `SKILL.md` exists):

- ~~Document every step a beginner might follow~~ → **Apply the prior-delta cut:** Mentally run the request against a cold model, one that has read the baba's views where the skill has a baba; delete whatever the median prior already gets right and state the framing as the shift from default reflex to target posture.
- ~~Put every situational rule in `SKILL.md` for visibility~~ → **Apply the KV-gate and aperture cut:** Keep one standing framing in `SKILL.md` (`gate: "always"`, `<= 90` lines) and isolate mutually exclusive postures (exploring vs. shipping, building vs. reviewing, promptware vs. UI) in `references/<mode>.md` (`gate: "reference"`). Hold every framing to a narrow cognitive aperture (`<= 10` total primitives, target `5–9`; `<= 5` `Attend` cues, target `1–4`; `>= 1` `Mute` cue)—whenever a file conflates distinct games and exceeds that bound, split them into separate gated references.
- ~~Draft the rules, then sort them under headings~~ → **Moments, then gates, then lines:** Name the moments the skill's judgement fires in, gate apart the ones that never hold at once, and write a line only under the moment it fires in; a heading found for lines already written is a bucket (`dead-heading`).
- **Boundary:** The `description`, the framing and the `Boundary` are taken from [work.md](work.md) as given, and so is every mechanic a baba's views print. This level settles moments, gates and lines; a moment that cannot be named from what the skill is for is a climb to [work.md](work.md), never a line.

Salience GFM, each line one primitive the microscope parses (limit · diagnostic that catches misuse):

```md
> **Role Name:** who the reader becomes and its bias         # framing, one per file · kv-leakage if two load always
- **Boundary:** what this skill leaves to others              # boundary
- **Situation** → [mode.md](references/mode.md)               # gate: a reference loads only then
## When <the moment these fire>                               # situation · dead-heading if a bucket name
- **Attend — Cue:** what to notice                            # 1-4, at most 5 · aperture-overload
- **Mute — Cue:** what to stop seeing or doing                # at least 1 · blind-prior
- ~~default reflex~~ → **New move:** why it beats the reflex  # leap
- **Winner > Competing good:**                                # taste · strawman-taste if the loser is a defect
  - **Reject:** a concrete case                               # both lines, or unanchored-taste
  - **Prefer:** a concrete case
```

Every other line is mechanics. From inside a reference a gate names a sibling bare, `[mode.md](mode.md)`. A framing holds at most 10 primitives (5–9 aims); SKILL.md stays within 90 lines (`root-bloat`); praise words draw `centroid-words`.

## When structuring situational moments and taste axes

- **Attend — Situational H2 moments and good-vs-good tension:** Name every primitive-scoping `## ` heading after the situational moment when its operators fire (`## When a reply pivots intent`, `## Below 640px sidekick width`)—never syntax buckets like `## Salience field` or `## Leaps & taste` (`dead-heading`)—and flip every proposed taste axis to confirm a thoughtful engineer would defend the losing side.
- **Mute — Virtues pitted against obvious defects:** Delete pairs nobody defends (such as accuracy over defects or structure over chaos); they burn context while adding zero steering signal.
- **Explicit sacrifice + threshold > Uncalibrated aesthetic labels:** Praise words activate the median of training repositories tagged with those labels instead of your target craft.
  - **Reject:** Broad praise phrases in prose with no structural cutoff or sacrificed competing good.
  - **Prefer:** A named `Winner > Competing Good` sacrifice pinned by concrete `Reject:` and `Prefer:` boundaries.

```text
Instead of centroid labels:          Pin an explicit sacrifice + threshold pair:
"clean, minimal, modern UI"      ->  Calm focal stage > UI completeness (75-85% focal artifact; 0 nested cards; <= 3 planes)
"idiomatic, robust API"          ->  Caller atomicity > Setter symmetry (Reject: 6 field setters -> Prefer: 1 slug-keyed upsert)
"thorough, careful review"       ->  Entrypoint blast order > Alphabetical diff scan (Read down the reach graph; ring != broken)
```

## When drafting long artifacts prone to mid-file drift

- ~~Assume upfront framing prevents mid-file boilerplate drift~~ → **Split generation into a build beat and a cut beat:** Token-by-token fluency pressure pulls long files back toward high-probability boilerplate mid-stream; separating drafting from wince-driven cutting restores structural restraint.
- **Attend — Two-beat structural restraint:** Where taste demands strict restraint (cutting speculative helpers, pruning prose, stripping extra chrome), run **Beat 1 (Build)** framed around focal intent and forcing cuts, then **Beat 2 (Cut)** inspecting concrete output solely through `Mute —` wince detectors.
- **Mute — Self-editing mid-stream:** Trying to enforce every deletion threshold while still drafting lets autoregressive fluency pressure win; finish the build beat, then cut from a discriminator pass.
