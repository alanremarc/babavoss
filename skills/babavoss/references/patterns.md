# Choosing a layout

Settle the [objects](objects.md) first. Then write one sentence with a real object and the next decision. “See what keeps failing and open the thread where it happened.” The person goes down a few levels and comes back, so levels are enough. “Find the instruction that rules out a release and send the relevant passage.” The reader needs to see surrounding paragraphs. “Go through forty failed runs and mark each.” Here the list has to stay in view on a wide screen, so the level that holds it gets a `side`. When in doubt, use levels.

| What the person keeps doing | Start with | Preserve across actions |
| --- | --- | --- |
| Look something up, decide, leave | Levels | The row that was opened, scroll of every level |
| Read, follow a reference, cite a passage | Reader | Document identity, section, source position |
| Go through many records, files or cards | Levels with a `side` | Active row, folds and list scroll |
| Watch, play, make or check one work | `Studio` | What plays, its position, the chosen part |
| Monitor changing evidence | Levels, what needs action first | Opened ID, last successful result |
| Write or revise one object | Reader with editing controls | Draft, selection, save state |
| Compare two revisions | One shared comparison table | Left and right IDs, corresponding rows |

## Open one level at a time

Use the [levels starter](../assets/levels/main.tsx). `Levels` takes one entry per object, from the first screen down, and shows the innermost one in a column of at most 576 px.

- Give each object a field in the address. `Levels` renders the innermost one, and Back takes only its field out, so the level above returns with its own state and its scroll position. Name other fields that belong to a level, such as a search, in `leave`. A link can name an object alone. `list` then says where Back leads. Every level needs fields of its own, because the fields that are set decide which levels are open.
- When two objects open each other, such as a guest and an episode, fix one order in the address. Opening against that order starts a new path: set the outer object and clear the inner one. The browser's own Back still returns.
- Give every `Row` the ID of its object, so that Back focuses the row that was opened. Use `Screen` alone only where the way is not in the address.
- Write the object's identity in `title` and one line of `detail` below it. Put the actions on the object in `actions`, on the right of the bar.
- Give each kind of related object its own `Rows` with a noun as `title`. Leave a group out when it is empty, or say so in `empty` when the absence is the answer.
- Show six to eight rows. Pass the rest as `more` and keep the expanded state in the address, so that Back finds the row again. A collection past twenty objects gets its own screen with groups by day or state, and one past fifty a `SearchField` in a `Section` above them.
- Read the data for all levels once above the screens when it is small. Opening a level then takes no time.
- A chart describes one object and stands on its screen, about 80 px high, without a frame.

Diagnostics is built this way.

## Keep the way beside the work

Give the level that holds a list its rows or its tree as `side` instead of `body`. From 720 px on it stays at the left while the levels below change beside it, and the person drags its edge or hides it with Ctrl+B. Below that width the same code shows one level at a time.

```tsx
{ show: () => ({
    title: "Harbor",
    sideTop: <SearchField value={q} onSearch={(q) => update({ q }, true)} />,
    side: <Tree id="scenes" label="Scenes" items={items} selected={scene} onSelect={(scene) => update({ scene })} />,
    body: film && <Facts rows={{ Director: film.director }} />,
}) },
{ fields: ["scene"], show: () => ({
    title: scene.title,
    fill: true,
    toolbar: <Toolbar label="Playback">…</Toolbar>,
    body: <Page url={scene.preview} title={scene.title} size={{ width: 390, height: 844 }} />,
}) },
```

- `body` of the level with the side stands beside it while nothing below is open. It is the place for the object as a whole.
- `fill` gives the work the whole place under a bar of one line. Leave it out for facts and text, which read better in a column.
- Several views of one object are a `Segmented` in its `toolbar`, with `icons` when there are more than four. A `tone` with a `note` says where something is wrong. The choice is a field that is not in `fields`, so that switching does not count as another object.
- Actions on a row are in `menu` of `Tree` or `Rows`. What is needed often has a button too.
- An icon stands before a name when it tells kinds apart, and in a button when everybody knows it.

## Make or check one work

`Studio` is for one work with parts: a film with its shots, a card with its texts. It takes the same levels, and each level fills slots instead of a `body`.

| Slot | Holds | Choose |
| --- | --- | --- |
| `side` | The way to the work | `Outline` for things inside things, `List` for one kind |
| `work` | The work | `Stage` when it is seen whole, `Document` when it is read, `List` on the first screen |
| `inspector` | What belongs to the work | `Properties` to set, `Transcript` to follow what is said |
| `dock` | Its parts in order | `Strip` as pictures, `Transport` as time |

```tsx
{ fields: ["scene"], leave: { shot: null }, show: () => ({
    title: scene.title,
    toolbar: <Toolbar label="Playback"><Button icon={Volume2} pressed={sound} onClick={…}>Sound</Button></Toolbar>,
    work: <Stage><Page url={scene.preview} title={scene.title} size={{ width: 390, height: 844 }} /></Stage>,
    inspector: <Properties title={shot.title}><Section title="Line"><Field label="Text"><Textarea … /></Field></Section></Properties>,
    dock: <Strip><Rows>{shots.map((s) => <Row picture={s.picture} value={s.number} … />)}</Rows></Strip>,
}) }
```

- Write the same `Row`, `Button`, `Field` and `Facts` everywhere. The layout around them sets their size and look. Give a `Button` its `icon` and its words, and a bar shows the icon alone.
- A slot refuses a layout that does not fit and names those that do. When none fits, use `Custom` and draw it yourself.
- The chosen part, such as a shot, is a field in `leave` and not in `fields`. It changes the inspector and the dock, not the work.
- Several inspectors are a `Segmented` in `top`. Leave `inspector` out when nothing belongs to the work.
- Below 720 px the side leads to the work, and a button in the bar swaps the work for its inspector. The work stays loaded.
- `show` is a plain function and takes no hooks. Give each level one hook that holds its reads and state, call them all above `Studio`, and let a hook do nothing while its object is closed.
- Something chosen in the work itself, such as an asset in a `List`, is a level with `beside: true` that brings only an `inspector`. The list stays, and Back closes the inspector on a narrow screen.
- What must not start again, such as a playing page, goes into `stage`. Put the other views of the object into `work`, and leave `work` out to show the stage.
- For what is chosen by its look, such as versions or people, give `Rows` its `pictures`.
- Whatever stands in `work` beside an open side has a row in that side too, because a narrow screen shows the side first.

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

- **Going through many records:** Levels with a `side`, with the most frequent action in the toolbar.
- **Changing evidence:** “Latest” may advance. An opened ID stays, even when it leaves the list.
- **Editing one long text:** The editor stands in the middle of a `Reader`, its draft in `useDraft`. Moving to another object saves it. After a save call `saved()` of the draft, not its drop: the new text stays until the read brings it back. A failed save keeps the person there.
- **Comparing two:** Both values stand on the same row of one `Table`, under two labelled `Select` controls. On a narrow screen each pair stacks under its attribute.

## Before handoff

Open a direct link with an empty history. Identify the object, its parent and the next action without explanatory copy. Repeat by keyboard and with a missing object.
