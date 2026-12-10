// Minimal Layout Hierarchy tree, Kit Layout Catalog, and interactive Live Mock Modal for Shell Edit Mode.
// Shows which Level 1 Frames and Level 2 Slots the live surface chose, lists every available layout in the kit,
// and lets the user click any layout to preview an interactive mock rendered with the real kit components.
import { useEffect, useRef, useState, type ReactNode } from "react"
import {
  ArrowUpRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FileTextIcon,
  FolderIcon,
  LayersIcon,
  Maximize2Icon,
  MinusIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
} from "lucide-react"
import {
  Badge,
  Button,
  cn,
  Content,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Frame,
  Header,
  Sidebar,
  Switch,
  Toolbar,
  type InspectorRect,
} from "../../kit/index.ts"
import type { InspectedNode } from "./fiber.ts"

export type LayoutLevel = "L1" | "L2"

export type LayoutCatalogItem = {
  id: string
  fiberName: string
  name: string
  level: LayoutLevel
  group: "Frames" | "Content" | "Panels"
  goodAt: string
  recipe: string
}

export const LAYOUT_CATALOG: readonly LayoutCatalogItem[] = [
  {
    id: "frame-split",
    fiberName: "FrameSplit",
    name: "Frame.Split",
    level: "L1",
    group: "Frames",
    goodAt: "Side panel + main workspace; auto-collapses to a drawer on narrow panes",
    recipe: "<Frame.Split id=\"…\" sidebar={…}>{content}</Frame.Split>",
  },
  {
    id: "frame-sheet",
    fiberName: "FrameSheet",
    name: "Frame.Sheet",
    level: "L1",
    group: "Frames",
    goodAt: "Focused single-artifact reading, diffs, reports, or flat list drill-down",
    recipe: "<Frame.Sheet header={…}>{content}</Frame.Sheet>",
  },
  {
    id: "frame-canvas",
    fiberName: "FrameCanvas",
    name: "Frame.Canvas",
    level: "L1",
    group: "Frames",
    goodAt: "Full-bleed spatial wall, diagram, or 2D/3D viewport with floating bars",
    recipe: "<Frame.Canvas id=\"…\" header={…} toolbar={…}>{stage}</Frame.Canvas>",
  },
  {
    id: "content-prose",
    fiberName: "ContentProse",
    name: "Content.Prose",
    level: "L2",
    group: "Content",
    goodAt: "Long-form readable narrative, specs, or annotated proposals",
    recipe: "<Content.Prose>{sections}</Content.Prose>",
  },
  {
    id: "content-list",
    fiberName: "ContentList",
    name: "Content.List",
    level: "L2",
    group: "Content",
    goodAt: "Flat feed of selectable rows, runs, checks, or drafts",
    recipe: "<Content.List><Content.Row title=\"…\" /></Content.List>",
  },
  {
    id: "content-table",
    fiberName: "ContentTable",
    name: "Content.Table",
    level: "L2",
    group: "Content",
    goodAt: "Sortable multi-column records that collapse secondary columns cleanly",
    recipe: "<Content.Table rows={…} columns={…} />",
  },
  {
    id: "content-split",
    fiberName: "ContentSplit",
    name: "Content.Split",
    level: "L2",
    group: "Content",
    goodAt: "Synchronized dual pane (code + preview, before/after) with narrow toggle",
    recipe: "<Content.Split primary={…} secondary={…} />",
  },
  {
    id: "content-grid",
    fiberName: "ContentGrid",
    name: "Content.Grid",
    level: "L2",
    group: "Content",
    goodAt: "Visual variant cards, gallery thumbnails, or side-by-side comparisons",
    recipe: "<Content.Grid minItemWidth=\"12rem\">{cards}</Content.Grid>",
  },
  {
    id: "content-stage",
    fiberName: "ContentStage",
    name: "Content.Stage",
    level: "L2",
    group: "Content",
    goodAt: "Edge-to-edge interactive canvas, chart, or visual viewport",
    recipe: "<Content.Stage label=\"…\">{viewport}</Content.Stage>",
  },
  {
    id: "sidebar-tree",
    fiberName: "SidebarTree",
    name: "Sidebar.Tree",
    level: "L2",
    group: "Panels",
    goodAt: "Nested folders, modules, or hierarchical outlines",
    recipe: "<Sidebar.Tree><Sidebar.Group label=\"…\">…</Sidebar.Group></Sidebar.Tree>",
  },
  {
    id: "sidebar-list",
    fiberName: "SidebarList",
    name: "Sidebar.List",
    level: "L2",
    group: "Panels",
    goodAt: "Flat collection switcher for boards, sessions, or runs",
    recipe: "<Sidebar.List><Sidebar.Item label=\"…\" /></Sidebar.List>",
  },
  {
    id: "sidebar-section",
    fiberName: "SidebarSection",
    name: "Sidebar.Section",
    level: "L2",
    group: "Panels",
    goodAt: "Collapsible parameter inspector with aligned fields and scrubbers",
    recipe: "<Sidebar.Section title=\"…\"><Sidebar.Scrub … /></Sidebar.Section>",
  },
]

