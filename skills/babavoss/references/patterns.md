# Choosing a layout

Settle the [objects](objects.md) first. Then write one sentence with a real object and the next decision. “See what keeps failing and open the thread where it happened.” The person goes down a few levels and comes back, so one object at a time is enough. “Go through forty failed runs and mark each.” Here the list has to stay in view on a wide screen. “Fix the line of the third shot.” Here the work needs its parts and its settings around it. When in doubt, use `Column`.

| What the person keeps doing | Start with | Preserve across actions |
| --- | --- | --- |
| Look something up, decide, leave | `Column` | The row that was opened, scroll of every level |
| Go through many records, files or cards | `Split` | Active row, folds and list scroll |
| Watch, play, make or check one work | `Studio` | What plays, its position, the chosen part |
| Read, follow a reference, cite a passage | `Split` | Document identity, section, source position |
| Monitor changing evidence | `Column`, what needs action first | Opened ID, last successful result |
| Write or revise one object | `Split` with the editor in `work` | Draft, selection, save state |
| Compare by a few facts | `List` with `columns` on its `Rows` | Sort, active row |
| Compare two revisions | The same, with one column per revision | Left and right IDs, corresponding rows |

A page layout takes one entry per object in `levels`, from the first screen down. Each entry fills slots, and each slot takes one slot layout. Inside it stand the usual parts, whose size and look the slot layout sets.

| Slot | In | Holds | Choose |
| --- | --- | --- | --- |
| `side` | `Split`, `Studio` | The way to the work | `Outline` for things inside things, `List` for one kind |
| `work` | all | The work | `Document` when it is read, `List` to choose from, `Stage` when it is seen whole (not in `Column`) |
| `inspector` | `Studio` | What belongs to the work | `Properties` to set, `Transcript` to follow what is said |
| `dock` | `Studio` | Its parts in order | `Strip` as pictures, `Transport` as time |

The `side` stands on the ground. The open object is one sheet beside it, and its header, `work`, `inspector` and `dock` all stand inside that sheet. So ask of everything whose it is:

- It leads to other objects: `side`.
- It acts on the whole object: `toolbar` or `actions`. With a `toolbar` both float in one bar over the work, under the title.
- It belongs to the object or to a part chosen in it: `inspector`, under a heading that names the part and does not repeat the object.
- It steps through the object's parts or its time: `dock`.
- The work is a list: the list is the object. Its name is the `title`, its search is the `top` of the `List`, its filters and settings are the `toolbar`, and both share one bar. They never stand in the `side`.

**The bar floats by itself.** Give `top` of an `Outline`, `List`, `Document`, `Properties` or `Transcript` a `SearchField` or a `Toolbar` directly, or both in a fragment. The page layout then floats them over what scrolls, keeps the room free and puts an arrow beside the title that hides them, or three dots that open them where they do not fit. A component of your own around the `SearchField` hides it from the layout, and it stands still instead. So write the field into `top`, and put what the search leaves behind, such as a chip for the chosen kind, first into the content:

```tsx
<Outline top={<SearchField search={q} onSearch={find} placeholder="Find…" />}>
  {type && <Button size="sm" icon={X} onClick={() => update({ type: null })}>{type}</Button>}
  <Tree … />
</Outline>
```

A slot refuses a layout that does not fit and names those that do. When none fits, use `Custom` and draw it yourself.

## Open one object at a time

Use the [column starter](../assets/column/main.tsx). `Column` shows the innermost open object in the middle, with its name over the content.

- Give each object a field in the address. The page layout shows the innermost one, and Back takes only its field out, so the level above returns with its own state and its scroll position. Name other fields that belong to a level, such as a search, in `leave`. A link can name an object alone. `list` then says where Back leads. Every level needs fields of its own, because the fields that are set decide which levels are open.
- When two objects open each other, such as a guest and an episode, fix one order in the address. Opening against that order starts a new path: set the outer object and clear the inner one. The browser's own Back still returns.
- Give every `Row` the ID of its object, so that Back focuses the row that was opened.
- Write the object's identity in `title` and one line of `detail`. Put the actions on the object in `actions`, on the right of the bar.
- Give each kind of related object its own `Rows` with a noun as `title`. Leave a group out when it is empty, or say so in `empty` when the absence is the answer.
- Show six to eight rows. Pass the rest as `more` and keep the expanded state in the address, so that Back finds the row again. A collection past twenty objects gets its own screen with groups by day or state, and one past fifty a `SearchField` in `top` of its `List`.
- Read the data for all levels once above the page layout when it is small. Opening a level then takes no time.
- A chart describes one object and stands on its screen, about 80 px high, without a frame.

Diagnostics is built this way.

## Keep the way beside the work

`Split` takes the same levels. The level that holds the way gives it as `side`. From 720 px on it stays at the left while the work changes. Below that width the same code shows one of the two at a time.

**Every sidebar behaves the same.** Its edge drags, and past the smallest width it is hidden. The button that hides it (Ctrl+B for the side, Ctrl+Alt+B for the inspector) stands at the same place of the screen while the sidebar is there and while it is not. The page layouts do all this for the `side` on the ground and the `inspector` in the sheet. Take one of them, and never draw a sidebar into a `Custom` or beside a layout.

```tsx
{ show: () => ({
    title: "Harbor",
    side: <Outline top={<SearchField search={q} onSearch={(q) => update({ q }, true)} />}>
      <Tree id="files" label="Files" items={items} selected={file} onSelect={(file) => update({ file })} />
    </Outline>,
}) },
{ fields: ["file"], show: () => ({
    title: file.name,
    detail: file.folder,
    toolbar: <Toolbar label="The file">…</Toolbar>,
    work: <Stage flush><Source path={file.path}>{file.text}</Source></Stage>,
}) },
```

