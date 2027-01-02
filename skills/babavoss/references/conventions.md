# Conventions

## Start

| | In the repository of Voss | In another repository |
| --- | --- | --- |
| New baba | `bun run new:baba examples/<package>/babas/<name>`, with `reader` at the end for documents | Copy `assets/column` or `assets/reader` of this skill to `skills/<package>/babas/<name>` |
| Its tools | `bun run build:tools --checkout examples/<package>` | From the repository of Voss, `bun run build:tools --grant …`, as [the browser contract](browser.md) says |
| Types | `bun run check` | `tsc` with the configuration below |
| Tests | `bun run build:player`, `bun run test:player` | A script with Playwright against a private Voss |

For a throwaway, use `bun run new:baba .local/babas/<name>` in this checkout, or copy a starter there in a registered project. Check that Git ignores it. Open the link directly or reload Home. Restart Voss for a new packaged baba or a new grant. A changed baba only needs a reload.

## Compose

Everything comes from `voss`: hooks, layouts, parts and controls. The page layouts, `Form` and `Markdown` carry the way between screens, unsaved input and text from outside, so look there first. [voss.d.ts](voss.d.ts) lists every export with its purpose and its props. The folder `babas/design-system/examples` of this skill holds one short example for each.

| Between the parts | How |
| --- | --- |
| Arrangement and words | `Stack`, `Inline`, `Grid`, `Section`, `Card`, `Text` and `Prose` with named steps for space, size and tone |
| An icon | `import { Star } from "lucide-react"` |
| Own component | Plain React anywhere among the children |
| Own style | `style`, or a CSS file imported beside `main.tsx`. Every part takes `className`. Use the variables of the theme, such as `var(--muted-foreground)` and `var(--accent)`, which follow both palettes. |
| A package | `package.json` in the folder of the baba, then `bun add <name>`. React always comes from Voss. |
| A file as text or picture | `import text from "./notes.md?raw"`, `import cover from "./cover.png"` |

The class names inside the framework are not part of it and change. Tailwind works in a baba that runs its own Tailwind build and imports the resulting CSS file.

The parts carry the density, both palettes and the keyboard. An own component is right where the content needs a form that no part has, such as a waveform.

A failing part shows its message and the rest of the screen stays. Wrap a risky component in `Safe` to keep the failure smaller.

## Check types

Voss removes types without checking them. In another repository add `typescript`, `@types/react` and `lucide-react` as development packages and a `tsconfig.json` that includes the type file of this skill, then run `tsc`.

```json
{
  "compilerOptions": { "strict": true, "noEmit": true, "jsx": "react-jsx", "module": "preserve", "target": "esnext" },
  "include": ["**/*.tsx", "<this skill>/references/voss.d.ts"]
}
```

## State and data

Navigate with `useFrame()`, `field()` and `update()`. Read with `useResource(() => tools.films.list())`. Keep data shapes, validation, selection rules and resource writes inside the baba. Use the same ID for the row, the selected detail and its URL field. Pass a resource identity as the second argument of `useResource` when the selected object determines what to read. A changed identity invalidates the previous result. Keep what the person types in a `Form`, or in `useDraft` when it stands on the screen. Offer Save while its `changed` is true, and give what was saved to its `saved` afterwards. Both keep it when the view changes and tell Voss about it.

Pass what a screen reads as `reads`. The screen then refreshes it, says when it waits and shows what went wrong. A tool that refuses in a sentence needs no wording in the baba. A button that calls a tool is an `Action`, which shows a refusal beside itself and can ask first.

What the person can do to an object is declared once, as [actions](actions.md) say. Use `busy` to prevent duplicate work and `waiting` to show progress after a short delay. Keep the existing view visible while refreshing the same resource.

## Presentation

- `Text` is 13 px by default. Use `read` for sustained reading, `title` for a heading inside a screen and `note` for metadata. Pair a tone with words: `danger` for what went wrong or is late, `success` for what works again.
- `Diagram` draws a description in Mermaid, such as a flowchart, a sequence or a schema. Mark nodes with `:::now`, `:::done`, `:::ahead` and `:::bad` and leave other colors to the theme. Check the result: a mistake shows in place of the diagram.
- `BarChart` covers a count per day or per name. For another form install Recharts, use `var(--chart-1)` for a single series and turn animation off.
- Rows and controls are pills. A group of rows is set apart by its title and spacing. It needs no card and no border. Menus, selects and popovers bring their own surface.
- The floating avatar says which baba is open, so a baba never shows its own. `Mark` stands for another baba, such as in a list that opens it. The avatar starts in the lower left corner and the layouts leave room for it.
- Text that must stay on one line is a `Text` with `truncate`. It fades out where it does not fit, as in every part. Write no `text-overflow: ellipsis`.
- What scrolls is a `Scroll` or the layout of a slot. Both fade out where there is more, so draw no shadow or arrow there.
- Take the form people know from other tools: a list, a detail, a table, a plain chart. Invent one only when the usual form cannot show the data.
- Align controls with the object they change. Reserve icon and label space across states. Keep keyboard focus, scroll and pending input through refreshes.
- Every view follows the light or dark desktop. Take colors from the theme, or write both as `light-dark(#fff, #111)`. A canvas or a package that takes a theme by name asks `usePalette`. Never hardcode a white or black surface.
- Embed a page with `Page`, which hides it until it has loaded. A frame of your own starts white in a dark desktop unless its document has `<meta name="color-scheme" content="light dark">`.
- Give an `iframe` its `srcDoc` once the content is known, never an empty one first. Chrome can leave it blank.
- Handle clicks and key events explicitly, because forms cannot submit. Render external text as React text or with `Markdown`. Leave Ctrl+K and ⌘K to Voss.

## Verification

To look at a baba, start a private Voss beside the managed one with `BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0 ./dist/voss serve`. It prints its address. Choose **Use an access token** and enter the content of `voss.token` in that data directory. Without real data, make up objects with dates relative to today, including a late one, an empty one and one with a long name.

Verify direct links, Back, an unavailable selection, keyboard navigation, loading and interrupted edits. Take screenshots with a `deviceScaleFactor` of 1 and wait for a frame after a change. Look at every screen at 400 px beside a chat, then at desktop, 320px and 390px widths in both palettes with scrollbars visible.