const BY_FIBER = new Map(LAYOUT_CATALOG.map((item) => [item.fiberName, item]))

const EXTRA_LABELS: Record<string, string> = {
  HeaderBar: "Header.Bar",
  ToolbarFloating: "Toolbar.Floating",
  SidebarTabs: "Sidebar.Tabs",
}

export type LayoutTreeNode = {
  id: string
  name: string
  level: LayoutLevel
  catalogId?: string
  count: number
  rect?: InspectorRect
  children: LayoutTreeNode[]
}

/** Extracts a minimal, deduplicated L1/L2 layout hierarchy from the live React fiber tree. */
export function extractLayoutHierarchy(nodes: readonly InspectedNode[]): { tree: LayoutTreeNode[]; used: Set<string> } {
  const used = new Set<string>()

  const walk = (list: readonly InspectedNode[]): LayoutTreeNode[] => {
    const out: LayoutTreeNode[] = []

    for (const node of list) {
      const cat = BY_FIBER.get(node.name)
      const extra = EXTRA_LABELS[node.name]
      const children = walk(node.children)

      if (cat || extra) {
        if (cat) used.add(cat.id)

        const name = cat?.name ?? extra!
        const level: LayoutLevel = cat?.level ?? "L2"
        const prev = out.at(-1)

        // Collapse adjacent identical leaf slots (e.g. multiple Sidebar.Section siblings) cleanly with a count.
        if (prev && prev.name === name && prev.children.length === 0 && children.length === 0) {
          prev.count += 1
        } else {
          out.push({
            id: node.id,
            name,
            level,
            ...(cat && { catalogId: cat.id }),
            count: 1,
            ...(node.rect && { rect: node.rect }),
            children,
          })
        }
      } else {
        out.push(...children)
      }
    }

    return out
  }

  return { tree: walk(nodes), used }
}

/** Minimal indented live layout hierarchy tree for the Edit Mode `Layouts` tab. */
export function LayoutHierarchyTree({
  nodes,
  depth = 0,
  onHover,
  onSelectCatalog,
}: {
  nodes: readonly LayoutTreeNode[]
  depth?: number
  onHover: (target: { name: string; rect: InspectorRect } | undefined) => void
  onSelectCatalog: (id: string) => void
}) {
  return (
    <ul className="flex flex-col">
      {nodes.map((node) => (
        <li key={node.id}>
          <button
            type="button"
            disabled={!node.catalogId}
            onMouseEnter={() => node.rect && onHover({ name: node.name, rect: node.rect })}
            onMouseLeave={() => onHover(undefined)}
            onClick={() => node.catalogId && onSelectCatalog(node.catalogId)}
            style={{ paddingLeft: `${12 + depth * 14}px` }}
            className={cn(
              "group flex h-7 w-full items-center gap-2 pr-3 text-left text-meta transition-colors outline-none",
              node.catalogId ? "cursor-pointer hover:bg-foreground/[0.05]" : "cursor-default"
            )}
          >
            <span
              className={cn(
                "shrink-0 rounded px-1 py-0 font-mono text-badge",
                node.level === "L1" ? "bg-primary/15 text-primary" : "bg-foreground/[0.06] text-muted-foreground"
              )}
            >
              {node.level}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-foreground">{node.name}</span>
            {node.count > 1 && <span className="font-mono text-badge text-muted-foreground tabular-nums">×{node.count}</span>}
            {node.catalogId && (
              <ArrowUpRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            )}
          </button>
          {node.children.length > 0 && (
            <LayoutHierarchyTree nodes={node.children} depth={depth + 1} onHover={onHover} onSelectCatalog={onSelectCatalog} />
          )}
        </li>
      ))}
    </ul>
  )
}

