# Designing Baba Voss Surface UIs

Read this guide before designing or building any surface's model, views, or React UI (`ui/index.tsx`).

## What a Baba surface is

Baba Voss runs as a **narrow sidekick pane** beside the conversation (typically `420px–760px` wide, sometimes wider when docked). Its job is not to mimic a standalone SaaS dashboard — its job is to make shared state **scannable, reviewable, and actionable in one click**.

- **Minimal by default:** Start with the fewest views and controls that answer "what is true now?" and "what decision or action is next?" Add structure only when real data demands it.
- **Review-first:** Optimize for reading diffs, inspecting artifacts, checking status, and approving/steering agent work — not sprawling CRUD forms.
- **Zero redundant chrome:** The shell already provides the tab strip, theme, light/dark mode, and navigation shortcuts. Start directly with the surface's content or a single thin `WorkbenchToolbar`.
- **No decorative bloat:** Skip hero banners, marketing padding, fake KPI card walls, and hard-coded colors. Every element earns its pixels.

## Resource-based models & targeted actions (OOUX)

Design the surface around **domain objects (resources)**, not abstract "screens" or wizard steps (e.g. `Issue`, `Draft`, `Check`, `Experiment`, `Canvas`).

1. **Every object has identity and a route:** Give each resource a stable `at` path (`/items/:id`) and include `at` on list rows so selection, links, refreshes, and `/ show at=…` land directly on it.
2. **State lives on the object:** Show an object's status, key facts, and links to related objects wherever it appears — consistent across list rows, sidebars, and detail views.
3. **Targeted, state-bound actions:** Offer small, meaningful actions on the specific object and only when valid in its current state (`approve` / `request_changes` when `status === "review"`, `retry` when `status === "failed"`). Prefer explicit state transitions over generic "Edit everything" modals or disabled buttons.
4. **Coherent object grammar:** Keep the same nouns, status vocabulary, and action names across `src/surface.ts`, the text view, and `ui/index.tsx` so the agent and person talk about the exact same thing.

## Sidekick-first responsive layouts

Design **narrow-first** (`420px–640px`), then let wider panes breathe. Measure the tab container with `useNarrow(640)` from `babavoss/kit/index.ts` (uses `ResizeObserver`, not window width) and CSS container queries (`@container`).

### Critical rule: collapse the sidebar — never stack 2 columns into 1

Never turn a `[sidebar | main]` layout into a stacked `[sidebar on top / main below]` single column on narrow widths. Vertical stacking buries the active content below the list and creates awkward nested scrollbars.

- **Wide (`!narrow`, e.g. `>= 640px`):** Show a persistent `WorkbenchSidebar` (`w-52`–`w-60`, honoring `side-left:` / `side-right:` conventions) beside the `min-w-0 flex-1` content pane — or `ResizablePanelGroup` when both panes hold dense content.
- **Narrow (`narrow`, `< 640px`):** **Collapse the sidebar** into a toggle button in `WorkbenchToolbar` (`PanelLeftIcon`) that opens the sidebar as an **overlay drawer** over the content, closing on item select, `Escape`, or backdrop click.

```tsx
const [rootRef, narrow] = useNarrow(640)
const [drawerOpen, setDrawerOpen] = useState(false)

return (
  <div ref={rootRef} className="relative flex h-full min-h-0 flex-1 overflow-hidden">
    {!narrow && <Sidebar />}
    {narrow && drawerOpen && (
      <div className="absolute inset-0 z-30 flex">
        <Sidebar className="w-60 shadow-lg" onSelect={() => setDrawerOpen(false)} />
        <button type="button" aria-label="Close sidebar" className="flex-1 bg-background/60 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)} />
      </div>
    )}
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <WorkbenchToolbar label="Controls">
        {narrow && <Button size="icon-xs" variant="ghost" aria-label="Toggle sidebar" onClick={() => setDrawerOpen((v) => !v)}><PanelLeftIcon /></Button>}
        …
      </WorkbenchToolbar>
      <WorkbenchPage>…</WorkbenchPage>
    </div>
  </div>
)
```

### Canonical layout archetypes

Pick the simplest pattern that fits the surface:

