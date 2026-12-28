# Conventional Voss UI

## Start with the shared stack

Use React 19, strict TypeScript and Tailwind CSS 4. Import icons from `lucide-react`. The HUD and babas use the same local shadcn-style primitives, built on Radix UI. The host serves Inter and the SDK. No CDN, runtime package installation or server process belongs to a baba.

From the checkout root, choose a new directory and run

```sh
bun run new:baba examples/editorial/babas/explorer
bun run check
```

The command creates a working inspector. It refuses to overwrite an existing directory. Edit `main.tsx` and name the views in `views.json`. Keep the HTML shell. Rebuild just that baba with `bun run build:babas examples/editorial/babas/explorer`. Restart Voss once for a newly discovered folder. For ordinary changes, reload after building.

## Compose a view

Import from `@voss/baba` in this repository. The alias resolves to TypeScript source at build time.

| Need | Component or hook |
| --- | --- |
| Start the document | `mount(<App />)` waits for the SDK and follows system appearance |
| Select and navigate | `useFrame()`, `field(frame, key)`, `update(patch, replace)` |
| Observe a resource | `useResource(() => voss.host.read<Document[]>("items"))` returns data, busy, error and refresh. The host must grant the operation. |
| Describe the captured view | `useDescription(frame, { title, attention })` |
| Search and narrow | `Workspace` provides the search field, Radix navigation groups, mobile picker and actions |
| Choose an object | `Collection` gives keyed rows, arrow keys, persistent selection and a stable scroll area |
| Inspect and edit | `Detail`, `DetailHeader`, a `pane` body and `Footer` |
| Act or confirm | `Button`, `Input`, `Picker`, `Segmented`, `Dialog`, `DialogContent`, `DialogTitle` and `DialogDescription` |

Keep data shapes, validation, selection rules and resource writes inside the baba. Use the same ID for the row, the selected detail and its URL field. Pass a resource identity as the second argument of `useResource` when the selected object determines what to read. A changed identity invalidates the previous result. Keep private drafts in React state. Report pending edits through `voss.hud.dirty`.

## Presentation

- Use semantic Tailwind utilities such as `bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border-subtle` and `bg-accent`. The shared theme supplies both palettes. Keep class names statically discoverable.
- Use `text-sm` for 12px rows, `text-base` for 13px reading, `text-lg` for 17px titles and `text-xs` for metadata. Align figures with `tabular-nums`. Pair status colors with words.
- Start with a dominant object and its nearest relationships. Align controls with the object they change. Reserve icon and label space across states. Keep keyboard focus, scroll and pending input through refreshes.
- Use Radix dialogs for consequential changes. In the sandbox handle clicks and key events explicitly. Render external text as React text. Leave Ctrl+K and ⌘K to Voss.

## Verification

Run `bun run build:player`, `bun run check` and `bun run test:player`. Verify direct links, Back, an unavailable selection, keyboard navigation, loading and interrupted edits. Inspect desktop, 320px and 390px widths in both palettes with scrollbars visible. Keep generated `assets/build/` out of Git.
