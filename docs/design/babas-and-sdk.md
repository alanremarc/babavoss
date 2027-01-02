[Baba Voss](../DESIGN.md) / Browser contract

# Babas, framing and the SDK

The smallest baba is one file, `main.tsx` or `index.html`. A static report, a document reader and an editor used throughout the day start the same way. The browser owns rendering and gestures. Voss supplies a stable address, navigation and access to authorized operations.

## Framing

```text
https://voss.localhost/atlas/editor?clip=42&at=12.5
└───── instance ─────┘ └─┬─┘ └─┬──┘ └─────┬──────┘
                       scope  baba       frame
```

The path selects an installation through the [registry](skills.md#names-and-scope). The baba defines the meaning of its query. Here `clip` identifies a library object and `at` is a time in seconds. Seeking can replace the current history entry. Opening another clip can add one. The copied URL works without a previous visit, agent thread or saved session.

| Kind of state | Owner | Example |
| --- | --- | --- |
| Addressable perspective | URL | Clip, playhead and timeline mode |
| Transient interaction | Document | Pointer capture, drag preview and unsaved typing |
| Private preference | Baba storage | Inspector width |
| Durable work | Resource owner | Saved cut and revision history |
| Ongoing operation | Tool or external service | Preview readiness and export progress |
| Personal navigation | [HUD](hud.md) | Open URLs, visits and pins |

A URL normally resolves against current data. A fixed revision is possible when the source retains it and the baba's vocabulary includes it. A large selection can reference a saved collection. Missing selections stay unresolved. An invalid filter cannot silently widen an edit. Opening a link or traversing history never commits a domain edit.

Only shareable framing belongs in the URL. A private notebook can expose the whole notebook as a destination while keeping individual notes, searches and drafts inside the unlocked document.

## Thread state and dynamic babas

An agent keeps the state of a conversation in `.local/threads/<thread>/` of its project, one `<name>.json` per document. `<thread>` is the ID that the harness gives the conversation, up to 80 ASCII letters, digits, underscores or hyphens. A name has up to 64 of the same. The folder outlives turns and a change of model. The voss-face skill of a checkout keeps the folders of every project's threads in that checkout, so each face has the same address and needs no registration. Other files in it stay unread by Voss.

A project baba is static by default. A sibling `baba.json` opens thread state to it:

| Declaration | The baba |
| --- | --- |
| `{"dynamic":true}` | Takes its composition from the thread its URL names. |
| `{"thread":"<thread>"}` | Is a window of that thread. Its code owns the composition, and a dynamic baba can frame it. |

The browser SDK reads a document with `voss.state(name, thread)`. A window may leave the thread out. An absent document is null. A malformed one or one over 1 MiB fails the read. Changes invalidate the open baba's resource reads. Thread state grants no tool or file access.

T3 Code empties a deleted thread and keeps its row with the time of deletion. While Voss serves, it reads these marks when it starts and then every hour. It removes the folder of a deleted thread and the local babas that declare it. A thread that is archived or unknown to T3 Code keeps both, and without the database of T3 Code nothing is removed.

The [face](../../skills/voss-face/babas/face/) is the dynamic baba of a thread. Its URL carries `thread` and optionally `focus`. The document `face` carries the current revision: ordered widgets, their stable IDs, layout preferences and default focus. A later composition replaces the previous one and keeps explicitly retained widgets. A `source` widget shows the document named by its ID, which changes independently of the composition. An explicit focus in the URL takes precedence over the author's default. The harness keeps the conversation. Only the published expression is visible to Voss.

An agenda holds phases and steps. A step is ahead, now, done, blocked or dropped. A phase takes its state from its steps. The phase being worked on shows them, and the others show how many are over. Focus shows all of them.

The face occupies one `Stage` in a `Studio`. The grid allocates both dimensions of the stage. Priority determines order. Spans and minimum dimensions guide packing within the available space. Additional rows form pages, with the selected widget kept in view across resizes. A group has its own grid and a deck shows one item at a time. The tiles cover the stage to its edges. Type keeps one size. A row takes the height of its content. Free height first shows the rest of a shortened list, then goes to embedded babas, diagrams and drawings, or under the last row. A source is measured by what it holds. Only the tile under the avatar of the HUD keeps room for it. Text and lists that do not fit continue on successive pages inside their widget. Focus gives one widget the stage. Embedded applications own their internal navigation.

The first widget in priority order marked `rail` occupies a narrow column the height of the grid. It stays beside each page of the other widgets. Where two columns cannot fit, it comes first at full width. A timeline orders milestones from top to bottom. Its optional zero-based `current` index marks the present and separates earlier events from proposed ones. A paged timeline opens at the present.

## From source to view

| Entrypoint | What Voss serves | What it can use |
| --- | --- | --- |
| `main.tsx` | One HTML document with the compiled code and styles in it, made when the baba opens | The [framework](../../hud/baba.ts), React, any Lucide icon, CSS, and npm packages installed in the project |
| `index.html` | The file as it is, with the public files under `assets/` | Anything a browser runs, without other servers |

`index.html` wins when both exist. A baba composes the framework freely. Its parts are React components, so own components and packages stand between them. The theme is available as CSS variables.

Every page follows the light or dark palette of the desktop, from its first frame on and when the desktop changes. The variables of the theme and `light-dark()` do so in CSS, and `usePalette` tells the palette to code. An `index.html` that does not mention `color-scheme` is drawn in the palette of the desktop as well. With `<meta name="color-scheme" content="light">` it keeps to one. A page embedded in a baba chooses for itself, and `Page` shows it once it has loaded.

The imports `voss`, `react`, `react/jsx-runtime`, `react-dom` and `react-dom/client` resolve to modules that Voss serves. Every baba on an instance therefore runs the same version of the framework and one copy of React, including for packages that bring their own. The other imports are compiled into the document. Icons arrive one by one.

Compilation reads the files on each opening and keeps no result. It removes types without checking them. It reads only files inside the project, or inside the personal skills folder. A mistake in the code appears in the baba's place, with its file and line when the compiler found it. A component that fails while running is replaced by its message, and the rest of the screen stays.

## Layouts

The framework arranges a baba in three levels.

| Level | Decides | Chosen |
| --- | --- | --- |
| Page layout | Which slots there are, how wide they are, and which of them share the screen at a width | Once per baba |
| Slot layout | How its slot scrolls, and the density and look of what is inside | Once per slot and object |
| Part | What one thing says and does | Freely |

| Page layout | Slot | Takes |
| --- | --- | --- |
| `Column` | `work` | `Document`, `List` |
| `Split` | `side` | `Outline`, `List` |
| | `work` | `Document`, `List`, `Stage` |
| `Studio` | `side` | `Outline`, `List` |
| | `work` | `Stage`, `Document`, `List` |
| | `inspector` | `Properties`, `Transcript` |
| | `dock` | `Strip`, `Transport` |

Every slot also takes `Custom`, which holds what the baba draws itself. A slot shows anything else as an error that names what it takes.

A part reads the slot layout around it for its defaults. A `Row` is one dense line in an `Outline`, a picture in a `Strip` and a passage in a `Transcript`. A `Button` with an icon shows only the icon in a bar and also its words in a `Document`. A property that the baba sets wins over the default. Dialogs, popovers and menus stand outside the layout that opened them.

The side lies on the dark ground. Beside it lies one raised sheet, the open object, and everything that belongs to the object stands inside it:

```text
┌ title ⌄ ──┐ ╭ title ⌄ ───────────────────────────╮
│ (search)  │ │ (search, toolbar, actions) ┬ title ─┤
│ side      │ │ work                       │ (top)  │
│           │ ├ dock ──────────────────────┤        │
└───────────┘ ╰────────────────────────────┴────────╯
```

The header is one line over the work and the inspector. A thin line parts the inspector from the work, and another one the dock. The inspector has a heading of its own under the header. A list in the `work` slot is itself the object: its filters and settings stand in its bar.

Side, work and inspector are three **scopes**. Each has a title, and under it what it holds. Its **bar** is the one line of controls that act on that scope: a search, a toolbar, actions and refresh. The bar floats, raised by its shadow and rounded, without a border, over the upper edge of its own scope and never over another one. What scrolls starts below the bar and then passes under it. What does not scroll, such as a `Stage`, stays below it.

| Scope | Has a bar when | Its bar holds |
| --- | --- | --- |
| Side | `top` of its layout is a search or a toolbar | These, what acts on the chosen rows, and refresh |
| Work | The level gives a `toolbar`, or `top` of its `List` or `Document` is a search or a toolbar | All of these in one bar, `actions` and refresh |
| Inspector | `top` of its layout is a search or a toolbar | These and its `actions` |

A bar is as high as its controls with 4 px around them: 36 px for controls of 28 px, and 48 px for those of 40 px on a touch screen. The first and the last control keep the same 4 px to its ends, and so do neighbors to each other, so a round button sits evenly in the round end. A `Toolbar` outside a layout has the same height. The room under a bar, the fade and the column titles follow from that height.

A scope without a bar keeps its actions and refresh in its title line. A `SearchField` or a `Toolbar` counts when it is `top` itself or stands in a fragment there. Anything else in `top`, such as `FileTabs` or a `Segmented`, is no part of the bar and stays in its place above what scrolls. A layout inside another layout has no bar and keeps its `top` above its content.

The room in the scope and the width of its controls alone decide which of two forms a scope has:

| Form | When | Beside the title | State |
| --- | --- | --- | --- |
| Bar | The bar has something to show: its controls fit, or it holds a search or the actions of the side | An arrow that hides the bar and shows it again | Hidden or shown, remembered by each scope of a baba |
| Button | Everything in the bar would fold | Three dots that open the controls in a popover | Open only until the person leaves it or the form changes |

Neither form knows the state of the other. A scope too narrow for its bar shows the three dots also when the bar was hidden in a wide one, and also when it starts out narrow. Opening and closing them changes nothing about the bar. Once the bar fits, it is shown or hidden as the person left it, and the popover is gone.

A hidden bar takes no room. A search that is under way then stays visible beside the title and can be cleared there. Hidden controls keep their state and their keys. When one of them opens something, such as settings from the action search, the bar is shown for that visit.

A title line and a bar never wrap. The controls stand in the line while they fit. Otherwise those that act on the scope fold together behind one button with three dots, which opens them in a popover as a list with their names. A search always stays in the bar, and in the side the actions and refresh do too. A title keeps up to 10rem, a search 6.5rem, and where a bar would hold nothing but the button, the button stands beside the title and the bar takes no room. Whether they fit follows from their own width and not from the width of the window. The controls are the same ones in both places: what was typed, chosen or started in them stays, and their keys and the action search go on working while they are folded. The toolbar of the work also stays from one object to the next.

While the inspector takes the place of the work in a narrow place, the bar of the work is away with it, and the actions and refresh of the object stand in the title line.

`Column` holds one object at a time. Its title stands over the content and scrolls with it, because it is often a sentence. The other two name the object in the header of the sheet.

| Width of the place | `Studio` shows |
| --- | --- |
| From 1080 px | Side, and the sheet with work, dock and inspector |
| From 720 px | Side, and the sheet with work and dock. While the inspector is open in the sheet, the side is hidden. |
| Below | The side or the sheet. In the sheet the inspector takes the place of the work, and the dock stays under both. |

`Split` shows both slots from 720 px and one of them below.

The title line of the side is as high as the header of the sheet. Side and inspector share how they are sized and hidden. The edge of each drags between 200 and 520 px, and a double click brings back 288 px. Dragged below half of the smallest width it is hidden. The edge then waits at the border of the page, where a click or a drag brings it back. The button that hides a sidebar keeps its place on the screen: the upper left corner for the side, the upper right corner for the inspector. The button of the inspector always stands in the header of the sheet, and that of the side while the side is hidden. Width and visibility are kept for each baba.

The title line of the side holds its title, which is no link, or a `Select` given as `scope`: what the side leads through, such as one of several courses.

A side fits its content into its width and scrolls only down. A name that is too long fades out at its end. The fact beside a name, such as a count, is left out where the name would keep less than 5rem. A `Segmented` without room for all its words keeps those of the chosen option and shows the icons of the others.

In a list, such as a `Tree`, `Rows`, a menu or the options of a `Select`, a name that is cut also shows its rest. When the mouse rests on its row for 0.6 seconds, the name runs through its place at an even pace, waits at its end, and starts again. Both ends fade as far as something lies behind them, so the last word is sharp when it arrives. When the mouse leaves the row, presses it or the name changes, it stands at its start again at once. A name that fits never moves. The list of open babas in the HUD does the same. Nothing moves on touch or for a person who asked for reduced motion. A row with a name that can run has no tooltip that repeats it, only one for what the row leaves out. With reduced motion the tooltip says the name too.

What scrolls fades out over 1rem at each edge that has more behind it, down and across. The fade grows with the distance to that end, so an end that is reached and content that fits are sharp. It follows the scroll range itself: content that arrives, a resize and a list that draws only the rows in view need nothing more. Bars and controls around the scrolling part, its scrollbars and column titles that stay in view keep their edge. A scrolling part that has the keyboard focus itself shows its outline in place of the fade.

Scrollbars down and across are the same: a thin, quiet thumb without arrows or a track. They show while their part scrolls and while the pointer is over the strip where they stand, and leave shortly after. Their strip keeps its room, so nothing moves. A bar that is dragged stays. On a touch screen the system draws its own.

A toolbar that floats over a scrolling part moves that edge. At the start the content stands under the toolbar. Scrolled, it fades out at the lower edge of the toolbar, and nothing shows above that edge or beside the toolbar. Column titles stay right under it. What the keyboard, a search or a link brings into view stops below all of them. When the toolbar is collapsed or comes back, a scrolled list keeps its rows where they are. Work that does not scroll takes the height that the toolbar leaves.

The work stays loaded while the slots around it change. A level of a `Studio` can give its `Stage` as `stage`. It then also stays loaded while another layout stands in the `work` slot. A level with `keep` has one work for all its objects: a page that runs in it, such as an app, stays loaded from one object to the next.

A level of a `Studio` can be `beside`: an object chosen in the work of the level above. That work stays on the screen, and the inspector shows the chosen object at every width. Closing the inspector leaves the level.

## Interaction

An **action** is one thing the person can do to an object: its name, icon, key, whether it can run now and why not, its [consequence](tools.md#consequences), and the question it asks first. A baba declares it once. The menu on right click, the menu button, the toolbar, the key and the action search all read that declaration.

| What happens | Where it stands | How it ends |
| --- | --- | --- |
| One action out of several | Menu | Closes with the choice |
| Settings that are tried out while the work changes | Popover | Stays until the person leaves it |
| Something that costs money, cannot be undone or reaches other people | Dialog | An answer |
| One value is wrong | In its field | The value is right |
| A button was refused | Beside that button | The next click or a dismissal |
| Unsaved work | A bar over the end of its slot | Save or discard |
| A long job, a lasting problem, a way back | Notice | The job ends, the person closes it, or some seconds pass |
| It worked and shows | Nowhere | |

An action with a consequence says so at the end of its row in the menu and in the action search. Its question names the action and tells the sentences of the consequence. A baba can put its own words there, such as the length of this video.

Menus, selects and popovers share one surface, one height of a row and one side for the mark of the choice. They open and close without motion.

**Settings** in a popover read as a short inspector in two columns. Each `Section` has a strong title, and a thin line across the whole popover parts it from the one before. Under the title every line has one height, with its muted name at the start and its value after it. A choice fills the value column, a switch stands at its end, and words start where a choice starts. The buttons of a value are outlined and stand together at the end of its line. When a value and its buttons do not fit beside each other, the buttons go to the next line and the value stays whole. The name of the popover is that of its button and is not repeated in it. The popover is 20rem wide, or as wide as the window leaves, and scrolls when it is higher than the room beside its button. On a touch screen its lines are 40 px high.

A **picker** is a `Select`: one choice out of several, found by typing. It opens with a field over its options, at the chosen one. Every typed word narrows them, without regard to case and accents. The arrows walk, Enter chooses, and Escape or Tab closes and gives the focus back to the button. A letter typed on the closed button opens it with that letter. While it is open, its button keeps a surface and an outline of its own and its arrow points up, wherever the pointer is. A picker that can make options offers to create one under the typed name, and only when no option has it. That offer is a row that the person has to choose. Enter goes to it first and takes it with the second press, so that a typing mistake creates nothing.

A row of a `Tree` has one place for an icon. In a row that opens, that one icon also says whether it is open. In `fileTree`, a closed folder passes into an open one. Any other row that opens shows a caret that turns. A baba can give a row two icons of its own, or one icon and how it looks while open. It can also say how the one leaves, how the other enters and how long that takes. Without a duration the change is instant, and always for a person who asked for reduced motion. In a row that is a place too, the icon only folds and the rest of the row selects and opens.

A **notice** floats in the lower right corner of the work and moves nothing. In a narrow place it takes the width. A notice that offers a way back leaves by itself, but not while the pointer or the focus is on it.

A menu that was opened on an object marks its row. The keys it shows act on that object while it is open. Otherwise the keys act on the object that is open in the work.

The menu of the item that is selected in a `Tree` also stands behind three dots in the bar over that tree. It is the same menu as on the row, asked for when it opens, and it starts with the name of the item. The button is there while the tree holds the selected item and that item has actions. A search that leaves the item out takes the button away, and a folder that is closed over it does not.

A control that is off can say why. It then keeps its place in the order of the keyboard.

The **action search** lists every action that is declared on the page at that moment: those on the open object, the settings, what is not saved and the panels of the layout. `mod+shift+p` opens it over the baba, and typing narrows it. A choice closes it and starts the action as its menu would, with the same question first. An action that is off and says why stays in the list with its reason. A menu inside a menu is listed as its path, such as "Size, Compact". The search of Voss with `mod+k` finds babas and views, and never actions.

## Browser connection

Voss serves the document of the baba [as the page](hud.md#switching) and puts the HUD into it. The document has a dedicated channel to the host. A browser-only application can omit the SDK. A connected application loads `/_/sdk.js` and waits for `voss.ready`. [Its operations and its network](hud.md#what-a-page-may-do) are limited to its own.

| Existing interface | Contract |
| --- | --- |
| `voss.frame.current()` | Snapshot of decoded query fields. One value is a string, repeated values form an ordered list. |
| `voss.frame.update(patch, options)` | Merge fields, remove keys set to `null` and preserve omitted keys. `replace: true` replaces the current entry. |
| `voss.frame.url(patch)` | The complete address of the view with fields changed, to copy. Opens nothing. |
| `voss.frame.subscribe(listener)` | Notify after effective navigation, including Back and Forward. Returns an unsubscribe function. |
| `voss.open(url)` | Navigate to an addressed view, including another baba. An address of another site opens in a new tab while a click is in effect. |
| `voss.hud.describe(description, frame)` | Associate a title and optional attention signals with the visit that produced them. Stale descriptions are ignored. |
| `voss.hud.dirty(value)` | Report unsaved edits that only the document holds. Leaving the page, closing the baba or locking then asks first. |
| `voss.storage.get/set` | Read and write private data scoped to the installed baba. |

The [current host bridge](monorepo.md#current-operation-boundary) exposes [typed tool bindings](tools.md#first-implementation-profile) alongside specific reads and writes. The browser receives a client binding. Tool implementations, native credentials and private files remain outside public assets.

## Composition

The editor can combine timeline reads, preview controls and export status. The monitor can use the same status operation on its own. Both can call operations from other installed skills when authorized.

A drag can update hundreds of local frames before one save. The save carries the expected source revision. If another client saved first, the source can report a conflict. The editor retains the local cut for comparison. Back changes the perspective. Reverting a saved cut is a separate domain operation.

A baba can support continuous human work with no agent present. An agent can perform the same domain operations with no browser present. The two clients share resource identities and tool semantics. Neither depends on a transcript of the other's gestures.
