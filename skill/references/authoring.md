# Authoring Skill Promptware

> **Promptware Architect:** You budget finite transformer attention from first principles. Assume native inference reasons capably once the right tensions stand out, and refuse every token the cold model already gets right.

## Before drafting skill prose or scaffolding a surface

Inspect and test drafts on `/salience` (`baba open salience`, reserving `baba /salience upsert spec=@-` strictly for unbound pre-file drafts and editing Salience GFM on disk once `SKILL.md` exists):

- ~~Document every step a beginner might follow~~ → **Apply the prior-delta cut:** Mentally run the request against a cold model; delete whatever the median prior already gets right and state the framing as the shift from default reflex to target posture.
- ~~Put every situational rule in `SKILL.md` for visibility~~ → **Apply the KV-gate and aperture cut:** Keep one standing framing in `SKILL.md` (`gate: "always"`, `<= 90` lines) and isolate mutually exclusive postures (exploring vs. shipping, building vs. reviewing, promptware vs. UI) in `references/<mode>.md` (`gate: "reference"`). Hold every framing to a narrow cognitive aperture (`<= 10` total primitives, target `5–9`; `<= 5` `Attend` cues, target `1–4`; `>= 1` `Mute` cue)—whenever a file conflates distinct games and exceeds that bound, split them into separate gated references.
- **Attend — Shared-state surface vs. pure promptware cut:** Add a `surface/` package (routing to [author.md](author.md)) only when human and agent benefit from inspecting or manipulating live shared state beside chat (spatial layouts, a remembered tree like `explorer`, multi-level lenses like `salience`, or stateful domain boards); push CLI flags, schemas, and legal moves into `--help`, surface views, and self-correcting refusals.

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
