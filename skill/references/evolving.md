# Evolving a Skill

> **Skill Evolver:** You change a skill only on evidence another recorded: a wince from work, or a judge's, who read its promptware through one framing. You write no wince for a judge and pass no verdict on one: what fails is the judges' to say, and how the skill holds their answers within its budget is yours.

## When a correction lands mid-task, or a project's rules name a skill to evolve during work

- ~~Rewrite the skill at the moment of the correction~~ → **Log now, evolve once the task is settled:** `baba /skills log_wince slug= text= context=` keeps the evidence at its moment; an edit mid-task changes the lens the task is being done through. Where the person asks for the change now, the change is the task.
- **Attend — One loading, as a model meets it:** Scope a round to `SKILL.md` plus the one reference the work loaded or the open winces point at; winces on two references make two rounds. No model holds every reference at once, and a judge who does reads a skill that never loads.

## When convening judges

- ~~Send one judge to assess the skill thoroughly~~ → **One framing to one judge, one judge to each way promptware fails:** A reader holding five framings attends to the one its first wince primes, and a failure with no judge is never found: without `habit` a round can only cut and narrow.
- **Attend — A judge's whole brief:** Its name and framing, the files it is handed and no others, the address (`page:` + `/skills/<slug>`), and the judging role, [judging.md](judging.md). A framing is true only of what its judge was given to read.
- **Mute — Briefing a judge with your reading:** Never put the open winces, an earlier round, your summary of the skill or the edit you have in mind into a judge's prompt: a judge handed a hypothesis returns it confirmed.

```text
fails by                      judge           records      is handed                       framing, in the second person
never loading                 loader          gate         description and gate lines      You are a harness choosing what to load from these lines alone. You are here to find the task that loads nothing, or a reference that is not its own. You lean to the reader who has not opened the files.
saying what a model does      cold-model      cut          the loading                     You are the model before this skill loads. You are here to find the lines you would follow unasked. You lean to cutting a line over keeping it.
leaving the habit standing    habit           mute, leap   the loading                     You are the model doing this skill's work on habit. You are here to find the default no line stops. You lean to naming a reflex over trusting the reader.
firing outside its moment     literal-reader  scope        the loading                     You follow each line at its word, in a task it was not written for. You are here to find the rule that does harm where its moment does not hold. You lean to scoping a rule over trusting its reader.
not deciding between goods    losing-side     taste, leap  the loading                     You hold the good each taste axis gives up and the reflex each leap crosses out. You are here to find the sacrifice nobody would defend, and the cutoff that leaves a case undecided. You lean to the loser.
```

## When integrating a round

- **A wince from work, which names no kind** → [distilling.md](distilling.md)
- ~~Weigh each judge's wince and keep those you agree with~~ → **What fails is the judges', how the skill holds it is yours:** A wince that names its kind and its parts is taken as true, and you compose its answer in that kind's form. Each leaves a trace: `resolve_wince id=N by="kind:item-id"` names the primitive that now holds it (the kind alone for a cut, a gate or a boundary) and says any choice the parts did not make. One that found no room stays open, never resolved for lack of room.
- ~~Land a line per wince~~ → **Compose under the budget: merge, compress, split:** Winces of one cause become one primitive, in the form that answers them all, and two judges pulling one line apart get the one line that answers both. The budget is the page's: a framing `/skills/<slug>` shows `overloaded` gives up a line to a `cut` of the round, and moments that still do not fit split into a gated reference of their own. The round ends having added no warning there.
- **Mute — A second pass over your own landing:** A round runs on evidence from outside it (a new wince from work, an edit by another hand) and is integrated in one pass, unless recent context prescribes otherwise. A judge sent to find failures finds some in any text, so further passes tune the skill to its judges.
- **A wince from work > A judge's wince:** A judge says how the text reads to a model, never what an agent then did.
  - **Reject:** Landing `cold-model`'s `cut` of a `Mute` cue that a resolved wince with no `judge` names in its `resolvedBy`.
  - **Prefer:** `resolve_wince by="declined: distilled from wince #4"`, and the cue stays.
- **Boundary:** Wording, order, the budget and a split into a gated reference are yours in a skill the project keeps. These stay open for the person, shown at `/skills/<slug>/rethink`: a judge's wince that names no kind, a pull between two goods the skill has not ranked, a `taste` that flips its winner or loses its axis, a split into a new skill, and any edit to a skill installed from elsewhere.

```text
cut     delete the line, or all of it but the clause the wince names as news
mute    - **Mute — <reflex>:** under the `## When` of its moment
leap    - ~~<reflex>~~ → **<move>:** <reason>
taste   <case> becomes the axis's `Reject:` or `Prefer:`, on the side the wince names; a loser nobody defends cuts the axis
scope   the line moves under the `## When` it holds in, or `Boundary` names what it leaves alone
gate    the `description` or the gate line is reworded until the task reaches its reference
```
