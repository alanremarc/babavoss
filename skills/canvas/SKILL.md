---
name: canvas
description: Show the person a spatial board in Baba Voss — positioned widgets, each a tree of standard or custom React views driven by live board state, with edges, drill-down links and layout checks. Use to lay out a diagram or an explanation in space.
---

# Canvas

A board (`*.canvas.json`) is a wall of widgets; each widget renders a `view` tree from the standard library or a custom `.tsx` view.

## Operating

1. Run `baba open canvas`, then `baba /canvas`. Read `baba /canvas/views` before you write a `view`: it lists every type and its props.
2. `create_board`, then add widgets with `place_near` at the board's path (`baba /canvas/boards/local/<slug> place_near …`), which names the board, so a board's actions take no `source=` or `name=`: give an `anchor` and a `relation` (the first widget on an empty board takes `anchor=` empty), and `w=0 h=0` sizes the widget from its view, so you need no geometry. `markdown` is the shorthand for a quick note.
3. Show a view only in some states with `when: { state: "mode", eq: "before" }` (`eq`, `neq`, `in`, `truthy`, `falsy`); a control writes state through its `bind` prop.
4. For a large board, write `<name>.canvas.json` on disk: the surface watches it and checks it.
5. When the board is done, `baba / show at=/canvas/boards/local/<slug>`.

## Composition principles

- **One question per wall:** Keep each board scannable (≤ 12 primary widgets); drill deeper via `link`.
- **Salience hierarchy:** Reserve `salience="foreground"` for the 1–3 pivotal widgets; use `salience="background"` for supporting context.
- **Prefer stdlib + custom `.tsx` over raw HTML:** Compose `Stack`/`Grid`/`Metric`/`BarList`/`Table`/`Diff`/`Sequence` for structured exhibits, and drop a `.tsx` file in `views/` whenever custom visual logic helps comprehension.
- **Clean geometry:** Check `layout.overlaps`, `layout.straddling`, and `layout.crossings` in the board view; run `resolve_overlaps` if anything collides.
