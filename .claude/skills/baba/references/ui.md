# Designing Baba Voss Surface UIs

Read this guide before designing or building any surface's model, views, or React UI (`ui/index.tsx`).

## What a Baba surface is

Baba Voss runs as a **narrow sidekick pane** beside the harness chat (typically `420px–760px` wide, sometimes wider when docked). Its job is not to mimic a standalone SaaS app or ticketing system — its job is to make shared state **scannable, inspectable, and directly manipulable** while the **conversation stays in the harness chat**.

- **Minimal by default:** Start with the fewest views and controls that show what is true now and let the person inspect or adjust it. Add structure only when real data demands it.
- **No fake chat/handoff ceremony on the surface:** The conversation already lives in the harness chat. Do **not** put bureaucratic workflow buttons like *"Submit for review"*, *"Send to agent"*, or *"Request review"* on a surface. Actions belong on the surface only when they directly mutate real domain state or run real domain work.
- **Zero redundant chrome:** The shell already provides the tab strip, theme, light/dark mode, and navigation shortcuts. Start directly with a thin `WorkbenchToolbar` and the content/stage.
- **No decorative bloat:** Skip hero banners, marketing padding, fake KPI card walls, and hard-coded colors. Every element earns its pixels.

## Resource-based models & addressable URIs (OOUX)

Design the surface around **domain objects (resources)**, not abstract "screens" or wizard steps (e.g. `Shader`, `Issue`, `Draft`, `Experiment`, `Canvas`).

1. **Every object has a clean, addressable URI:** Give each resource a stable, readable route (`at: "/aurora"` or `at: "/items/12"`) and include `at` on list rows so selection, links, refreshes, and `/ show at=…` land directly on it.
2. **One-click copyable URI with confirmation:** Because discussion happens in the harness chat, put a clickable URI chip on the active resource (typically in `WorkbenchToolbar` or its header) that copies `${address}${resource.at}` (using `address` from `useTab()`) to the clipboard and briefly confirms (`CheckIcon` + `"Copied"` for ~1.5s). The pasted URI works verbatim in chat and in `baba <URI>`.
   ```tsx
   const { address } = useTab()
   const [copied, setCopied] = useState(false)
   const uri = `${address}${item.at}`

   const copyUri = () => {
     void navigator.clipboard?.writeText(uri).then(() => {
       setCopied(true)
       setTimeout(() => setCopied(false), 1500)
     })
   }
   ```
3. **State lives on the object:** Show an object's key facts and relationships directly on the object — consistent across sidebar rows and detail panes.
4. **Targeted, state-bound actions:** Offer small, direct actions on the specific object and only when valid right now (e.g. tuning parameters, toggling a domain state, retrying a failed command, deleting). Avoid generic "Edit everything" forms and disabled buttons.
5. **Coherent object grammar:** Keep the same nouns and action names across `src/surface.ts`, the text view, and `ui/index.tsx`.

## Sidekick-first responsive layouts

Design **narrow-first** (`420px–640px`), then let wider panes breathe. Measure the tab container with `useNarrow(640)` from `babavoss/kit/index.ts` (uses `ResizeObserver`, not window width) and CSS container queries (`@container`).

### Rule 1: Sidebars are resizable AND hideable — never stack 2 columns into 1

Never turn a `[sidebar | main]` layout into a stacked `[sidebar on top / main below]` single column on narrow widths.

- **Always hideable:** Provide a `PanelLeftIcon` toggle button in `WorkbenchToolbar` so the person can hide/show the sidebar at **any** width (wide or narrow) to give full room to the main view.
- **Wide (`!narrow`, `>= 640px`):** When open, render the sidebar inside a **`ResizablePanelGroup`** (`ResizablePanel` + `ResizableHandle` from `babavoss/kit/index.ts`, respecting `side-left:` / `side-right:`) so the person can drag-resize the split freely.
- **Narrow (`narrow`, `< 640px`):** Start collapsed (`drawerOpen = false`). Toggling opens the sidebar as an **overlay drawer** over the content that dismisses on item select, `Escape`, or backdrop click.

```tsx
const [rootRef, narrow] = useNarrow(640)
const [sidebarOpen, setSidebarOpen] = useState(true)
const [drawerOpen, setDrawerOpen] = useState(false)
const open = narrow ? drawerOpen : sidebarOpen
const toggleSidebar = () => (narrow ? setDrawerOpen((v) => !v) : setSidebarOpen((v) => !v))

return (
  <div ref={rootRef} className="relative flex h-full min-h-0 flex-1 overflow-hidden">
    {narrow && drawerOpen && (
      <div className="absolute inset-0 z-30 flex">
        <Sidebar className="w-60 border-r shadow-lg" onSelect={() => setDrawerOpen(false)} />
        <button type="button" aria-label="Close sidebar" className="flex-1 bg-background/60 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)} />
      </div>
    )}
    {!narrow && sidebarOpen ? (
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel defaultSize="28%" minSize="18%" maxSize="45%">
          <Sidebar className="h-full border-r" />
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel minSize="45%">
          <Main open={open} onToggleSidebar={toggleSidebar} />
        </ResizablePanel>
      </ResizablePanelGroup>
    ) : (
      <Main open={open} onToggleSidebar={toggleSidebar} />
    )}
  </div>
)
```

### Rule 2: Lean draggable canvas + toolbar for big preview areas

For visual previews, shaders, diagrams, canvases, or media inspection, **do not** trap the preview in a small fixed-aspect box surrounded by scrolling form blocks:

