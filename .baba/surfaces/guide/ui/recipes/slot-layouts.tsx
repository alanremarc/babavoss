// Live interactive previews for Layer 2 `sidebar/*` (tree, inspector, list) and `toolbar/*` (floating) recipes.
import { useState } from "react"
import { CopyPlusIcon, FileCode2Icon, Grid3x3Icon, HandIcon, Maximize2Icon, MousePointer2Icon, Trash2Icon } from "lucide-react"
import { Button, cn, Header, Sidebar, Toolbar, Tooltip, TooltipContent, TooltipTrigger } from "babavoss/kit/index.ts"
import { GraphInspector, type CanvasPrefs, type GraphEdge, type GraphNode } from "./inspector.tsx"
import { PreviewFrame } from "./preview-box.tsx"

export function SidebarTreeRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [active, setActive] = useState("/src/runtime.ts")

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <div className="flex min-h-0 flex-1 bg-background">
        <div className="flex w-60 shrink-0 flex-col border-r bg-sidebar">
          <header className="flex h-bar items-center border-b px-3 text-body font-semibold">Project</header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <Sidebar.Tree label="Tree specimen">
              <Sidebar.Group label="src" count={3}>
                <Sidebar.Group label="core" depth={1} count={2}>
                  <Sidebar.Item
                    depth={2}
                    label="runtime.ts"
                    active={active === "/src/runtime.ts"}
                    icon={<FileCode2Icon aria-hidden className="size-glyph shrink-0 opacity-70" />}
                    onClick={() => setActive("/src/runtime.ts")}
                  />
                  <Sidebar.Item
                    depth={2}
                    label="surface.ts"
                    active={active === "/src/surface.ts"}
                    icon={<FileCode2Icon aria-hidden className="size-glyph shrink-0 opacity-70" />}
                    onClick={() => setActive("/src/surface.ts")}
                  />
                </Sidebar.Group>
                <Sidebar.Item
                  depth={1}
                  label="index.ts"
                  active={active === "/src/index.ts"}
                  icon={<FileCode2Icon aria-hidden className="size-glyph shrink-0 opacity-70" />}
                  onClick={() => setActive("/src/index.ts")}
                />
              </Sidebar.Group>
              <Sidebar.Group label="spec" count={1}>
                <Sidebar.Item
                  depth={1}
                  label="surface.spec.ts"
                  active={active === "/spec/surface.spec.ts"}
                  icon={<FileCode2Icon aria-hidden className="size-glyph shrink-0 opacity-70" />}
                  onClick={() => setActive("/spec/surface.spec.ts")}
                />
              </Sidebar.Group>
            </Sidebar.Tree>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center p-6 text-center">
          <span className="font-mono text-body text-foreground">{active}</span>
          <span className="mt-1 text-meta text-muted-foreground">Collapse folders to see indent guides &amp; counts</span>
        </div>
      </div>
    </PreviewFrame>
  )
}

const DEMO_NODES: readonly GraphNode[] = [
  { id: "gateway", group: "edge", title: "Gateway", kind: "http", status: "live", x: 40, y: 120, w: 136, timeoutMs: 1500, retries: 2, concurrency: 8, batchMs: 0, optional: { rateLimit: "240" } },
  { id: "runtime", group: "core", title: "Runtime", kind: "actor", status: "live", x: 220, y: 184, w: 148, timeoutMs: 1000, retries: 0, concurrency: 16, batchMs: 15, optional: { note: "Generation CAS" } },
]
const DEMO_EDGES: readonly GraphEdge[] = [{ from: "gateway", to: "runtime" }]

export function SidebarInspectorRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [mode, setMode] = useState<"none" | "single" | "multi">("single")
  const [nodes, setNodes] = useState<GraphNode[]>(() => DEMO_NODES.map((n) => ({ ...n, optional: { ...n.optional } })))
  const [canvasPrefs, setCanvasPrefs] = useState<CanvasPrefs>({ grid: true, snap: false, gridSize: 20 })
  const selectedIds = mode === "none" ? [] : mode === "single" ? ["runtime"] : ["gateway", "runtime"]

  return (
    <PreviewFrame
      viewport={viewport}
      onViewport={setViewport}
      extra={
        <Header.Segments
          label="Selection state"
          options={[
            { id: "none", label: "0 selected" },
            { id: "single", label: "1 selected" },
            { id: "multi", label: "Multi (Mixed)" },
          ]}
          value={mode}
          set={setMode}
        />
      }
    >
      <div className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto bg-foreground/[0.02] p-4">
        <div className="w-68 overflow-hidden rounded-lg border bg-popover shadow-sm">
          <header className="flex h-bar items-center justify-between border-b px-2.5 text-body font-semibold">
            <span>Inspector</span>
            <span className="font-mono text-meta font-normal text-muted-foreground">{mode}</span>
          </header>
          <GraphInspector
            nodes={nodes}
            defaults={DEMO_NODES}
            edges={DEMO_EDGES}
            selectedIds={selectedIds}
            canvasPrefs={canvasPrefs}
            onUpdateCanvas={(patch) => setCanvasPrefs((p) => ({ ...p, ...patch }))}
            onResetLayout={() => setNodes(DEMO_NODES.map((n) => ({ ...n, optional: { ...n.optional } })))}
            onUpdateNodes={(ids, updater) => setNodes((list) => list.map((n) => (ids.includes(n.id) ? updater(n) : n)))}
            onAlign={() => {}}
            onFocusNode={() => setMode("single")}
          />
        </div>
      </div>
    </PreviewFrame>
  )
}

