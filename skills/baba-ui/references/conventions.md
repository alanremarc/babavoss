# Conventional Voss UI

## Start with the shared stack

Use React 19, strict TypeScript and Tailwind CSS 4. Import icons from `lucide-react`. The HUD and babas use the same local shadcn-style primitives, built on Radix UI. The host serves Inter and the SDK. No CDN, runtime package installation or server process belongs to a baba.

The installed skill includes three browser-ready layouts, `assets/levels` for one object at a time, `assets/reader` for reading and `assets/starter` for a permanent list with an inspector. To try one without build tools, copy the folder to a new `skills/<package>/babas/<name>` under the personal directory reported by voss-install. Restart the managed player and use `~/.local/bin/voss list`. Leave the distributed copy untouched. A custom build of the React source requires the monorepo toolchain.

From the checkout root, choose a new directory and run

```sh
bun run new:baba examples/editorial/babas/explorer
bun run check
```

The command creates a working example with one screen per object. Append `reader` or `inspector` for the other layouts. It refuses to overwrite an existing directory. Edit `main.tsx` and name the views in `views.json`. Keep the HTML shell and change its title. Rebuild just that baba with `bun run build:babas examples/editorial/babas/explorer`. Restart Voss once for a newly discovered folder. For ordinary changes, reload after building.

## Compose a view

Import from `@voss/baba` in this repository. The alias resolves to TypeScript source at build time.

| Need | Component or hook |
| --- | --- |
| Start the document | `mount(<App />)` waits for the SDK and follows system appearance |
| Select and navigate | `useFrame()`, `field(frame, key)`, `update(patch, replace)` |
| Observe a resource | `useResource(() => voss.host.read<Document[]>("items"))` returns data, busy, waiting, error and refresh. The host must grant the operation. |
| Describe the captured view | `useDescription(frame, { title, attention })` |
| Show one object | `Screen` with `id` as `project/<package>/<name>`, `place`, `title`, `detail`, `back`, `actions` and `error` |
| Lead to related objects | `Rows` with `title`, `empty`, `more` and `onMore`, holding a `Row` with `id`, `title`, `detail`, `value` and `onOpen` for each |
| List the attributes of an object | `Facts` with `rows` |
| Read a collection | `Reader` with `navigationLabel`, `navigation(close)`, `toolbar`, optional `outline(close)` and the main document as children |
| Navigate inside a document | `JumpList` with `id`, `title`, `items`, `current` and `onSelect` |
| Filter inside a rail | `SearchField` with `placeholder`, `search` and `onSearch`, above `Collection` |
| Search and narrow | `Workspace` provides the search field, Radix navigation groups, mobile picker and actions |
| Compose a page without a category rail | `Page` with `id`, `title`, `context`, `faces` and `controls`, holding a `Split` with `list`, `open` and `onBack` |
| Write a moment | `when(value)` in a row, `exactly(value)` as its title, `lasting(ms)` for a duration. `day(value)` for a date without a time, such as a due date. |
| Choose an object | `Collection` gives keyed rows, arrow keys, persistent selection and a stable scroll area |
| Inspect and edit | `Detail`, `DetailHeader`, a `pane` body and `Footer` |
| Explain an icon | `Button` accepts `hint` and an optional `shortcut`. Supply an accessible name independently. `Hint` wraps other focusable controls. |
| Offer secondary actions | `Collection` accepts `menu(id)` returning actions with `label`, Lucide `icon` and `run`. `ActionMenu` wraps a custom trigger. |
| Compare many objects by several facts | `Table`, `TableRow`, `TableHead` and `TableCell`. A row with `onClick` holds a button in its first cell and carries `data-object`. |
| Act or confirm | `Button`, `Input`, `Picker`, `Segmented`, `Dialog`, `DialogContent`, `DialogTitle` and `DialogDescription` |

Keep data shapes, validation, selection rules and resource writes inside the baba. Use the same ID for the row, the selected detail and its URL field. Pass a resource identity as the second argument of `useResource` when the selected object determines what to read. A changed identity invalidates the previous result. Keep private drafts in React state. Report pending edits through `voss.hud.dirty`.

Keep the primary action available directly. Right-click and Shift+F10 act on the targeted row. Preserve normal text editing menus. Use `busy` to prevent duplicate work and `waiting` to show progress after a short delay. Keep the existing view visible while refreshing the same resource.

## Presentation

- Use semantic Tailwind utilities such as `bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border-subtle` and `bg-accent`. The shared theme supplies both palettes. Keep class names statically discoverable.
- Use `text-sm` for 12px rows, `text-base` for 13px controls and short details, 14–16 px for sustained reading, `text-lg` for 17px titles and `text-xs` for metadata. Align figures with `tabular-nums`. Pair status colors with words: `text-destructive` for what went wrong or is late, `text-success` for what works again.
- For a chart, use `ChartContainer`, `ChartTooltip` and `ChartTooltipContent` from `@voss/baba` around Recharts, with `var(--chart-1)` for a single series. Turn animation off.
- Rows and controls are pills. A group of rows is set apart by its title and spacing. It needs no card and no border. Inside a popover or a menu, rows have slightly rounded corners, and only the first and the last follow the corners of the panel.
- The floating avatar starts in the lower left corner. End a leading column with the `avatar-room` utility. `Screen`, `Workspace`, `Split` and `Reader` already do.
- Take the form people know from other tools: a list, a detail, a table, a plain chart. Invent one only when the usual form cannot show the data.
- Align controls with the object they change. Reserve icon and label space across states. Keep keyboard focus, scroll and pending input through refreshes.
- Use Radix dialogs for consequential changes. In the sandbox handle clicks and key events explicitly. Render external text as React text. Leave Ctrl+K and ⌘K to Voss.

## Verification

To look at a baba, start a private Voss beside the managed one with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0 ./dist/voss serve`. It prints its address. Choose **Use an access token** and enter the content of `voss.token` in that data directory. Without real data, make up objects with dates relative to today, including a late one, an empty one and one with a long name.

Run `bun run build:player`, `bun run check` and `bun run test:player`. Verify direct links, Back, an unavailable selection, keyboard navigation, loading and interrupted edits. Look at every screen at 400 px beside a chat, then at desktop, 320px and 390px widths in both palettes with scrollbars visible. Keep generated `assets/build/` out of Git.
