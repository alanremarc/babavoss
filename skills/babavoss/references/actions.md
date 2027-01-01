# Actions, settings and messages

The person works in a baba for hours. The same thing is therefore done in the same place in all of them.

| What happens | Use | Never |
| --- | --- | --- |
| Something is done to an object | `useActions`, `menu` of its rows, `Action` for the frequent ones | A button in every row |
| Settings are tried out while the work changes | `Settings` | A menu that closes after each |
| It costs money, cannot be undone or reaches other people | `consequence` of the action, from its tool | A question before something that can be undone |
| It is done at once and can be undone | `notify` with `undo` | A question |
| One value is wrong | `error` of its `Field` | A sentence over the form |
| Something is typed and not saved | `unsaved` of `Properties` or `Transcript` | Save as an icon in the title |
| A button is refused | Nothing, `Action` shows the words of the tool | An own message |
| A job runs, or a problem lasts | `Notice` in the `work` | A line that pushes the work down |
| It worked, and the person sees it | Nothing | "Saved" |

## Declare the actions of an object once

Write one function that gives the actions of an object by its ID. The open object gets its keys from it, and every row its menu:

```tsx
const actionsOf = (id: string): MenuAction[] => [
  { label: "Play from here", icon: Play, shortcut: "space", disabled: !ready && "The phone is not ready", run: () => play(id) },
  { label: "Copy link for the agent", icon: Copy, shortcut: "c", divider: true, run: () => void copy(linkTo({ scene: id })) },
]
const actions = useActions(actionsOf(open))
// <Tree menu={actionsOf} />, <Menu label="More" actions={actions} />, <Action {...actions[0]} />
```

- Order them by use. What takes away comes last, after a `divider`, with `danger`.
- Name the action by what it does to the object: "Play from here", "Remove". A row that turns something on or off has `checked`.
- `disabled` as a text says why, in three or four words. The action keeps its place, so that the hand finds it again. Leave out what never applies to this kind of object.
- A key is one letter without `mod`, on the object that is open. Inside a menu it acts on the object of the menu. `mod+b`, `mod+alt+b`, `mod+k` and `mod+shift+p` are taken, and so are `mod+enter` and `mod+s` where something can be saved.
- Two or three frequent actions also stand in the toolbar. The rest is behind "More".
- A title line and the bar over a slot never wrap. What does not fit folds behind three dots and is listed there by name. So give a control of your own that shows only an icon an `aria-label`, and never build a second, narrow toolbar.
- The person can hide the whole bar where it fits. Where it does not, three dots stand beside the title instead, hidden bar or not. Keys and the action search reach the controls in every case, so build no second way to them and no layout of your own for narrow places.
- Ctrl+Shift+P searches everything that `useActions` was given, the settings and the unsaved work. Name an action so that it is understood there, without its object in view: "Play from here", not "Play" beside a picture. Put what is worth finding into `useActions` even when it has no key.
- `useKeys` is for keys that are no action on an object, such as Escape.

## Consequences

The tool says once what its caller must know first, and the action takes it over. The row then ends with "costs", "reaches others" or "for good", and the question comes by itself: the label with a question mark, and the sentence of the tool.

```tsx
{ label: "Transcribe the video", icon: Captions, consequence: tools.videos.transcribe.consequence, run: () => tools.videos.transcribe({ path }) }
```

- Add `confirm: { detail: "ElevenLabs charges by the length, here 4:10." }` where the baba knows more than the tool, such as the price of this one. Give a `title` only where the label makes no good question.
- `confirm` alone is for a consequence that depends on the object or the choice, such as Production in a `Segmented`.
- [How a tool declares it](browser.md#a-tool-with-a-consequence)

## Settings

`Settings` stays open while its values change. The filter of a list is one too: put it beside the `SearchField` with `size="icon"`, and `pressed` while it hides something. In the title of a `Section` it has `size="icon-sm"`.

- Group them in `Section`, each about one thing, and name every line with a `Field` for what can be changed or `Facts` for what can only be read. The popover lines them up by itself, so add no width, gap or divider.
- Put the actions on a value behind it, in `<Inline between>` with the value first and the buttons in an `Inline` of their own. One or two short words each: "Restart", "Build again".
- Do not repeat the name of the popover as a title in it.

## Unsaved work

Give `count`, `save` and `discard`, and `blocked` with the first thing that is wrong, such as "Task needs text". Discard drops everything at once. Let it return what brings the draft back, and the person can undo it. Read the draft of that moment then, because others may have been typed since.

When a line changed on disk meanwhile, say in its field what the file says now, and call the button "Replace". Lines that the person did not touch follow the file.

## Messages in the corner

`Notice` stands there while it is rendered, so render it under a condition. `busy` is for work that runs and has a "Stop". The others can be closed. Give the one thing that helps as an action, such as "Start again". `notify` is for one moment. Without `undo` it is only right for something nobody can see, such as a copied link.

While a new version of the work is made, keep the old one in view and say it in the corner.