const RUNS = [
  { id: "run-42", title: "Deploy preview", status: "live" as const, meta: "2m" },
  { id: "run-41", title: "Typecheck & fast specs", status: "live" as const, meta: "14m" },
  { id: "run-40", title: "UI bundle size audit", status: "warn" as const, meta: "1h" },
  { id: "run-39", title: "Worktree prefs migration", status: "idle" as const, meta: "3h" },
]

export function SidebarListRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [query, setQuery] = useState("")
  const [active, setActive] = useState("run-42")
  const filtered = RUNS.filter((r) => r.title.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <div className="flex min-h-0 flex-1 bg-background">
        <div className="flex w-60 shrink-0 flex-col border-r bg-sidebar">
          <header className="flex h-bar items-center border-b px-3 text-body font-semibold">Runs</header>
          <Sidebar.List query={query} onQuery={setQuery} placeholder="Filter runs…">
            {filtered.map((run) => (
              <button
                key={run.id}
                type="button"
                aria-current={run.id === active ? "page" : undefined}
                onClick={() => setActive(run.id)}
                className="flex h-row w-full items-center gap-2 px-3 text-start text-meta text-muted-foreground hover:bg-foreground/6 hover:text-foreground aria-[current]:bg-foreground/8 aria-[current]:font-medium aria-[current]:text-foreground"
              >
                <span
                  aria-hidden
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    run.status === "live" ? "bg-success" : run.status === "warn" ? "bg-warning" : "bg-muted-foreground/40",
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{run.title}</span>
                <span className="font-mono text-meta text-muted-foreground/70 tabular-nums">{run.meta}</span>
              </button>
            ))}
          </Sidebar.List>
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center p-6 text-center">
          <span className="font-mono text-body text-foreground">{active}</span>
          <span className="mt-1 text-meta text-muted-foreground">Flat searchable feed without fake folder hierarchy</span>
        </div>
      </div>
    </PreviewFrame>
  )
}

export function ToolbarFloatingRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [tool, setTool] = useState<"select" | "pan">("select")
  const [grid, setGrid] = useState(true)
  const [selected, setSelected] = useState(true)

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <div
        className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6"
        style={
          grid
            ? { backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)", backgroundSize: "18px 18px" }
            : undefined
        }
      >
        <Button variant={selected ? "secondary" : "outline"} size="sm" onClick={() => setSelected((v) => !v)}>
          {selected ? "Selection active (click to clear)" : "Nothing selected (click to select)"}
        </Button>

        <Toolbar.Floating label="Floating toolbar specimen">
          <Header.Segments
            label="Mode"
            options={[
              { id: "select", label: "Select & move", icon: <MousePointer2Icon aria-hidden /> },
              { id: "pan", label: "Pan stage", icon: <HandIcon aria-hidden /> },
            ]}
            value={tool}
            set={setTool}
          />
          <Toolbar.Divider />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant={grid ? "secondary" : "ghost"} size="icon-sm" aria-pressed={grid} aria-label="Toggle grid" onClick={() => setGrid((v) => !v)}>
                <Grid3x3Icon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{grid ? "Hide grid" : "Show grid"}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Fit view">
                <Maximize2Icon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Fit / reset view</TooltipContent>
          </Tooltip>
          {selected && (
            <>
              <Toolbar.Divider />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Duplicate">
                    <CopyPlusIcon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Duplicate selected</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Delete" onClick={() => setSelected(false)}>
                    <Trash2Icon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Delete selected</TooltipContent>
              </Tooltip>
            </>
          )}
          <Toolbar.Divider />
          <Header.Copy uri={selected ? "/board/items/node-1" : "/board"} />
        </Toolbar.Floating>
      </div>
    </PreviewFrame>
  )
}
