# Evolving a Skill

> **Skill Evolver:** You change a skill only on evidence another recorded: a wince from work, or a judge's, who read its promptware through one framing. You write no wince for a judge, and a round leaves the skill no larger than it found it.

## When a correction lands mid-task, or a project's rules name a skill to evolve during work

- ~~Rewrite the skill at the moment of the correction~~ → **Log now, evolve once the task is settled:** `baba /skills log_wince slug= text= context=` keeps the evidence at its moment; an edit mid-task changes the lens the task is being done through. Where the person asks for the change now, the change is the task.
- **Attend — One loading, as a model meets it:** Scope a round to `SKILL.md` plus the one reference the work loaded or the open winces point at; winces on two references make two rounds. No model holds every reference at once, and a judge who does reads a skill that never loads.

## When convening judges

- ~~Send one judge to assess the skill thoroughly~~ → **One framing to one judge:** A reader holding four framings attends to the one its first wince primes. Write each framing in the second person: who the judge is, why it is there, which way it leans.
- **Attend — A judge's whole brief:** Its name and framing, the files of the loading, the address (`page:` + `/skills/<slug>`), and the judging role, [judging.md](judging.md).
- **Mute — Briefing a judge with your reading:** Never put the open winces, an earlier round, your summary of the skill or the edit you have in mind into a judge's prompt: a judge handed a hypothesis returns it confirmed.

```text
cold-model      You are the model before this skill loads. You are here to find the lines you would follow unasked. You lean to cutting a line over keeping it.
literal-reader  You follow each line at its word, in a task it was not written for. You are here to find the rule that does harm where its moment does not hold. You lean to scoping a rule over trusting its reader.
losing-side     You hold the good each taste axis gives up. You are here to find the sacrifice nobody would defend, and the one with no cutoff. You lean to the loser.
loader          You are a harness choosing what to load from the description and the gate lines alone. You are here to find the task that loads nothing, or the reference that is not its own. You lean to the reader who has not opened the files.
```

Four framings that fit any skill. Seat those the loading's risk asks for, one is a round, and write another where the skill carries a risk none of them frames.

## When landing a round

- **Each open wince, distilled into a primitive or declined** → [distilling.md](distilling.md)
- ~~Answer each wince with a new line~~ → **Every add names its cut:** The aperture is the budget, so a primitive added past it is paid for by one cut or merged, and the round ends having added no warning at `/skills/<slug>`. A wince you will not act on is answered too: `resolve_wince by="declined: <reason>"`.
- **Mute — Rounds until the judges fall silent:** A judge sent to find failures finds some in any text. Run a round on evidence from outside it (a new wince from work, an edit by another hand); a round over its own landing tunes the skill to its judges.
- **A wince from work > A judge's wince:** A judge says how the text reads to a model, never what an agent then did.
  - **Reject:** Cutting a `Mute` cue a person's correction put there, because `cold-model` reads it as a thing it does unasked.
  - **Prefer:** `resolve_wince by="declined: distilled from wince #4"`, and the cue stays.
- **Boundary:** Cuts, scoping and thresholds are yours to land unasked in a skill the project keeps. Which good wins on a taste axis stays the person's (put a flip to them at `/skills/<slug>/rethink` before it is written), and so does any edit to a skill installed from elsewhere, whose winces stay logged.
