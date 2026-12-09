// The Design Guide tab — interactive 2-level Layout Composer / Mock Builder.
// Left/Center: live composed mock screen built from real kit primitives.
// Right: collapsible Composer toolbar where you pick Level 1 (`frame/*`), select any of that frame's slots, and
// choose its Level 2 layout (`sidebar/*`, `content/*`, `header/bar`, `toolbar/floating`) alongside its Good at /
// Bad at / Contract spec.
import type { ComponentType } from "react"
import {
  Columns2Icon,
  FileTextIcon,
  FolderTreeIcon,
  FrameIcon,
  LayoutGridIcon,
  LayoutPanelLeftIcon,
  ListIcon,
  MonitorIcon,
  PanelLeftIcon,
  PanelRightIcon,
  SlidersHorizontalIcon,
  SmartphoneIcon,
  SparklesIcon,
  SwatchBookIcon,
  WorkflowIcon,
} from "lucide-react"
import { Button, cn, Frame, Header, Sidebar, Toolbar, useSidebar } from "babavoss/kit/index.ts"
import { useLive, useTab } from "babavoss/shell/ui/index.tsx"
import {
  CONTENT_LAYOUTS,
  contentOf,
  frameOf,
  FRAMES,
  HEADER_SPEC,
  SIDEBAR_LAYOUTS,
  sidebarOf,
  SLOT_LABELS,
  TOOLBAR_SPEC,
  type ContentId,
  type FrameId,
  type LayoutSpec,
  type SidebarId,
  type SlotId,
} from "../src/recipes.ts"
import type { Model } from "../src/surface.ts"
import { ComposedStage } from "./stage.tsx"

export const icon = <SwatchBookIcon aria-hidden />

type RootView = Model & { title: string; formula: string; slots: Record<string, string> }

const FRAME_ICONS: Record<FrameId, ComponentType<{ className?: string }>> = {
  split: LayoutPanelLeftIcon,
  canvas: WorkflowIcon,
  sheet: FileTextIcon,
}

const SIDEBAR_ICONS: Record<SidebarId, ComponentType<{ className?: string }>> = {
  tree: FolderTreeIcon,
  inspector: SlidersHorizontalIcon,
  list: ListIcon,
}

const CONTENT_ICONS: Record<ContentId, ComponentType<{ className?: string }>> = {
  prose: FileTextIcon,
  list: ListIcon,
  split: Columns2Icon,
  stage: FrameIcon,
  grid: LayoutGridIcon,
}

function focusedSpecOf(view: RootView): LayoutSpec {
  if (view.focusedSlot === "frame") return frameOf(view.frame)
  if (view.focusedSlot === "sidebar" || view.focusedSlot === "panel") return sidebarOf(view.sidebar)
  if (view.focusedSlot === "content") return contentOf(view.content)
  if (view.focusedSlot === "stage") return contentOf("stage")
  if (view.focusedSlot === "header") return HEADER_SPEC

  return TOOLBAR_SPEC
}

