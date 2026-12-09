---
name: canvas
description: "Show the person a visual explanation in Baba Voss, and render it to inspect a preview."
---

# Canvas

Save one self-contained HTML file per canvas with a lowercase kebab-case name. Save drafts to `.local/canvases/` and canvases that belong in Git to `canvases/`.

Start with [the example canvas](../../../canvases/canvas-workflow.html). The viewer injects its shared stylesheet.

- Use `.canvas` for the page and `<section id="lowercase-kebab-case">` for each step or topic someone may want to link to.
- Build diagrams inside `.canvas-figure` with semantic HTML for nodes and labels, and CSS for layout that reflows at narrow widths. Use inline SVG for connectors or shapes that need precise geometry. Hide decorative SVG from assistive technology and give standalone SVG an accessible name.
- Use `.canvas-callout` for context that affects the reader's decision, `.canvas-grid` for responsive columns, and `.canvas-card` for a bordered group.
- Use `pre > code` for snippets and add `.canvas-diff` with `ins` and `del` for a diff. Wrap semantic tables in `.canvas-table` for horizontal scrolling.
- Use the kit's color variables and embed images as data URLs. The document runs as static HTML and CSS.

Open this skill's live Canvas surface in Baba Voss (`baba open canvas`, or `bunx babavoss open .agents/skills/canvas/surface`) and read the canvas at its listed path. Call the offered `render` action with `width=0 mode=tab` to use the last visible Canvas viewport and appearance. If the tab has not reported its size, the preview uses a neutral light theme at 900 CSS pixels. Use `width=390` for a narrow check when the canvas uses columns or a wide diagram. Open the PNG named in the notice and read the view's `preview.diagnostics` for browser messages and clipping. The render uses local Chrome or Chromium. `BABAVOSS_CANVAS_CHROME` can name its executable in the runtime environment.

When sharing a reviewed canvas, highlight its path or one of its listed section paths to bring it forward. Give the person the direct link so they can return to it.
