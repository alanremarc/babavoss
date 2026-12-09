// Interactive live specimen of Layer 1 `frame/split` (`Frame.Split` + `Sidebar.Tree` + `Header.*` + `Content.Prose` /
// `Content.Stage`), demonstrating pinned sidebar toggle, narrow overlay drawer, and real sub-page breadcrumbs.
import { useState } from "react"
import { ChevronRightIcon, FileCode2Icon, FileTextIcon, FrameIcon } from "lucide-react"
import { Content, Frame, Header, Sidebar, useSidebar } from "babavoss/kit/index.ts"
import { useConventions } from "babavoss/shell/ui/index.tsx"
import { PreviewFrame } from "./preview-box.tsx"

type SampleItem = {
  id: string
  group: string
  title: string
  path: string
  kind: "doc" | "stage"
  lead: string
  details: readonly { label: string; value: string; subpage?: { id: string; title: string; summary: string } }[]
}

const SAMPLES: readonly SampleItem[] = [
  {
    id: "architecture",
    group: "docs",
    title: "Architecture",
    path: "/docs/architecture",
    kind: "doc",
    lead: "Single-column Content.Prose with flat hairline rows and zero nested cards.",
    details: [
      {
        label: "Layout",
        value: "Frame.Split + Content.Prose",
        subpage: {
          id: "layout",
          title: "Layout sub-page",
          summary: "Drilling from a page into a sub-page reveals real clickable Header.Crumb breadcrumbs — click Architecture above to return.",
        },
      },
      { label: "Sidebar", value: "Sidebar.Tree (worktree-persisted)" },
      { label: "Persistence", value: "<main-worktree>/.baba/.state/prefs.json" },
    ],
  },
  {
    id: "api-notes",
    group: "docs",
    title: "API Notes",
    path: "/docs/api-notes",
    kind: "doc",
    lead: "Every resource keeps a stable route; Header.Copy arms on first click and copies on the second.",
    details: [
      { label: "Header left", value: "Title (breadcrumbs on drill-down)" },
      { label: "Header right", value: "Icon tools + Header.Copy" },
      { label: "Narrow (<640px)", value: "Overlay drawer (never stacked)" },
    ],
  },
  {
    id: "flow-diagram",
    group: "previews",
    title: "Flow Diagram",
    path: "/previews/flow-diagram",
    kind: "stage",
    lead: "Full-bleed Content.Stage filling 100% of the content slot.",
    details: [
      { label: "Stage", value: "Content.Stage (zero padding)" },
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
  const [subpageId, setSubpageId] = useState<string>()
  const [lens, setLens] = useState<"doc" | "stage">("doc")
  const previewSidebar = useSidebar(undefined, 640, true)
  const selected = SAMPLES.find((item) => item.id === selectedId) ?? SAMPLES[0]!
  const subpage = subpageId ? selected.details.find((d) => d.subpage?.id === subpageId)?.subpage : undefined
  const pick = (item: SampleItem) => {
    setSelectedId(item.id)
    setSubpageId(undefined)
    setLens(item.kind)
    previewSidebar.close()
  }

  const tree = (
    <Sidebar.Tree label="Example workspace tree">
      {SAMPLE_GROUPS.map((group) => {
        const items = SAMPLES.filter((item) => item.group === group.id)

        return (
          <Sidebar.Group key={group.id} label={group.label} count={items.length}>
            {items.map((item) => (
              <Sidebar.Item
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
          </Sidebar.Group>
        )
      })}
    </Sidebar.Tree>
  )

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport} side={side} onSide={setSide}>
      <Frame.Split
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
          subpage ? (
            <>
              <Header.Crumb label={selected.title} onClick={() => setSubpageId(undefined)} />
              <span className="min-w-0 truncate px-1 text-body font-semibold">{subpage.title}</span>
            </>
          ) : (
            <span className="min-w-0 truncate px-1 text-body font-semibold">{selected.title}</span>
          )
        }
        headerTools={
          <>
            <Header.Segments
              label="Content mode"
              options={[
                { id: "doc", label: "Content.Prose", icon: <FileTextIcon aria-hidden /> },
                { id: "stage", label: "Content.Stage", icon: <FrameIcon aria-hidden /> },
              ]}
              value={lens}
              set={setLens}
            />
            <Header.Copy uri={`/demo${selected.path}${subpage ? `/${subpage.id}` : ""}`} />
          </>
        }
      >
        {lens === "doc" ? (
          subpage ? (
            <Content.Prose title={subpage.title} meta={subpage.summary}>
              <p className="text-meta text-muted-foreground">
                Non-navigable sidebar folders stay in the tree only; header breadcrumbs appear strictly for nested page-to-page navigation.
              </p>
            </Content.Prose>
          ) : (
            <Content.Prose title={selected.title} meta={selected.lead}>
              <div className="divide-y divide-border/60 border-t border-b">
                {selected.details.map((row) =>
                  row.subpage ? (
                    <button
                      key={row.label}
                      type="button"
                      onClick={() => setSubpageId(row.subpage!.id)}
                      className="flex w-full items-center justify-between gap-4 py-2 text-start text-body hover:text-foreground"
                    >
                      <span className="text-muted-foreground">{row.label}</span>
                      <span className="inline-flex items-center gap-1 font-mono text-meta text-foreground">
                        {row.value}
                        <ChevronRightIcon aria-hidden className="size-glyph text-muted-foreground" />
                      </span>
                    </button>
                  ) : (
                    <div key={row.label} className="flex items-center justify-between gap-4 py-2 text-body">
                      <span className="text-muted-foreground">{row.label}</span>
                      <span className="font-mono text-meta text-foreground">{row.value}</span>
                    </div>
                  ),
                )}
              </div>
            </Content.Prose>
          )
        ) : (
          <Content.Stage>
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
          </Content.Stage>
        )}
      </Frame.Split>
    </PreviewFrame>
  )
}
