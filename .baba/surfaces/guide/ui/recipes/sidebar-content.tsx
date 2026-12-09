// Interactive live specimen of the Sidebar & Content screen recipe: lets the person test wide resizable split vs.
// narrow overlay drawer, left vs. right sidebar placement (with pinned toggle), FS-tree navigation, and 2-click copy.
import { useState } from "react"
import { FileCode2Icon, FileTextIcon, FrameIcon, MonitorIcon, PanelLeftIcon, PanelRightIcon, SmartphoneIcon } from "lucide-react"
import {
  cn,
  WorkbenchAddress,
  WorkbenchPage,
  WorkbenchSegments,
  WorkbenchSplit,
  WorkbenchTree,
  WorkbenchTreeGroup,
  WorkbenchTreeItem,
  useSidebar,
} from "babavoss/kit/index.ts"
import { useConventions } from "babavoss/shell/ui/index.tsx"

type SampleItem = {
  id: string
  group: string
  title: string
  path: string
  kind: "doc" | "stage"
  lead: string
  details: readonly { label: string; value: string }[]
}

const SAMPLES: readonly SampleItem[] = [
  {
    id: "architecture",
    group: "docs",
    title: "Architecture",
    path: "/docs/architecture",
    kind: "doc",
    lead: "Single-column document with flat hairline rows and zero nested card chrome.",
    details: [
      { label: "Layout", value: "WorkbenchSplit + WorkbenchPage" },
      { label: "Sidebar", value: "Resizable, hideable FS tree" },
      { label: "Persistence", value: "<main-worktree>/.baba/.state/prefs.json" },
    ],
  },
  {
    id: "api-notes",
    group: "docs",
    title: "API Notes",
    path: "/docs/api-notes",
    kind: "doc",
    lead: "Every resource keeps a stable route; the compact copy button on the right arms on first click and copies on the second.",
    details: [
      { label: "Header left", value: "Navigation breadcrumbs" },
      { label: "Header right", value: "Page toolbar + 2-click copy" },
      { label: "Narrow (<640px)", value: "Overlay drawer (never stacked)" },
    ],
  },
  {
    id: "flow-diagram",
    group: "previews",
    title: "Flow Diagram",
    path: "/previews/flow-diagram",
    kind: "stage",
    lead: "Full-bleed canvas stage filling the content pane when inspecting visual artifacts.",
    details: [
      { label: "Stage", value: "75–85% viewport allocation" },
      { label: "Chrome", value: "Single 32px header bar" },
    ],
  },
]

const SAMPLE_GROUPS = [
  { id: "docs", label: "docs" },
  { id: "previews", label: "previews" },
] as const

export function SidebarContentRecipe() {
  const { side: preferredSide } = useConventions()
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [side, setSide] = useState<"left" | "right">(preferredSide)
  const [selectedId, setSelectedId] = useState<string>(SAMPLES[0]!.id)
  const [lens, setLens] = useState<"doc" | "stage">("doc")
  const previewSidebar = useSidebar(undefined, 640, true)
  const selected = SAMPLES.find((item) => item.id === selectedId) ?? SAMPLES[0]!
  const pick = (item: SampleItem) => {
    setSelectedId(item.id)
    setLens(item.kind)
    previewSidebar.close()
  }

  const tree = (
    <WorkbenchTree label="Example workspace tree">
      {SAMPLE_GROUPS.map((group) => {
        const items = SAMPLES.filter((item) => item.group === group.id)

        return (
          <WorkbenchTreeGroup key={group.id} label={group.label} count={items.length}>
            {items.map((item) => (
              <WorkbenchTreeItem
                key={item.id}
                depth={1}
                label={item.title}
                active={item.id === selected.id}
                icon={
                  item.kind === "stage" ? (
                    <FileCode2Icon aria-hidden className="size-glyph shrink-0 opacity-70" />
                  ) : (
                    <FileTextIcon aria-hidden className="size-glyph shrink-0 opacity-70" />
                  )
                }
                onClick={() => pick(item)}
              />
            ))}
          </WorkbenchTreeGroup>
        )
      })}
    </WorkbenchTree>
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-foreground/[0.02]">
      <div className="pointer-events-none flex shrink-0 justify-center px-4 pt-3">
        <div
          role="toolbar"
          aria-label="Preview controls"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border bg-popover/95 px-2 py-1 shadow-xs backdrop-blur-xs"
        >
          <WorkbenchSegments
            label="Preview width"
            options={[
              { id: "wide", label: "Wide viewport", icon: <MonitorIcon aria-hidden /> },
              { id: "narrow", label: "Narrow sidekick", icon: <SmartphoneIcon aria-hidden /> },
            ]}
            value={viewport}
            set={setViewport}
          />
          <span aria-hidden className="h-3.5 w-px bg-border" />
          <WorkbenchSegments
            label="Preview sidebar side"
            options={[
              { id: "left", label: "Sidebar on left", icon: <PanelLeftIcon aria-hidden /> },
              { id: "right", label: "Sidebar on right", icon: <PanelRightIcon aria-hidden /> },
            ]}
            value={side}
            set={setSide}
          />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-hidden p-3 sm:p-4">
        <div
          className={cn(
            "flex min-h-0 flex-1 overflow-hidden rounded-lg border bg-background shadow-xs transition-[max-width] duration-150 motion-reduce:transition-none",
            viewport === "narrow" ? "max-w-[420px]" : "max-w-full",
          )}
        >
          <WorkbenchSplit
            containerRef={previewSidebar.ref}
            narrow={previewSidebar.narrow}
            open={previewSidebar.open}
            onToggle={previewSidebar.toggle}
            onClose={previewSidebar.close}
            side={side}
            defaultSize="30%"
            minSize="20%"
            maxSize="45%"
            sidebarLabel="Example sidebar"
            sidebarTitle="Workspace"
            sidebar={tree}
            headerLabel="Example page"
            headerNav={
              <>
                <span className="hidden font-mono text-meta text-muted-foreground sm:inline">{selected.group}</span>
                <span aria-hidden className="hidden text-meta text-muted-foreground/50 sm:inline">/</span>
                <span className="min-w-0 truncate px-1 text-body font-semibold">{selected.title}</span>
              </>
            }
            headerTools={
              <>
                <WorkbenchSegments
                  label="Content mode"
                  options={[
                    { id: "doc", label: "Document view", icon: <FileTextIcon aria-hidden /> },
                    { id: "stage", label: "Stage view", icon: <FrameIcon aria-hidden /> },
                  ]}
                  value={lens}
                  set={setLens}
                />
                <WorkbenchAddress uri={`/demo${selected.path}`} />
              </>
            }
          >
            {lens === "doc" ? (
              <WorkbenchPage title={selected.title} meta={selected.lead}>
                <div className="divide-y divide-border/60 border-t border-b">
                  {selected.details.map((row) => (
                    <div key={row.label} className="flex items-center justify-between gap-4 py-2 text-body">
                      <span className="text-muted-foreground">{row.label}</span>
                      <span className="font-mono text-meta text-foreground">{row.value}</span>
                    </div>
                  ))}
                </div>
              </WorkbenchPage>
            ) : (
              <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden bg-background p-6 text-center">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 opacity-40"
                  style={{
                    backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)",
                    backgroundSize: "18px 18px",
                  }}
                />
                <div className="relative flex max-w-xs flex-col gap-1.5">
                  <span className="text-body font-medium text-foreground">{selected.title}</span>
                  <span className="text-meta text-muted-foreground">{selected.lead}</span>
                </div>
              </div>
            )}
          </WorkbenchSplit>
        </div>
      </div>
    </div>
  )
}