- When the side leads through one of several collections, such as a course, choose it with a `Select` in `scope`. It stands over the side in place of the title, and the person finds the collection by typing. Give it `onCreate` only where a new one can be made from a name alone: make it there and choose it. The title itself leads nowhere, so give the overview a row.
- A side can be 200 px narrow. Long names fade out by themselves, and the `value` of a row goes first. Give every option of a `Segmented` in the side an `icon`, because only the chosen one keeps its word there.
- The object as a whole, such as an overview, is the next level with `home: true`. It stands beside the side while nothing is chosen. Give it a field and a row in the side, because a narrow screen shows the side first.

```tsx
{ fields: ["view"], home: true, show: () => ({ title: "Overview", detail: "27/30 done", work: <Document>…</Document> }) },
```

- Several views of one object are a `Segmented` in its `toolbar`, with `icons` when there are more than four. A `tone` with a `note` says where something is wrong. The choice is a field that is not in `fields`, so that switching does not count as another object. A choice that makes later work real or paid asks first with `confirm`.
- Actions on a row are in `menu` of `Tree` or `Rows`. [One list](actions.md) feeds it, the buttons and the keys.
- What acts on the side, such as a search or a switch for hidden files, goes into `top` of its `Outline` or `List`. `actions` of that level only show while nothing below it is open.
- Files that stay open side by side are `FileTabs` in `top` of the `Stage` or the `Document`. Keep their paths in one repeated field of the address, and let a file that is not kept give way to the next one.
- `Source` reads a file. Give it `find`, `notes` for what is known of its lines, and the chosen lines as `mark`. `Diff` shows a change of it, and its `ref` steps from change to change.
- An icon stands before a name when it tells kinds apart, and in a button when everybody knows it.

The design system is built this way.

## Make or check one work

`Studio` is for one work with parts: a film with its shots, a card with its texts. It adds an inspector and a dock to `Split`.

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
- The chosen part, such as a shot, is a field in `leave` and not in `fields`. It changes the inspector and the dock, not the work.
- Several inspectors are a `Segmented` in `top`. Leave `inspector` out when nothing belongs to the work.
- Below 720 px the side leads to the work, and a button in the header swaps the work for its inspector. The work stays loaded.
- `show` is a plain function and takes no hooks. Give each level one hook that holds its reads and state, call them all above `Studio`, and let a hook do nothing while its object is closed.
- Something chosen in the work itself, such as an asset in a `List`, is a level with `beside: true` that brings only an `inspector`. The list stays, and Back closes the inspector on a narrow screen.
- One page that runs on from object to object, such as an app in a phone, needs `keep: true` on the level. Its `fields` may then be alternatives, such as `turn` and `video`, with `open` saying that one of them is set.
- What must not start again, such as a playing page, goes into `stage`. Put the other views of the object into `work`, and leave `work` out to show the stage.
- For what is chosen by its look, such as versions or people, give `Rows` its `pictures`. A picture on a `Stage` takes `zoom`, and `onStep` for the next one.

## Run something slow

A check of everything takes seconds, and its result should survive Back, a copied link and a reload. Put the request in the address and read from it:

```tsx
const checked = field(frame, "checked")
const checks = useResource(checked && (() => tools.films.check()), checked)
// <Button onClick={() => update({ checked: "all" })}>Check all</Button>
```

Read it above the levels, so that every level has the result. A watched file that changes runs it again. An `Action` is for work with an effect, which must run once. With `accept` it takes a file of the person first. A tool takes 4 MB at once, so send a larger file in parts and let the first answer name it.

Work of minutes, such as an import, outlives the page: a tool starts it, writes its state to a watched file, and answers at once. `Jobs` tells the running and the failed ones where the person started them, and a `Notice` tells the one that the open work waits for.

## Share a file with an agent

An agent can write while the person types. Send what the text said when the person began, compare it in the program, and write nothing when it differs:

```ts
if (input.wasTitle !== undefined && input.wasTitle !== film.title) return { saved: false, changed: { title: film.title } }
```

Return the `changed` part from `save` of a `Form`, which then shows both texts. Write the file whole to a temporary name and rename it, so that nobody reads half of it. Name it in `watch`.

## Read and cite

Use the [reader starter](../assets/reader/main.tsx) when the person needs the text around a passage. Promptware is built this way.

- The documents are the `side` of a `Split`. The parts of a document stand under it in the `Tree`. When there are too many, put a `JumpList` into a `Popover` in the bar.
- The work is a `Custom` with a `Scroll` and a `Prose` inside, so that the baba can bring a passage into view.
- Point at a passage by a stable ID from the source, and by a line only when the file itself is the reference. When the ID is gone, say so.
- Scrolling changes the outline highlight. Only an explicit choice changes the address.

## Less common work

- **Going through many records:** `Split`, with the most frequent action in the toolbar.
- **Changing evidence:** “Latest” may advance. An opened ID stays, even when it leaves the list.
- **Editing one long text:** The editor stands in the `work` of a `Split`, its draft in `useDraft`. Moving to another object saves it. After a save give what was saved to `saved` of the draft instead of dropping it: the new text stays until the read brings it back. A failed save keeps the person there.
- **Comparing two:** Each attribute is a row and each of the two a column that is `keep`, under two labelled `Select` controls.

## Before handoff

Open a direct link with an empty history. Identify the object, its parent and the next action without explanatory copy. Repeat by keyboard and with a missing object.