/** Minimal catalog of all kit layouts grouped by level, highlighting those used by the current surface. */
export function LayoutCatalogList({
  used,
  onPreview,
}: {
  used: ReadonlySet<string>
  onPreview: (item: LayoutCatalogItem) => void
}) {
  const groups: readonly LayoutCatalogItem["group"][] = ["Frames", "Content", "Panels"]

  return (
    <div className="flex flex-col divide-y divide-border/70">
      {groups.map((group) => {
        const items = LAYOUT_CATALOG.filter((item) => item.group === group)

        return (
          <div key={group} className="flex flex-col py-2">
            <span className="px-3 pb-1 text-badge font-medium tracking-wide text-muted-foreground/80 uppercase">{group}</span>
            <ul className="flex flex-col">
              {items.map((item) => {
                const active = used.has(item.id)

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onPreview(item)}
                      className="group flex w-full cursor-pointer items-start justify-between gap-2 px-3 py-1.5 text-left transition-colors outline-none hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06]"
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono text-meta font-medium text-foreground">{item.name}</span>
                          {active && <span aria-label="Used in this surface" className="size-1.5 shrink-0 rounded-full bg-primary" />}
                        </span>
                        <span className="truncate text-badge text-muted-foreground">{item.goodAt}</span>
                      </span>
                      <ArrowUpRightIcon
                        aria-hidden
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-foreground"
                      />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

// ── Live interactive mocks rendered using the REAL kit layout components ──

const MOCK_ROWS = [
  { id: "auth", name: "Session Gate", owner: "Core", latency: "4ms", status: "Passing" },
  { id: "proxy", name: "Loopback Proxy", owner: "Shell", latency: "11ms", status: "Passing" },
  { id: "views", name: "Board Compiler", owner: "Canvas", latency: "28ms", status: "Warn" },
  { id: "tree", name: "Lazy Dir Scan", owner: "Files", latency: "6ms", status: "Passing" },
]

function MockFrameSplit() {
  const [selected, setSelected] = useState("surface.ts")
  const [openSrc, setOpenSrc] = useState(true)

  return (
    <Frame.Split
      id="mock-split"
      sidebarTitle="Explorer"
      sidebar={
        <Sidebar.Tree label="Mock tree">
          <Sidebar.Group label="src" open={openSrc} onToggle={() => setOpenSrc((o) => !o)} count={2}>
            <Sidebar.Item label="surface.ts" depth={1} icon={<FileTextIcon aria-hidden />} active={selected === "surface.ts"} onClick={() => setSelected("surface.ts")} />
            <Sidebar.Item label="serve.ts" depth={1} icon={<FileTextIcon aria-hidden />} active={selected === "serve.ts"} onClick={() => setSelected("serve.ts")} />
          </Sidebar.Group>
          <Sidebar.Item label="SKILL.md" icon={<FileTextIcon aria-hidden />} active={selected === "SKILL.md"} onClick={() => setSelected("SKILL.md")} />
        </Sidebar.Tree>
      }
      headerNav={<Header.Title>{selected}</Header.Title>}
    >
      <Content.Prose>
        <div className="flex flex-col gap-2 py-4">
          <h3 className="text-title font-semibold text-foreground">{selected}</h3>
          <p className="text-body text-muted-foreground">
            Interactive <code className="font-mono">Frame.Split</code> with a resizable sidebar and focal workspace. Click items in the tree to switch content.
          </p>
        </div>
      </Content.Prose>
    </Frame.Split>
  )
}

function MockFrameSheet() {
  return (
    <Frame.Sheet
      headerNav={<Header.Title>Release Readiness</Header.Title>}
      headerTools={<Badge variant="secondary">Draft</Badge>}
    >
      <Content.Prose>
        <div className="flex flex-col gap-3 py-4">
          <h3 className="text-title font-semibold text-foreground">Single-Artifact Sheet</h3>
          <p className="text-body text-muted-foreground">
            Clean centered canvas without a sidebar — ideal for proposals, release notes, audit reports, or focused drill-down screens.
          </p>
          <div className="rounded-md border border-border/70 bg-foreground/[0.03] px-3 py-2 font-mono text-meta text-foreground">
            313 specs passing · 0 type errors
          </div>
        </div>
      </Content.Prose>
    </Frame.Sheet>
  )
}

function MockFrameCanvas() {
  const [zoom, setZoom] = useState(100)

  return (
    <Frame.Canvas
      id="mock-canvas"
      identity={
        <span className="flex items-center gap-1.5 text-meta font-medium text-foreground">
          <LayersIcon aria-hidden className="size-3.5 text-primary" />
          <span>Architecture Wall</span>
        </span>
      }
      toolbar={
        <Toolbar.Floating label="Canvas toolbar">
          <Button size="icon-xs" variant="ghost" tip="Zoom out" onClick={() => setZoom((z) => Math.max(50, z - 15))}>
            <MinusIcon />
          </Button>
          <span className="px-1.5 font-mono text-badge text-muted-foreground tabular-nums">{zoom}%</span>
          <Button size="icon-xs" variant="ghost" tip="Zoom in" onClick={() => setZoom((z) => Math.min(150, z + 15))}>
            <PlusIcon />
          </Button>
          <Toolbar.Divider />
          <Button size="icon-xs" variant="ghost" tip="Reset zoom" onClick={() => setZoom(100)}>
            <Maximize2Icon />
          </Button>
        </Toolbar.Floating>
      }
    >
      <Content.Stage label="Mock stage">
        <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle,var(--color-border)_1px,transparent_1px)] [background-size:18px_18px]">
          <div style={{ transform: `scale(${zoom / 100})` }} className="flex items-center gap-4 transition-transform">
            <div className="rounded-md border bg-card px-4 py-3 shadow-xs">
              <div className="text-body font-medium text-foreground">Agent</div>
              <div className="text-meta text-muted-foreground">Reads &amp; acts via CLI</div>
            </div>
            <span className="font-mono text-meta text-muted-foreground">→</span>
            <div className="rounded-md border bg-card px-4 py-3 shadow-xs">
              <div className="text-body font-medium text-foreground">Surface</div>
              <div className="text-meta text-muted-foreground">Shared live state</div>
            </div>
          </div>
        </div>
      </Content.Stage>
    </Frame.Canvas>
  )
}

function MockContentList() {
  const [picked, setPicked] = useState("auth")

  return (
    <Content.List>
      {MOCK_ROWS.map((row) => (
        <Content.Row
          key={row.id}
          title={row.name}
          subtitle={`${row.owner} · ${row.latency}`}
          active={picked === row.id}
          meta={<Badge variant={row.status === "Warn" ? "destructive" : "secondary"}>{row.status}</Badge>}
          onClick={() => setPicked(row.id)}
        />
      ))}
    </Content.List>
  )
}

function MockContentTable() {
  const [active, setActive] = useState("auth")

  return (
    <Content.Table
      rows={MOCK_ROWS}
      rowKey={(r) => r.id}
      activeKey={active}
      onSelect={(r) => setActive(r.id)}
      columns={[
        { id: "name", header: "Module", cell: (r) => <span className="font-medium text-foreground">{r.name}</span>, sortValue: (r) => r.name },
        { id: "owner", header: "Layer", cell: (r) => r.owner, sortValue: (r) => r.owner },
        { id: "latency", header: "Time", cell: (r) => r.latency, mono: true, priority: "secondary" },
        {
          id: "status",
          header: "Status",
          cell: (r) => <Badge variant={r.status === "Warn" ? "destructive" : "secondary"}>{r.status}</Badge>,
        },
      ]}
    />
  )
}

function MockContentSplit() {
  return (
    <Content.Split
      primaryLabel="Source"
      secondaryLabel="Preview"
      primary={
        <pre className="p-4 font-mono text-meta text-foreground">
          {`# Release Notes\n\n- Optional --gen locks\n- Northern agent names\n- Minimal inspectors`}
        </pre>
      }
      secondary={
        <div className="flex flex-col gap-2 p-4">
          <h4 className="text-title font-semibold text-foreground">Release Notes</h4>
          <ul className="list-disc pl-4 text-body text-muted-foreground">
            <li>Optional --gen locks</li>
            <li>Northern agent names</li>
            <li>Minimal inspectors</li>
          </ul>
        </div>
      }
    />
  )
}

function MockContentGrid() {
  return (
    <Content.Grid minItemWidth="11rem">
      {["Neutral", "Absolutely", "Ocean", "Dynamic"].map((name) => (
        <div key={name} className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-card p-3">
          <div className="flex items-center gap-1.5 text-body font-medium text-foreground">
            <SparklesIcon aria-hidden className="size-3.5 text-primary" />
            <span>{name}</span>
          </div>
          <p className="text-meta text-muted-foreground">Variant preview card inside a responsive grid.</p>
        </div>
      ))}
    </Content.Grid>
  )
}

function MockSidebarPanel({ kind }: { kind: "tree" | "list" | "section" }) {
  const [picked, setPicked] = useState("canvas")
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(true)
  const [density, setDensity] = useState(24)
  const [snap, setSnap] = useState(true)

  const listItems = [
    { id: "canvas", label: "Architecture", meta: "10" },
    { id: "files", label: "Diff Review", meta: "6" },
    { id: "sprint", label: "Sprint Plan", meta: "4" },
  ].filter((item) => item.label.toLowerCase().includes(query.trim().toLowerCase()))

  const sidebar: ReactNode =
    kind === "tree" ? (
      <Sidebar.Tree label="Mock tree">
        <Sidebar.Group label="skills" open={open} onToggle={() => setOpen((o) => !o)} count={2}>
          <Sidebar.Item label="canvas" depth={1} icon={<FolderIcon aria-hidden />} active={picked === "canvas"} onClick={() => setPicked("canvas")} />
          <Sidebar.Item label="files" depth={1} icon={<FolderIcon aria-hidden />} active={picked === "files"} onClick={() => setPicked("files")} />
        </Sidebar.Group>
      </Sidebar.Tree>
    ) : kind === "list" ? (
      <Sidebar.List query={query} onQuery={setQuery} placeholder="Filter boards…">
        {listItems.map((item) => (
          <Sidebar.Item key={item.id} label={item.label} active={picked === item.id} meta={item.meta} onClick={() => setPicked(item.id)} />
        ))}
      </Sidebar.List>
    ) : (
      <Sidebar.Section title="Parameters" defaultOpen>
        <Sidebar.Scrub label="Grid step" tip="Drag horizontally to scrub grid spacing" value={density} min={8} max={64} step={4} unit="px" onChange={setDensity} onCommit={setDensity} />
        <Sidebar.Field label="Magnet snap">
          <Switch checked={snap} onCheckedChange={setSnap} />
        </Sidebar.Field>
      </Sidebar.Section>
    )

  return (
    <Frame.Split id={`mock-panel-${kind}`} sidebarTitle={kind === "section" ? "Inspector" : "Navigation"} sidebar={sidebar}>
      <div className="flex h-full items-center justify-center p-6 text-meta text-muted-foreground">
        {kind === "section"
          ? `Live parameters: grid ${density}px · snap ${snap ? "on" : "off"}`
          : `Selected item: ${picked}`}
      </div>
    </Frame.Split>
  )
}

function renderMock(id: string): ReactNode {
  switch (id) {
    case "frame-split":
      return <MockFrameSplit />
    case "frame-sheet":
      return <MockFrameSheet />
    case "frame-canvas":
    case "content-stage":
      return <MockFrameCanvas />
    case "content-prose":
      return <MockFrameSheet />
    case "content-list":
      return <MockContentList />
    case "content-table":
      return <MockContentTable />
    case "content-split":
      return <MockContentSplit />
    case "content-grid":
      return <MockContentGrid />
    case "sidebar-tree":
      return <MockSidebarPanel kind="tree" />
    case "sidebar-list":
      return <MockSidebarPanel kind="list" />
    case "sidebar-section":
      return <MockSidebarPanel kind="section" />
    default:
      return null
  }
}

const CATALOG_GROUPS: readonly LayoutCatalogItem["group"][] = ["Frames", "Content", "Panels"]

/** Steps through `LAYOUT_CATALOG` by `delta` (`-1` or `1`), wrapping around at both ends. */
export function stepLayoutCatalog(currentId: string, delta: -1 | 1): LayoutCatalogItem {
  const index = LAYOUT_CATALOG.findIndex((item) => item.id === currentId)
  const next = index < 0 ? 0 : (index + delta + LAYOUT_CATALOG.length) % LAYOUT_CATALOG.length

  return LAYOUT_CATALOG[next]!
}

const shortName = (name: string): string => name.split(".").at(-1) ?? name

const isInteractiveInput = (el: Element | null): boolean => {
  if (!el) return false
  const tag = el.tagName.toUpperCase()
  const role = el.getAttribute("role")

  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    (el as HTMLElement).isContentEditable === true ||
    role === "slider" ||
    role === "spinbutton"
  )
}

/** Gallery modal rendering a live interactive mock of any kit layout with grouped bottom picker and keyboard navigation. */
export function LayoutMockModal({
  item,
  used,
  onSelect,
  onClose,
}: {
  item: LayoutCatalogItem | undefined
  used: ReadonlySet<string>
  onSelect: (next: LayoutCatalogItem) => void
  onClose: () => void
}) {
  const chipRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    if (!item) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isInteractiveInput(document.activeElement)) return
      if (event.key === "ArrowLeft" || event.key === "[") {
        event.preventDefault()
        onSelect(stepLayoutCatalog(item.id, -1))
      } else if (event.key === "ArrowRight" || event.key === "]") {
        event.preventDefault()
        onSelect(stepLayoutCatalog(item.id, 1))
      }
    }

    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [item, onSelect])

  useEffect(() => {
    if (!item) return
    chipRefs.current[item.id]?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" })
  }, [item])

  const index = item ? LAYOUT_CATALOG.findIndex((c) => c.id === item.id) : -1
  const isUsed = item ? used.has(item.id) : false

  return (
    <Dialog open={item !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[min(82vh,580px)] w-[min(94vw,820px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-[820px]">
        {item && (
          <>
            <DialogHeader className="flex-row items-center justify-between gap-3 border-b px-4 py-3 pr-11">
              <div className="flex min-w-0 flex-col gap-0.5">
                <DialogTitle className="flex items-center gap-2 text-body font-semibold">
                  <Badge variant={item.level === "L1" ? "default" : "secondary"} className="font-mono">
                    {item.level}
                  </Badge>
                  <span className="font-mono">{item.name}</span>
                  {isUsed && <Badge variant="outline">Used here</Badge>}
                </DialogTitle>
                <span className="truncate text-meta text-muted-foreground">{item.goodAt}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  tip="Previous layout (←)"
                  aria-label="Previous layout"
                  onClick={() => onSelect(stepLayoutCatalog(item.id, -1))}
                >
                  <ChevronLeftIcon />
                </Button>
                <span className="min-w-10 text-center font-mono text-badge text-muted-foreground tabular-nums">
                  {index + 1} / {LAYOUT_CATALOG.length}
                </span>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  tip="Next layout (→)"
                  aria-label="Next layout"
                  onClick={() => onSelect(stepLayoutCatalog(item.id, 1))}
                >
                  <ChevronRightIcon />
                </Button>
              </div>
            </DialogHeader>

            <div key={item.id} className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
              {renderMock(item.id)}
            </div>

            <div className="flex items-center justify-between gap-2 border-t bg-muted/20 px-4 py-1.5 font-mono text-badge text-muted-foreground">
              <span className="flex min-w-0 items-center gap-1.5 truncate">
                <SlidersHorizontalIcon aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{item.recipe}</span>
              </span>
              <span className="hidden shrink-0 sm:inline">← → to browse</span>
            </div>

            <nav
              aria-label="Layout gallery picker"
              className="no-scrollbar flex shrink-0 items-center gap-2 overflow-x-auto border-t bg-sidebar px-3 py-2"
            >
              {CATALOG_GROUPS.map((group, groupIndex) => {
                const groupItems = LAYOUT_CATALOG.filter((entry) => entry.group === group)

                return (
                  <div
                    key={group}
                    role="group"
                    aria-label={group}
                    className={cn("flex shrink-0 items-center gap-1", groupIndex > 0 && "border-l border-border/70 pl-2")}
                  >
                    <span className="pr-1 text-badge font-medium text-muted-foreground/70">{group}</span>
                    {groupItems.map((entry) => {
                      const active = entry.id === item.id
                      const entryUsed = used.has(entry.id)

                      return (
                        <button
                          key={entry.id}
                          ref={(el) => {
                            chipRefs.current[entry.id] = el
                          }}
                          type="button"
                          aria-current={active ? "true" : undefined}
                          title={`${entry.name} — ${entry.goodAt}`}
                          onClick={() => onSelect(entry)}
                          className={cn(
                            "flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-meta transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            active
                              ? "bg-foreground/11 font-medium text-foreground"
                              : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground"
                          )}
                        >
                          {entryUsed && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />}
                          <span>{shortName(entry.name)}</span>
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            </nav>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
