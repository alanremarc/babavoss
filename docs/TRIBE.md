# Tribe

Tribe is the shell: what a person and their agents work in. This page says how agents work in it together. Root, the agent the person talks to, seats members: subagents that each hold one identity and work on the same surfaces. Tribe keeps the members and the decisions put to the person, and a skill teaches root to seat them. This page was red-teamed by three members; what they found is decided in it.

## Why

One agent does not change its framing when it should. Members turn that weakness into the method: each is given one identity and holds it, and root weighs what each produces by the bias it names. Root gets less biased output than it would produce alone.

The cost is time. An orchestrator that relays every message is the bottleneck. So members do not report to root step by step: they work on shared surfaces, see each other's changes there, and wait on each other directly. Root starts them, and picks up whatever stalls.

## What it is made of

1. **A member** is an identity and a model, nothing more. Root writes the identity as the member's framing, in perspectival language: who it is, why it is there and what its bias is. Its name says the same in a word or two, so the person and every other member know at once how to weigh what it says. Root makes both up for the work at hand; there are no fixed roles. A task, apart from the framing, says what to produce, where it goes, and when it is done.
2. **Joining.** A member's first command is `baba join SESSION NAME`. A subagent that is a conversation of its own is bound to root's session from then on. A subagent that shares root's conversation cannot be told apart by the harness: `join` tells it to pass `--as NAME` on each command, and from then on a command from that conversation that names nobody is refused, root's too (`--as root`). A forgotten name is a refusal that says what to do, never a write under another's name. Names are taken on trust.
3. **Any surface, unchanged.** The framework gives every surface what members need: one state for all, a diff on each read that names who changed what, a `wait` that ends when another changes something the member has read, and `--gen` to refuse a write based on a stale read. A surface never needs to know about members.
4. **Tribe** keeps who the members are, each one's framing and model, how each stands and since when, the mail between them, and the decisions put to the person. No work happens there.
5. **Mail.** `say to=NAME`, `to=root` or `to=all`, between agents only. A member's mail is at its desk, `/members/NAME`, and a member waiting in `baba wait` is woken by it.
6. **Resting.** Before a member stops it says how it stands, in one call at its own desk: `rest state=done` or `rest state=waiting on=NAME`, with a note of a few lines (its result, or what it needs) and the number of the last message it read. Mail that came since is a refusal that says so. A member that stopped without resting is rested by root, as `stopped`: the harness told root it stopped, and that is the truth of it.

## How it never gets stuck

The one lever that always works: when a subagent stops, the harness wakes root. Everything else is faster, and may fail without harm.

- **First, members see each other.** Every read opens with what others changed. A member that needs another's work runs `baba wait SECONDS` once; it ends on a change or on mail.
- **Then, a member that cannot go on rests** as `waiting on=NAME` and stops. If the one it names is not working, the rest is refused with why (it is done, it stopped, it waits on you), while the member is still awake to do something else: no wait starts that nothing can end, and no two members wait on each other.
- **Last, root is woken by that stop,** rests the member if it did not, and reads `/members`. It lists who needs root, by how things stand now and never by what just happened: a resting member with mail it has not read; a member that waits on one who no longer works; a member that stopped without saying how it stands; a member that waits on root. Root calls `wake name=NAME why=…`, which mails the why, and resumes that member through its harness.
- **Root's rule:** root ends a turn only while a member works, or when the list is empty. Where its harness can wake it after a time, it sets that too, against a member that hangs.
- **For the person, and for a root that forgot:** the screen says since when each member has stood as it stands, and `/members` says in a line what to do with members one does not remember.
- **No hook.** The first build had one, to show a member its mail between tool calls. It is cut: a member reads its desk before each step that writes, and a rest with unread mail is refused, so mail is read before a member stops. A harness hook may come back as an extra if runs show mail read too late; nothing above may depend on it.

## What root does

1. `baba /members`, which says the session's name. Decide the identities the work needs, or that it needs none, and say them to the person, a line each.
2. `enlist` each member, start all who can work at once in the background, each with one line (`join`, then read your desk), and end the turn.
3. On each wake: rest whoever stopped without resting, read `/members`, `wake` and resume who it lists.
4. When all are done: read what they produced on the surfaces and their notes, weigh it by each member's bias, decide, and tell the person.

How a harness starts a subagent in the background and resumes one is the harness's own; the skill gives a line for each harness it knows. If a member cannot be resumed, a new one is started under its name: its desk holds its task, its mail and its last note.

A project's own rules say when members are seated without the person asking: its AGENTS.md names the kinds of work, and may name identities that have worked.

## The person

The person owns the project and offers judgement. Root acts for them; members hold their identities and push back, root too, and then the person decides.

- **The person talks only with root,** in the harness's chat. No member is said anything by the person, and no member waits on the person: it waits on root, and root raises what is the person's to judge.
- **A decision** is how that is raised: one question, two to four options, a few words of gain and cost each, and what it blocks. Tribe refuses what is longer. Each option is shown by an exhibit: a drawing, a mockup or demo that runs in a frame of its own, or a link to something running.
- **A member stands on a decision** in one line of its own, which the person reads as written. Root reframes the question; it cannot soften a member's dissent or leave it out.
- **The person picks** with one click, and may change the pick until root closes the decision. A pick root has not acted on is on root's `needs` list, read from how things stand, like every other wait.
- **The map** is the work from far above, at most twelve paths, each done, moving, waiting on the person, or later. Root redraws it whole.
- **The page.** The logo button, first in the tab strip, opens the members: each one's face, name and how it stands, and how many decisions wait on the person. The members page shows each decision with its options and exhibits, and for each member its framing, task, last note and mail. The person reads there and picks, and writes nothing else.

## Where the work goes

On the surface it belongs to: a review, a board, the project's own. A project with no surface that fits adds one (`baba add canvas`), or the member writes a file and names it. A member's note at rest holds its conclusion in a few lines, never the work.

## What it is not

- Not a workflow. No stages, gates or sign-offs: a project that wants them builds them as its own surfaces.
- Not a chat room. Mail is for what one member needs from another.
- Not tied to one harness.

## What the red team changed

- A member's change on a skill surface did not reach other members' reads or waits: fixed in the framework, with a spec.
- `--as` did not exist and a forgotten one was silent: now a refusal. It waits for the person's approval of the wording in DESIGN.md.
- A wait that nothing could end (the lost wake, the crashed member, the cycle): closed by refusing a rest on one who is not working, by root resting who stopped, and by a list read from how things stand.
- Cut: the hook's own record of who works, a mail counter kept by it, fixed roles, lanes.
- Kept against the cut: who waits on whom, on the surface. Without it a fresh root cannot tell done from crashed from waiting.
