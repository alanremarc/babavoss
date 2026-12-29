# Conventional Voss UI

## Start with the shared stack

Use React 19, strict TypeScript and Tailwind CSS 4. Import icons from `lucide-react`. The HUD and babas use the same local shadcn-style primitives, built on Radix UI. The host serves Inter and the SDK. No CDN, runtime package installation or server process belongs to a baba.

The installed skill includes two browser-ready layouts, `assets/starter` for inspection and `assets/reader` for reading. To try either without build tools, copy the folder to a new `skills/<package>/babas/<name>` under the personal directory reported by voss-install. Restart the managed player and use `~/.local/bin/voss list`. Leave the distributed copy untouched. A custom build of the React source requires the monorepo toolchain.

From the checkout root, choose a new directory and run

```sh
bun run new:baba examples/editorial/babas/explorer
bun run check
```

The command creates a working inspector. Append `reader` to choose a reading layout. It refuses to overwrite an existing directory. Edit `main.tsx` and name the views in `views.json`. Keep the HTML shell. Rebuild just that baba with `bun run build:babas examples/editorial/babas/explorer`. Restart Voss once for a newly discovered folder. For ordinary changes, reload after building.

## Compose a view

Import from `@voss/baba` in this repository. The alias resolves to TypeScript source at build time.

| Need | Component or hook |
| --- | --- |
| Start the document | `mount(<App />)` waits for the SDK and follows system appearance |
| Select and navigate | `useFrame()`, `field(frame, key)`, `update(patch, replace)` |
| Observe a resource | `useResource(() => voss.host.read<Document[]>("items"))` returns data, busy, waiting, error and refresh. The host must grant the operation. |
| Describe the captured view | `useDescription(frame, { title, attention })` |
| Read a collection | `Reader` with `navigationLabel`, `navigation(close)`, `toolbar`, optional `outline(close)` and the main document as children |
| Navigate inside a document | `JumpList` with `id`, `title`, `items`, `current` and `onSelect` |
| Filter inside a rail | `SearchField` with `placeholder`, `search` and `onSearch`, above `Collection` |
| Search and narrow | `Workspace` provides the search field, Radix navigation groups, mobile picker and actions |
| Compose a page without a category rail | `Page` with `id`, `title`, `context`, `faces` and `controls`, holding a `Split` with `list`, `open` and `onBack` |
| Write a moment | `when(value)` in a row, `exactly(value)` as its title, `lasting(ms)` for a duration |
| Choose an object | `Collection` gives keyed rows, arrow keys, persistent selection and a stable scroll area |
| Inspect and edit | `Detail`, `DetailHeader`, a `pane` body and `Footer` |
| Explain an icon | `Button` accepts `hint` and an optional `shortcut`. Supply an accessible name independently. `Hint` wraps other focusable controls. |
| Offer secondary actions | `Collection` accepts `menu(id)` returning actions with `label`, Lucide `icon` and `run`. `ActionMenu` wraps a custom trigger. |
| Compare many objects by several facts | `Table`, `TableRow`, `TableHead` and `TableCell`. A row with `onClick` holds a button in its first cell and carries `data-object`. |
| Inspect a row without leaving the table | `Sheet` with `title`, `description` and `onClose` |
| Act or confirm | `Button`, `Input`, `Picker`, `Segmented`, `Dialog`, `DialogContent`, `DialogTitle` and `DialogDescription` |

Keep data shapes, validation, selection rules and resource writes inside the baba. Use the same ID for the row, the selected detail and its URL field. Pass a resource identity as the second argument of `useResource` when the selected object determines what to read. A changed identity invalidates the previous result. Keep private drafts in React state. Report pending edits through `voss.hud.dirty`.

Keep the primary action available directly. Right-click and Shift+F10 act on the targeted row. Preserve normal text editing menus. Use `busy` to prevent duplicate work and `waiting` to show progress after a short delay. Keep the existing view visible while refreshing the same resource.

## Presentation

- Use semantic Tailwind utilities such as `bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border-subtle` and `bg-accent`. The shared theme supplies both palettes. Keep class names statically discoverable.
- Use `text-sm` for 12px rows, `text-base` for 13px controls and short details, 14–16 px for sustained reading, `text-lg` for 17px titles and `text-xs` for metadata. Align figures with `tabular-nums`. Pair status colors with words.
- For a chart, use `ChartContainer`, `ChartTooltip` and `ChartTooltipContent` from `@voss/baba` around Recharts, with `var(--chart-1)` for a single series. Turn animation off.
- Rows and controls are pills. Groups of rows use rounded corners and spacing in place of borders. Inside a popover or a menu, rows have slightly rounded corners, and only the first and the last follow the corners of the panel.
- The floating avatar starts in the lower left corner. End a leading column with the `avatar-room` utility. `Workspace`, `Split` and `Reader` already do.
- Take the layout people know from other tools: figures, then a chart, then a table for an overview, and a list with details for inspection. Invent a form only when the usual one cannot show the data.
- Start with a dominant object and its nearest relationships. Align controls with the object they change. Reserve icon and label space across states. Keep keyboard focus, scroll and pending input through refreshes.
- Use Radix dialogs for consequential changes. In the sandbox handle clicks and key events explicitly. Render external text as React text. Leave Ctrl+K and ⌘K to Voss.

## Verification

Run `bun run build:player`, `bun run check` and `bun run test:player`. Verify direct links, Back, an unavailable selection, keyboard navigation, loading and interrupted edits. Inspect desktop, 320px and 390px widths in both palettes with scrollbars visible. Keep generated `assets/build/` out of Git.