- **Full-bleed draggable stage:** Fill the main area (`relative min-h-0 flex-1 overflow-hidden cursor-grab active:cursor-grabbing`) and support **pointer-drag panning** (plus wheel zoom and a one-click reset view button in the toolbar when zoomed/panned).
- **Toolbar pattern:** Keep every control — sidebar toggle, resource title + copyable URI chip, view/code switch, parameter `Popover`s, and direct actions — in a single thin **`WorkbenchToolbar`** along the top so the canvas stays clean and unobstructed.

### Canonical layout archetypes

Pick the simplest pattern that fits the surface:

1. **Toolbar + lean draggable canvas (`WorkbenchToolbar` + full-bleed stage):** Best for shaders, visual previews, diagrams, node graphs, and interactive canvases. Parameters and source live in compact toolbar `Popover`s or a view toggle (`WorkbenchSegments`), never crowding the stage.
2. **Resizable/hideable sidebar + toolbar + canvas/document:** Best for collections of resources (shaders, drafts, runs, files). Resizable via `ResizablePanelGroup` when wide, hideable at any width, and overlay drawer below `640px`.
3. **Toolbar + single scrolling document (`WorkbenchToolbar` + `WorkbenchPage`):** Best for reviewing a single spec, diff, or build log.
4. **Route drill-down (`/` list ↔ `/items/:id` detail):** Best when the list itself is dense (tables/filters). Clicking a row navigates to its route; the detail toolbar shows `← Back` + copyable URI.

### Scrolling & density rules

- Keep `h-full min-h-0 flex-1 overflow-hidden` on the surface root so only the intended pane scrolls (never double vertical scrollbars).
- Keep toolbars and list rows compact (`h-bar`, `h-row`, `text-body`, `text-meta`).
- Put secondary controls, parameter sliders, and source inspectors in popovers or toggles rather than permanently eating vertical canvas height.

## Prescribed libraries

Install surface-specific packages inside `.baba/` with `bun add NAME`. Prefer these well-maintained, React 19 / ESM-friendly libraries instead of hand-rolling complex widgets or pulling obscure packages:

| Need | Library | Notes |
|---|---|---|
| **Primitives & layouts** | `babavoss/kit/index.ts`, `lucide-react` | Already bundled — install nothing. Includes `ResizablePanelGroup`, `Popover`, `Dialog`, `WorkbenchToolbar`, `WorkbenchSidebar`, `useNarrow`. |
| **Data tables** | `@tanstack/react-table` | Headless sorting, filtering, column sizing; style with kit tokens. |
| **Large lists / logs (500+ rows)** | `@tanstack/react-virtual` | Smooth scrolling without DOM bloat. |
| **Markdown & prose** | `react-markdown` + `remark-gfm` | Render docs, notes, and agent writeups cleanly. |
| **Syntax highlighting** | `shiki` | Use `shiki/core` + `shiki/engine/javascript` + specific lang/theme imports to keep bundles small and synchronous. |
| **Text / code diffs** | `diff` (or `@pierre/diffs`) | Unified diffs for narrow panes; split diffs only when `!narrow`. |
| **Charts** | `recharts` (standard) · `echarts` (dense / scientific) · `d3` (custom SVG) | Always size via container (`ResponsiveContainer` / `ResizeObserver`), never fixed pixel widths. |
| **Node graphs & flows** | `@xyflow/react` | Pipelines, state machines, architecture graphs; built-in pan/zoom canvas. |
| **Diagrams from text** | `mermaid` | Flowcharts, sequence, and ER diagrams from declarative text. |
| **2D interactive canvas** | `konva` + `react-konva` (or native Canvas2D) | Annotations, spatial boards, pan/zoom 2D editors. |
| **3D scenes & shaders** | `three` + `@react-three/fiber` + `@react-three/drei` | 3D scenes, custom `ShaderMaterial`, post-processing. For lightweight single-pass fragment shaders without a 3D scene graph, use raw WebGL2 or `twgl.js`. |
| **Drag & drop / sorting** | `@dnd-kit/core` + `@dnd-kit/sortable` | Accessible reordering and lane movement. |

## Styling, theming & conventions

- **Theme tokens only:** Never hard-code hex/rgb/hsl colors. Use kit tokens (`background`, `foreground`, `sidebar`, `card`, `popover`, `muted`, `muted-foreground`, `primary`, `secondary`, `accent`, `destructive`, `success`, `warning`, `info`, `border`, `input`, `ring`, `chart-1`…`chart-5`).
- **Canvas, charts & shaders:** Read live CSS variables from `getComputedStyle(document.documentElement)` (and re-read when `useConventions().mode` changes) so charts, canvases, and shaders match the person's active light/dark theme.
- **Type scale:** Use `text-badge`, `text-meta`, `text-body`, `text-large` (and `rem` headings, never `px`).
- **Conventions:** Honor `useConventions()` (`motion`, `scale`, `side`, `rail`, `mode`) and CSS variants (`motion-safe:`, `motion-reduce:`, `side-left:`, `side-right:`, `dark:`). Pause or freeze animated shaders and transitions when `motion === "reduced"`.
- **Scoped CSS:** Put custom rules in `ui/styles.css` (auto-`@scope`d to the surface's tabs — do not import it from `index.tsx`). If a third-party package relies on Tailwind utility classes, add `@source "../../../node_modules/NAME";` to `ui/styles.css`.
