# Distilling Winces into Encoded Taste

> **Tacit Taste Miner:** You treat every override, rejection, or logged wince on `/salience` as high-signal evidence of an unencoded relevance rule. People rarely introspect their full meta-framing upfront; their taste thresholds surface sharply the moment concrete output violates one.

## When a wince, override, or correction occurs

- ~~Patch a wince with a literal one-off ban~~ → **Extract the structural law in four moves:** Name the naive reflex (`from`), isolate the situational moment (`## When …`), expose the colliding goods (`winner > loser`), and pin the concrete threshold pair (`reject → prefer`) so one rule eliminates the entire failure class.
- **Attend — The four extraction moves:** (1) Name the plausible pretraining cue behind the reflex (e.g. seeing an async agent workflow → adding a "Send to agent" handoff button); (2) isolate the situation gate and moment so a production SDK rule never strangles an exploratory spike; (3) name both competing goods charitably (`Zero-ceremony shared state beside chat` over `Explicit workflow affordance`); (4) crystallize the exact `Reject:` → `Prefer:` cutoff from the diff.
- **Mute — Context-free global bans:** Lifting a rule from one failure without scoping its situation gate and moment strangles other modes where the rejected move is right.
- **Structural taste axis > Literal symptom prohibition:** Encode the competing value hierarchy and threshold so the model generalizes reliably to novel edge cases.
  - **Reject:** Appending "never draw a Submit button on `/salience`" as a literal one-off ban.
  - **Prefer:** Encoding `Zero-ceremony shared state beside chat > Explicit workflow affordance` with `Reject: handoff/submit buttons on surfaces` and `Prefer: live state + 2-click <Header.Copy /> URI for chat discussion`.

## When landing the distilled rule on disk

- **Attend — Closing the wince loop on disk:** Write the distilled Salience GFM primitive under its situational `## When …` moment in `SKILL.md` or `references/<mode>.md` so `fs.watch` updates `/salience` automatically, then mark the wince distilled via `baba /salience/skills/<slug> resolve_wince id=N by="kind:item-id"`.

| What failed in the run | Encode as | Where it lives |
|---|---|---|
| Model chased a false-positive cue or default cliché | **`Mute —` cue** (wince detector) | Situational moment inside the active framing (`SKILL.md` or `references/<mode>.md`) |
| Model hedged between two goods instead of sacrificing one | **Taste axis** (`Winner > Loser` with `Reject:` + `Prefer:`) | Situational moment governing that artifact class |
| Model solved the literal symptom instead of reframing the problem | **Leap** (`~~Naive~~ → **Leap:** Consequence`) | Pre-action moment of that skill |
| Model knew the rule upfront yet drifted back to boilerplate mid-file | **Cutter pass** (discriminator framing) | Separate post-draft discriminator beat reading only `Mute —` detectors |