export default function Guide() {
  const { view } = useLive<RootView>("/")
  const { address, call } = useTab()
  const composer = useSidebar("guide-composer", 720, true)

  if (!view) return null

  const frameSpec = frameOf(view.frame)
  const activeSpec = focusedSpecOf(view)
  const hasSide = view.frame !== "sheet"

  const setFrame = (frame: FrameId) => void call("/", "set_frame", { frame })
  const setSlot = (slot: SlotId, layout: string) => void call("/", "set_slot", { slot, layout })
  const setOption = (name: string, value: string) => void call("/", "set_option", { name, value })

  const composerPanel = (
    <div className="flex flex-col">
      {/* Level 1: Frame picker */}
      <Sidebar.Section title="Level 1 · Frame" storageKey="guide.level1">
        <div className="grid grid-cols-3 gap-1">
          {FRAMES.map((f) => {
            const Icon = FRAME_ICONS[f.id]
            const active = view.frame === f.id

            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFrame(f.id)
                  setOption("focusedSlot", "frame")
                }}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-md border px-2 py-1.5 text-meta transition-colors outline-none",
                  active
                    ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                    : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground",
                )}
              >
                <Icon aria-hidden className="size-3.5" />
                <span>{f.title}</span>
              </button>
            )
          })}
        </div>
      </Sidebar.Section>

      {/* Level 2: Slots belonging to the chosen Frame */}
      <Sidebar.Section title="Level 2 · Slots" storageKey="guide.level2">
        <div className="flex flex-col gap-1">
          {frameSpec.slots.map((slot) => {
            const selected = view.focusedSlot === slot
            const currentKey = view.slots[slot] ?? ""

            return (
              <button
                key={slot}
                type="button"
                aria-current={selected ? "true" : undefined}
                onClick={() => setOption("focusedSlot", slot)}
                className={cn(
                  "flex h-7 items-center justify-between gap-2 rounded-md px-2 text-start text-meta transition-colors outline-none",
                  selected
                    ? "bg-foreground/[0.08] font-medium text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                <span className="font-mono">{SLOT_LABELS[slot]}</span>
                <span className="truncate font-mono text-badge text-muted-foreground">{currentKey}</span>
              </button>
            )
          })}
        </div>

        {/* Picker for the currently selected slot */}
        {(view.focusedSlot === "sidebar" || view.focusedSlot === "panel") && (
          <div className="mt-1 flex flex-col gap-1 border-t border-border/60 pt-2">
            <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">Fill {view.focusedSlot} with</span>
            <div className="grid grid-cols-3 gap-1">
              {SIDEBAR_LAYOUTS.map((s) => {
                const Icon = SIDEBAR_ICONS[s.id]
                const active = view.sidebar === s.id

                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSlot(view.focusedSlot as SlotId, s.id)}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-md border px-1.5 py-1.5 text-meta transition-colors outline-none",
                      active
                        ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                        : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground",
                    )}
                  >
                    <Icon aria-hidden className="size-3.5" />
                    <span>{s.title}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {view.focusedSlot === "content" && (
          <div className="mt-1 flex flex-col gap-1 border-t border-border/60 pt-2">
            <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">Fill content with</span>
            <div className="grid grid-cols-2 gap-1">
              {CONTENT_LAYOUTS.map((c) => {
                const Icon = CONTENT_ICONS[c.id]
                const active = view.content === c.id

                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSlot("content", c.id)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-meta transition-colors outline-none",
                      active
                        ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                        : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground",
                    )}
                  >
                    <Icon aria-hidden className="size-glyph shrink-0" />
                    <span className="truncate">{c.title}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {view.focusedSlot === "header" && (
          <div className="mt-1 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-meta">
            <span className="text-muted-foreground">Sub-page breadcrumb</span>
            <Button variant={view.headerDrill ? "secondary" : "outline"} size="xs" onClick={() => setOption("headerDrill", String(!view.headerDrill))}>
              {view.headerDrill ? "Drilled in" : "Root title"}
            </Button>
          </div>
        )}

        {view.focusedSlot === "toolbar" && (
          <div className="mt-1 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-meta">
            <span className="text-muted-foreground">Selection actions</span>
            <Button
              variant={view.toolbarSelected ? "secondary" : "outline"}
              size="xs"
              onClick={() => setOption("toolbarSelected", String(!view.toolbarSelected))}
            >
              {view.toolbarSelected ? "Shown" : "Hidden"}
            </Button>
          </div>
        )}

        {view.focusedSlot === "stage" && (
          <div className="mt-1 flex items-center gap-1.5 border-t border-border/60 pt-2 text-meta text-muted-foreground">
            <SparklesIcon aria-hidden className="size-glyph shrink-0 text-primary" />
            <span>Fixed to <code className="font-mono text-foreground">content/stage</code> (100% full-bleed).</span>
          </div>
        )}
      </Sidebar.Section>

      {/* Contract & guidance for the focused layout */}
      <Sidebar.Section title={activeSpec.key} storageKey="guide.contract">
        <div className="flex flex-col gap-2.5 text-meta">
          <div className="font-mono text-badge text-primary">{activeSpec.symbol}</div>
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-foreground">Good at</span>
            <p className="leading-relaxed text-muted-foreground">{activeSpec.goodAt}</p>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-foreground">Bad at</span>
            <p className="leading-relaxed text-muted-foreground">{activeSpec.badAt}</p>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-foreground">Contract</span>
            <p className="leading-relaxed text-muted-foreground">{activeSpec.contract}</p>
          </div>
        </div>
      </Sidebar.Section>
    </div>
  )

  return (
    <Frame.Split
      containerRef={composer.ref}
      narrow={composer.narrow}
      open={composer.open}
      onToggle={composer.toggle}
      onClose={composer.close}
      storageKey={composer.storageKey}
      side="right"
      defaultSize="30%"
      minSize="22%"
      maxSize="44%"
      sidebarLabel="Layout composer"
      sidebarTitle="Composer"
      sidebar={composerPanel}
      headerLabel="Design Guide"
      headerNav={
        <span className="min-w-0 truncate px-1 font-mono text-meta text-foreground" title={view.formula}>
          {view.formula}
        </span>
      }
      headerTools={
        <>
          <Header.Segments
            label="Preview width"
            options={[
              { id: "wide", label: "Wide viewport", icon: <MonitorIcon aria-hidden /> },
              { id: "narrow", label: "Narrow sidekick (420px)", icon: <SmartphoneIcon aria-hidden /> },
            ]}
            value={view.viewport}
            set={(v) => setOption("viewport", v)}
          />
          {hasSide && (
            <>
              <Toolbar.Divider />
              <Header.Segments
                label="Mock sidebar side"
                options={[
                  { id: "left", label: "Mock sidebar on left", icon: <PanelLeftIcon aria-hidden /> },
                  { id: "right", label: "Mock sidebar on right", icon: <PanelRightIcon aria-hidden /> },
                ]}
                value={view.side}
                set={(s) => setOption("side", s)}
              />
            </>
          )}
          <Toolbar.Divider />
          <Header.Copy uri={address} />
        </>
      }
    >
      <ComposedStage
        frame={view.frame}
        sidebar={view.sidebar}
        content={view.content}
        viewport={view.viewport}
        side={view.side}
        headerDrill={view.headerDrill}
        toolbarSelected={view.toolbarSelected}
        onHeaderDrill={(next) => setOption("headerDrill", String(next))}
      />
    </Frame.Split>
  )
}