1. **Toolbar + single pane (`WorkbenchToolbar` + `WorkbenchPage`):** Best for reviewing one artifact, document, diff, or build log.
2. **Collapsible sidebar + detail (`WorkbenchSidebar` + `WorkbenchToolbar` + `WorkbenchPage`):** Best for collections of resources where the person jumps rapidly between items. Collapses to an overlay drawer below `640px`.
3. **Route drill-down (`/` list ↔ `/items/:id` detail):** Best when the list itself is rich (tables, cards, filters). Clicking an item navigates to its route; the detail view shows a `← Back` button in `WorkbenchToolbar`. Zero horizontal crowding on narrow panes.
4. **Full-bleed stage + compact controls (`relative min-h-0 flex-1 overflow-hidden`):** Best for interactive 2D canvases, node graphs, shaders, or visual previews, with a thin `WorkbenchToolbar` or floating pill controls.

### Scrolling & density rules

- Keep `h-full min-h-0 flex-1 overflow-hidden` on the surface root so only the intended pane scrolls (never double vertical scrollbars).
- Keep headers, toolbars, and list rows compact (`h-bar`, `h-row`, `text-body`, `text-meta`).
- Put long or secondary details in expandable sections, popovers, or child routes rather than crowding the overview.

## Prescribed libraries

Install surface-specific packages inside `.baba/` with `bun add NAME`. Prefer these well-maintained, React 19 / ESM-friendly libraries instead of hand-rolling complex widgets or pulling obscure packages:

| Need | Library | Notes |
|---|---|---|
| **Primitives & layouts** | `babavoss/kit/index.ts`, `lucide-react` | Already bundled — install nothing. Use kit primitives before adding anything else. |
| **Data tables** | `@tanstack/react-table` | Headless sorting, filtering, column sizing; style with kit tokens. |
| **Large lists / logs (500+ rows)** | `@tanstack/react-virtual` | Smooth scrolling without DOM bloat. |
| **Markdown & prose** | `react-markdown` + `remark-gfm` | Render docs, notes, and agent writeups cleanly. |
| **Syntax highlighting** | `shiki` | Accurate highlighting synced to light/dark mode. |
| **Text / code diffs** | `diff` (or `@pierre/diffs`) | Unified diffs for narrow panes; split diffs only when `!narrow`. |
| **Charts** | `recharts` (standard) · `echarts` (dense / scientific) · `d3` (custom SVG) | Always size via container (`ResponsiveContainer` / `ResizeObserver`), never fixed pixel widths. |
| **Node graphs & flows** | `@xyflow/react` | Pipelines, state machines, architecture graphs; include `@source` or CSS as needed. |
| **Diagrams from text** | `mermaid` | Flowcharts, sequence, and ER diagrams from declarative text. |
| **2D interactive canvas** | `konva` + `react-konva` (or native Canvas2D) | Annotations, spatial boards, custom 2D editors. |
| **3D scenes & shaders** | `three` + `@react-three/fiber` + `@react-three/drei` | 3D scenes, custom `ShaderMaterial`, post-processing. For lightweight single-pass fragment shaders without a 3D scene graph, use raw WebGL2 or `twgl.js`. |
| **Drag & drop / sorting** | `@dnd-kit/core` + `@dnd-kit/sortable` | Accessible reordering and lane movement. |

## Styling, theming & conventions

- **Theme tokens only:** Never hard-code hex/rgb/hsl colors. Use kit tokens (`background`, `foreground`, `sidebar`, `card`, `popover`, `muted`, `muted-foreground`, `primary`, `secondary`, `accent`, `destructive`, `success`, `warning`, `info`, `border`, `input`, `ring`, `chart-1`…`chart-5`).
- **Canvas, charts & shaders:** Read live CSS variables from `getComputedStyle(document.documentElement)` (and re-read when `useConventions().mode` changes) so charts, canvases, and shaders match the person's active light/dark theme.
- **Type scale:** Use `text-badge`, `text-meta`, `text-body`, `text-large` (and `rem` headings, never `px`).
- **Conventions:** Honor `useConventions()` (`motion`, `scale`, `side`, `rail`, `mode`) and CSS variants (`motion-safe:`, `motion-reduce:`, `side-left:`, `side-right:`, `dark:`). Pause or freeze animated shaders and transitions when `motion === "reduced"`.
- **Scoped CSS:** Put custom rules in `ui/styles.css` (auto-`@scope`d to the surface's tabs — do not import it from `index.tsx`). If a third-party package relies on Tailwind utility classes, add `@source "../../../node_modules/NAME";` to `ui/styles.css`.
