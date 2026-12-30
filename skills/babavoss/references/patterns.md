# Choosing a layout

Settle the [objects](objects.md) first. Then write one sentence with a real object and the next decision. “See what keeps failing and open the thread where it happened.” The person goes down a few levels and comes back, so one column is enough. “Find the instruction that rules out a release and send the relevant passage.” The reader needs to see surrounding paragraphs. “Go through forty failed runs and mark each.” Here the list has to stay in view on a wide screen. When in doubt, use levels.

| What the person keeps doing | Start with | Preserve across actions |
| --- | --- | --- |
| Look something up, decide, leave | Levels | The row that was opened, scroll of every level |
| Read, follow a reference, cite a passage | Reader | Document identity, section, source position |
| Triage many records | Levels with a `SearchField`, or `Reader` with a permanent list on a wide screen | Active row and list scroll |
| Monitor changing evidence | Levels, what needs action first | Opened ID, last successful result |
| Write or revise one object | Reader with editing controls | Draft, selection, save state |
| Compare two revisions | One shared comparison table | Left and right IDs, corresponding rows |

## Open one level at a time

Use the [levels starter](../assets/levels/main.tsx). `Levels` shows one object in one column of at most 576 px, at every width. It takes one entry per object, from the first screen down.

- Give each object a field in the address. `Levels` renders the innermost one, and Back takes only its field out, so the level above returns with its own state and its scroll position. Name other fields that belong to a level, such as a search, in `leave`. A link can name an object alone. `list` then says where Back leads. Every level needs fields of its own, because the fields that are set decide which levels are open.
- When two objects open each other, such as a guest and an episode, fix one order in the address. Opening against that order starts a new path: set the outer object and clear the inner one. The browser's own Back still returns.
- Give every `Row` the ID of its object, so that Back focuses the row that was opened. Use `Screen` alone only where the way is not in the address.
- Write the object's identity in `title` and one line of `detail` below it. Put the actions on the object in `actions`, on the right of the bar.
- Give each kind of related object its own `Rows` with a noun as `title`. Leave a group out when it is empty, or say so in `empty` when the absence is the answer.
- Show six to eight rows. Pass the rest as `more` and keep the expanded state in the address, so that Back finds the row again. A collection past twenty objects gets its own screen with groups by day or state, and one past fifty a `SearchField` in a `Section` above them.
- Read the data for all levels once above the screens when it is small. Opening a level then takes no time.
- A chart describes one object and stands on its screen, about 80 px high, without a frame.

Diagnostics is built this way.

## Run something slow

A check of everything takes seconds, and its result should survive Back, a copied link and a reload. Put the request in the address and read from it:

```tsx
const checked = field(frame, "checked")
const checks = useResource(checked && (() => tools.films.check()), checked)
// <Button onClick={() => update({ checked: "all" })}>Check all</Button>
```

Read it above the levels, so that every level has the result. A watched file that changes runs it again. An `Action` is for work with an effect, which must run once.

## Share a file with an agent

An agent can write while the person types. Send what the text said when the person began, compare it in the program, and write nothing when it differs:

```ts
if (input.wasTitle !== undefined && input.wasTitle !== film.title) return { saved: false, changed: { title: film.title } }
```

Return the `changed` part from `save` of a `Form`, which then shows both texts. Write the file whole to a temporary name and rename it, so that nobody reads half of it. Name it in `watch`.

## Read and cite

Use the [reader starter](../assets/reader/main.tsx) when the person needs the text around a passage. Promptware is built this way.

- `Reader.navigation` renders a `Collection`, and `outline` a `JumpList` inside a `Scroll`. Both get `close`. Call it when a selection is complete. Omit the outline when it does not help.
- The child is a `Scroll` with a `Prose` inside. Below 1120 px the contents move into the toolbar, below 800 px the collection follows.
- Point at a passage by a stable ID from the source, and by a line only when the file itself is the reference. When the ID is gone, say so.
- Scrolling changes the outline highlight. Only an explicit choice changes the address.

## Less common work

- **Going through many records:** Beside a chat the list and the object take turns, as in levels. On a wide screen a `Reader` keeps the `Collection` in view, with the most frequent action in the toolbar.
- **Changing evidence:** “Latest” may advance. An opened ID stays, even when it leaves the list.
- **Editing one long text:** The editor stands in the middle of a `Reader`, its draft in `useDraft`. Moving to another object saves it. A failed save keeps the person there.
- **Comparing two:** Both values stand on the same row of one `Table`, under two labelled `Select` controls. On a narrow screen each pair stacks under its attribute.

## Before handoff

Open a direct link with an empty history. Identify the object, its parent and the next action without explanatory copy. Repeat by keyboard and with a missing object.
