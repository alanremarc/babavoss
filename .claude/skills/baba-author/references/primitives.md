# Primitive Sets Library & Visual Craft

Solve every UI control with `babavoss/kit/index.ts` (bundled shadcn primitives + 2-layer layout namespaces) and `lucide-react` icons + Tailwind utilities. Install specialized domain libraries in `.baba/` (`bun add NAME`) only for specialized renderers.

## 1. Bundled kit primitive sets (`babavoss/kit/index.ts`)

Zero extra install required — all styled with kit theme tokens and conventions:

| Set | Exports | Use for |
|---|---|---|
| **Layouts (L1 & L2)** | `Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`, `useSidebar`, `useNarrow`, `readPref`, `writePref` | Composing screens and worktree-shared UI prefs (see `layouts.md`). |
| **Actions & toggles** | `Button`, `Toggle`, `ToggleGroup`, `ToggleGroupItem` | One primary action at most (`variant="default"`); keep toolbar actions `ghost`/`outline` icon buttons with tooltips. |
| **Inputs** | `Input`, `Textarea`, `Sidebar.Scrub` | Forms, inline edits, and scrubbable numeric parameters. |
| **Overlays & disclosure** | `Tooltip`, `TooltipTrigger`, `TooltipContent`, `Popover`, `PopoverTrigger`, `PopoverContent`, `DropdownMenu*`, `Dialog*` | On-demand controls (Level 2 disclosure), inline pickers, short creation/delete confirmations. `Shell` wraps all tabs in `TooltipProvider`; tooltips are non-interactive and dismiss immediately on mouseout. |
| **Feedback & empty** | `Alert`, `AlertTitle`, `AlertDescription`, `AlertAction`, `Badge`, `Empty*` | Inline errors with exact detail (e.g. compiler line numbers), minimal status signals, quiet empty states. |
| **Splits & theme** | `ResizablePanelGroup`, `ResizablePanel`, `ResizableHandle`, `ThemePicker`, `cn`, `derive`, `PRESETS` | Custom draggable splits and theme inspection. |
| **Icons** | `lucide-react` | Prefer crisp icons with `Tooltip` over verbose text buttons (`size-glyph` in compact rows/bars). |

## 2. Visual craft rules

- **Flat hairline hierarchy (max 3 planes, no nested cards):**
  1. **Base (`bg-background`):** Primary stage or document.
  2. **Recessed (`bg-sidebar`, `bg-foreground/[0.04]`–`[0.08]`):** Sidebars, active rows, borderless search/scrub fields.
  3. **Floating (`bg-popover border shadow-sm`):** Strictly for `Popover`, `DropdownMenu`, `Dialog`, narrow drawers, floating panels, and `Toolbar.Floating`.
  Never wrap every section or item in bordered `bg-card rounded-xl shadow` boxes — use 1px hairlines (`border-b`, `divide-y divide-border/60`) and negative space.
- **Color restraint (95% neutral, 5% signal):** Never hard-code hex/rgb/hsl colors. Use kit tokens (`background`, `foreground`, `sidebar`, `popover`, `muted`, `muted-foreground`, `primary`, `secondary`, `accent`, `destructive`, `success`, `warning`, `info`, `border`, `input`, `ring`, `chart-1`…`chart-5`). For canvases/charts/shaders, sample live CSS variables via `getComputedStyle(document.documentElement)` and re-sample when `useConventions().mode` or `useShell().appearance` changes.
- **Typography & tabular numbers:** Use the kit type scale (`text-large`, `text-body`, `text-meta`, `text-badge` — always `rem`, never literal `px`). Differentiate by contrast (`text-foreground` vs. `text-muted-foreground`) rather than oversized headings. Always apply `font-mono tabular-nums` to counts, timings, slider/scrub values, coordinates, and line numbers.
- **Conventions & scoped CSS:** Honor `useConventions()` (`motion`, `scale`, `side`, `rail`, `mode`) and CSS variants (`motion-safe:`, `motion-reduce:`, `side-left:`, `side-right:`, `dark:`). Freeze animated shaders/transitions when `motion === "reduced"`. Put surface-only CSS in `ui/styles.css` (auto-`@scope`d to the surface's tabs — do not import it from `index.tsx`). Add `@source "../../../node_modules/NAME";` only if a third-party library relies on Tailwind utilities.

## 3. Prescribed domain renderer sets (`bun add NAME` in `.baba/`)

Install only what the primary artifact genuinely requires:

| Domain set | Library | Notes |
|---|---|---|
| **Data tables** | `@tanstack/react-table` | Headless sorting/filtering/columns styled with Tailwind & kit tokens inside `Content.List`. |
| **Large lists / logs (500+ rows)** | `@tanstack/react-virtual` | Smooth scrolling without DOM bloat. |
| **Markdown & prose** | `react-markdown` + `remark-gfm` | Render docs, specs, and writeups cleanly inside `Content.Prose`. |
| **Syntax highlighting** | `shiki` | Use `shiki/core` + `shiki/engine/javascript` + specific lang/theme imports for small, synchronous bundles. |
| **Text / code diffs** | `diff` (or `@pierre/diffs`) | Unified diff on narrow panes; `Content.Split` side-by-side when wide. |
| **Charts** | `recharts` (standard) · `echarts` (dense/scientific) · `d3` (custom SVG) | Size via container (`ResizeObserver`), never fixed widths. |
| **Node graphs & flows** | `@xyflow/react` | Pipelines, state machines, architecture graphs inside `Frame.Canvas` / `Content.Stage`. |
| **Diagrams from text** | `mermaid` | Flowcharts, sequence, and ER diagrams from declarative text. |
| **2D interactive canvas** | `konva` + `react-konva` (or native Canvas2D) | Spatial boards, annotations, pan/zoom 2D editors inside `Frame.Canvas`. |
| **3D scenes & shaders** | `three` + `@react-three/fiber` + `@react-three/drei` | 3D scenes and post-processing; use raw WebGL2 or `twgl.js` for lean single-pass fragment shaders. |
| **Drag & drop / sorting** | `@dnd-kit/core` + `@dnd-kit/sortable` | Accessible list and lane reordering. |
