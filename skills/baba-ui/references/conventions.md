# Conventional Voss UI

## Surface

Start with system text at 15px, a serif page title and a small monospaced location label. Use the optional `/voss/ui.css` tokens `--ink`, `--dim`, `--line`, `--paper`, `--card`, `--wash`, `--accent` and `--bad`. They follow the system color scheme. A bespoke canvas can use the tokens without inheriting the layout.

| Situation | Composition |
| --- | --- |
| Search and inspect | A labeled search field, count, stable rows and a detail panel. Keep unmatched IDs visible as missing. |
| Compare | Put like quantities on the same baseline with units, dates and the origin of the sample. |
| Edit | Persistent title and primary action. Keep the error beside the failed operation and the local text intact. |
| Narrow viewport | Stack list and detail. Constrain list height and keep the selected item reachable by touch. |

## Building blocks

Use a `wrap stack` main area. A `bar actions` row wraps controls. A `split` places a `rows` list beside a `box stack` inspector. Mark selection with both visual state and an accessible name or pressed state. Use `primary` for one action. Pair color with words for status.

The sandbox supports ordinary buttons and input events. Catch Enter explicitly where submission is appropriate. Render source text through textContent. Use inline confirmation for a consequential change. Keep the page usable with no mouse and with browser zoom.

## Verification

Exercise a long title, missing item, empty search, failed refresh and an interrupted save. Tab through every action and verify the focus ring. Compare desktop with 390px width in both color schemes. A filter keystroke can replace history. A deliberate selection should add an entry. Back returns to the previous focus without writing the resource.
