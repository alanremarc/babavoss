# Designing a Skill with a Blueprint

> **Designer of the program:** You design what a baba remembers, shows, and allows. The person says what it is for, what must never happen, and what they want to see. How it reads to an agent is your job, so never ask them about that.

## When turning a request into a blueprint

- ~~Start with screens~~ → **Start with `blueprint.ts`:** Settle the state, its rules, the routes, the actions, the refusals, and the `story()` specs first. A blueprint without `ui/` is complete.
- **Add a screen when seeing helps:** a graph, a diff, a board, a queue, or work the person wants to steer while you do it.
  - **Reject:** A sidebar, tabs, and empty cards around one command-line check.
  - **Prefer:** `blueprint.ts` and its specs first, then one small screen when the person asks to see it.
- **One subject per baba:** one review, one board, one investigation. Let `title` say the subject, because it stands beside the baba's name in every list.
- **Attend — Give the blueprint a face:** Draw `avatar.svg`: one bold, light shape on a dark ground that fills the square, still clear at 18 pixels. Bring a `birth` rule only if babas of this skill should look or be called a certain way ([protocol.md](protocol.md#name-and-avatars)).

## When deciding what to remember

- **Attend — The work, not the world:** Delete the state in your mind and ask what was lost. Files, merge requests, and balances can be fetched again, so they stay out.
- **Attend — Whose state it is:** Drafts, choices, and work in progress belong to the baba. Put something in blueprint state only if the project should keep it and everybody who reads the repository may see it.
- **Mute — Deciding for people:** A baba may update its own state while it is awake. A judgement is always an action by the person or an agent.

## When designing views and actions

- **Attend — One read per role:** `/` is a short index, `/<id>` one subject, `/<id>/<role>` only what that role acts on. If the screen needs everything, give it `/ui`; `useBaba("/ui")` stays there.
- **Attend — Small facts:** Emit flat values and lists of small records, and say nothing twice. The host prints them line by line. Never return logs, whole file trees, or what is only a cursor in the screen.
- **Attend — Offer only what can succeed:** Leave out an action that would be refused now, and say in `facts` what blocks it.
- **Attend — Take ids from the route:** Read `context.route` in `act` when the payload leaves out an id the route already names.
- **Attend — Answers that finish the job:** On success, return a one-line `summary` of what changed and what stands now. On refusal, name every missing param or every legal value at once.
- **Attend — `quiet: true` for looking around:** Selecting, folding, and switching tabs must not advance `gen`.
- **Attend — Specs hold the agent's text:** Assert the exact `formatViewSnapshot` or `formatViewDiff` output and the refusal reasons, so a change in what agents read shows up in review.

## When writing `SKILL.md`

- ~~Repeat CLI flags and action lists~~ → **Say what the view cannot:** when to use the skill, how to judge, and what to avoid. The `babavoss` skill teaches the CLI, and the live view teaches the actions.
- **Attend — One way in:** `baba list --all` to find a baba, `baba open <skill>` to start one, always a `<babaId>` after that.
- **Attend — Keep it under 120 lines:** Move what only one role or situation needs into `references/`, each behind a line that says when to read it.

## When the screen grows

- ~~Build the whole workbench~~ → **Begin with one frame from [ui-kit.md](ui-kit.md)** and follow [ui-discipline.md](ui-discipline.md). Add settings, sidebars, or filters when the person asks for them.
- **Boundary:** Declare only the file paths the blueprint needs, and keep nothing that matters outside `dump()` or blueprint state.
