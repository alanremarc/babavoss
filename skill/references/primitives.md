# Primitive Sets Library & Visual Craft

Solve every UI control with `babavoss/kit` (bundled shadcn primitives + 2-layer layout namespaces + state helpers) and `lucide-react` icons + Tailwind utilities. If you need an uncommon primitive not bundled in the kit, build a tiny surface-local component. Install extra libraries in `<skill>/surface/` (`bun add NAME`) only when the primary artifact genuinely needs a specialized renderer.

## 1. Bundled kit primitive sets (`babavoss/kit`)

Zero extra install required — all styled with kit theme tokens, compact sidekick density, and conventions:

| Set | Exports | Use for |
|---|---|---|
| **Layouts (L1 & L2)** | `Frame`, `Sidebar`, `Content`, `Header`, `Toolbar`, `useSidebar`, `useNarrow` | Composing screens (`Frame.Split`, `Frame.Canvas`, `Frame.Sheet`, `Content.Table`, `Content.Error`, `Sidebar.Field`, `Header.Title`, etc. — see `layouts.md`). |
| **State & Inspector** | `usePref`, `useInspector`, `readPref`, `writePref` | Typed worktree-shared layout prefs (`usePref(key, initial)`) and `useInspector(port, onControl)` (snapshots only when Edit Mode is active; preserves `status`) so custom widgets publish a concise summary, facts, handles, and live controls to Edit Mode while mounted. Use React `useState`/Context for ephemeral UI state. |
| **Actions & toggles** | `Button` (supports `tip` prop for instant tooltip + `aria-label`), `Toggle`, `ToggleGroup`, `ToggleGroupItem` | One primary action at most (`variant="default"`); keep toolbar actions `<Button variant="ghost" size="icon-sm" tip="…">`. |
| **Inputs & pickers** | `Input`, `Textarea`, `Switch`, `Checkbox`, `Slider` (`onValueCommit`), `Select*`, `Sidebar.Scrub` (`onCommit`) | Forms, boolean toggles, enum pickers, sliders, and scrubbable numeric fields. |
| **Overlays & disclosure** | `Tooltip*`, `Popover*`, `DropdownMenu*`, `ContextMenu*`, `Dialog*` | On-demand controls (Level 2 disclosure), right-click context menus (`ContextMenu*`), file/command menus (`Header.Menu`), inline pickers, and short creation forms. `Shell` wraps all tabs in `TooltipProvider`; tooltips are non-interactive and dismiss immediately on mouseout. Prefer `useShell().confirm(...)` for confirmations so dialogs escape iframe clipping. |
| **Feedback & empty** | `Alert*`, `Badge`, `Empty*`, `Content.Empty`, `Content.Error` | Inline errors with exact detail (e.g. compiler line numbers), minimal status signals, quiet empty states. |
| **Splits & theme** | `ResizablePanelGroup`, `ResizablePanel`, `ResizableHandle`, `cn`, `derive`, `PRESETS`, `presetOf`, `varsOf` | Custom draggable splits and theme token derivation. |
| **Icons** | `lucide-react` | Prefer crisp icons with `Button tip="…"` over verbose text buttons (`size-glyph` in compact rows/bars). |

## 2. Visual craft rules

- **Flat hairline hierarchy (max 3 planes, no nested cards):**
  1. **Base (`bg-background`):** Primary stage or document.
  2. **Recessed (`bg-sidebar`, `bg-foreground/[0.04]`–`[0.08]`):** Sidebars, active rows, borderless search/scrub fields.
  3. **Floating (`bg-popover border shadow-sm`):** Strictly for `Popover`, `DropdownMenu`, `Dialog`, narrow drawers, floating panels, and `Toolbar.Floating`.
  Never wrap every section or item in bordered `bg-card rounded-xl shadow` boxes — use 1px hairlines (`border-b`, `divide-y divide-border/60`) and negative space.
- **Color restraint (95% neutral, 5% signal):** Never hard-code hex/rgb/hsl colors. Use kit tokens (`background`, `foreground`, `sidebar`, `popover`, `muted`, `muted-foreground`, `primary`, `secondary`, `accent`, `destructive`, `success`, `warning`, `info`, `border`, `input`, `ring`, `chart-1`…`chart-5`). For canvases/charts/shaders, sample live CSS variables via `getComputedStyle(document.documentElement)` and re-sample when `useConventions().mode` or `useShell().appearance` changes.
- **Typography & tabular numbers:** Use the kit type scale (`text-large`, `text-body`, `text-meta`, `text-badge`; `text-title` for a page's own title and `text-figure` for a counted number — always `rem`, never literal `px`). Differentiate by contrast (`text-foreground` vs. `text-muted-foreground`) rather than oversized headings. A member's face is `Face` from `babavoss/ui`, in the session's colour for that name. Always apply `font-mono tabular-nums` to counts, timings, slider/scrub values, coordinates, and line numbers.
- **Conventions & scoped CSS:** Honor `useConventions()` (`motion`, `scale`, `side`, `mode`) and CSS variants (`motion-safe:`, `motion-reduce:`, `side-left:`, `side-right:`, `dark:`). Freeze animated shaders/transitions when `motion === "reduced"`. Put surface-only CSS in `ui/styles.css` (merged automatically into the surface's Tailwind v4 bundle — do not import it from `index.tsx`). Add `@source "../node_modules/NAME";` only if a third-party library relies on Tailwind utilities.

## 3. Prescribed domain renderer sets (`bun add NAME` in `surface/`)

Install only what the primary artifact genuinely requires:

| Domain set | Library | Notes |
|---|---|---|
| **Large data tables (500+ rows / complex filtering)** | `@tanstack/react-table` | Use kit `Content.Table` first for ordinary tables; reach for TanStack Table when you need complex faceting or virtualized columns. |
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
