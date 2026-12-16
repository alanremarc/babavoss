// Imagine's stage (`frame/canvas`): one board, full-bleed, as a tactile studio-wall pinboard with a top-left Board Picker
// (plus a crumb back to the picker, nested breadcrumbs and a contextual selection pill) and a bottom-center spatial toolbar.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  CheckIcon,
  Grid3x3Icon,
  GroupIcon,
  HandIcon,
  LayoutGridIcon,
  Loader2Icon,
  MagnetIcon,
  Maximize2Icon,
  MinusIcon,
  MousePointer2Icon,
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  StickyNoteIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import {
  Button,
  cn,
  Content,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Frame,
  Header,
  Toolbar,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useInspector,
  usePref,
} from "babavoss/ui"
import { useLive, useTab } from "babavoss/ui"
import type { Source } from "../src/files.ts"
import { pushTrail, resolveAncestorTrail } from "../src/spatial.ts"
import { installCanvasDepsBridge } from "./custom-loader.ts"
import { SpatialStage, type CanvasCamera, type LinkTargetInfo, type SelectionSummary, type SpatialStageHandle } from "./spatial-stage.tsx"

installCanvasDepsBridge()

type BoardRow = {
  at: string
  source: Source
  name: string
  title: string
  file: string
  widgets: number
  overlaps: number
  links?: string[]
}

const trailStorageKey = (address: string) => `babavoss.imagine.trail.${address}`

const readTrail = (address: string): string[] => {
  try {
    const raw = window.sessionStorage.getItem(trailStorageKey(address))

    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)

    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : []
  } catch {
    return []
  }
}

const writeTrail = (address: string, trail: readonly string[]) => {
  try {
    const key = trailStorageKey(address)

    if (trail.length === 0) window.sessionStorage.removeItem(key)
    else window.sessionStorage.setItem(key, JSON.stringify(trail))
  } catch {}
}

type BoardOption = {
  at: string
  source: Source
  name: string
  label: string
  file: string
  meta?: string
  hasWarning?: boolean
}

export default function Stage() {
  const { view, error } = useLive<{ boards?: BoardRow[]; broken?: string }>("/")
  const { address, route, navigate, call } = useTab()
  const [tool, setTool] = useState<"select" | "pan">("select")
  const [snap, setSnap] = usePref<boolean>("canvas.snap", true)
  const [showGrid, setShowGrid] = usePref<boolean>("canvas.grid", false)
  const [camera, setCamera] = useState<CanvasCamera>({ tx: 0, ty: 0, zoom: 1 })
  const [overlaps, setOverlaps] = useState(0)
  const [selection, setSelection] = useState<SelectionSummary>({ ids: [], canInspectSingle: false, canEditNoteSingle: false })
  const [loadingBoard, setLoadingBoard] = useState(false)
  const [trail, setTrail] = useState<string[]>(() => readTrail(address))
  const stageHandleRef = useRef<SpatialStageHandle | null>(null)

  const boards = useMemo(() => view?.boards ?? [], [view?.boards])
  const activeBoard = boards.find((b) => route === b.at)
  const activeAt = activeBoard?.at
  const uri = activeBoard ? `${address}${activeBoard.at}` : address

  const options = useMemo<BoardOption[]>(
    () =>
      boards.map((b) => ({
        at: b.at,
        source: b.source,
        name: b.name,
        label: b.title || b.name.replaceAll("-", " "),
        file: b.file,
        meta: b.overlaps > 0 ? `!${b.overlaps}` : String(b.widgets),
        hasWarning: b.overlaps > 0,
      })),
    [boards],
  )

  const localOptions = options.filter((o) => o.source === "local")
  const trackedOptions = options.filter((o) => o.source === "tracked")

  const optionByAt = useMemo(() => new Map(options.map((o) => [o.at, o])), [options])
  const linkTargets = useMemo<ReadonlyMap<string, LinkTargetInfo>>(
    () => new Map(options.map((o) => [o.at, { label: o.label }])),
    [options],
  )
  const linksByBoard = useMemo(
    () => new Map(boards.filter((b) => b.links?.length).map((b) => [b.at, b.links!])),
    [boards],
  )

  useEffect(() => {
    writeTrail(address, trail)
  }, [address, trail])

  // Keep explicit breadcrumb trail coherent on browser back/forward navigation.
  useEffect(() => {
    if (!activeAt) return
    setTrail((cur) => {
      const idx = cur.indexOf(activeAt)

      if (idx !== -1) return cur.slice(0, idx)
      const valid = cur.filter((entry) => optionByAt.has(entry) && entry !== activeAt)

      return valid.length === cur.length ? cur : valid
    })
  }, [activeAt, optionByAt])

  const breadcrumbs = useMemo(() => {
    if (!activeAt) return []
    const validExplicit = trail.filter((entry) => optionByAt.has(entry) && entry !== activeAt)

    if (validExplicit.length > 0) return validExplicit

    return resolveAncestorTrail(activeAt, linksByBoard).filter((entry) => optionByAt.has(entry) && entry !== activeAt)
  }, [activeAt, linksByBoard, optionByAt, trail])

  const handleSelectFromPicker = useCallback(
    (targetAt: string) => {
      setTrail([])
      navigate(targetAt)
    },
    [navigate],
  )

  const handleOpenLink = useCallback(
    (targetAt: string) => {
      if (!activeAt || targetAt === activeAt) return
      setTrail(pushTrail(breadcrumbs, activeAt, targetAt))
      navigate(targetAt)
    },
    [activeAt, breadcrumbs, navigate],
  )

  const handleNavigateCrumb = useCallback(
    (index: number) => {
      const targetAt = breadcrumbs[index]

      if (!targetAt) return
      setTrail(breadcrumbs.slice(0, index))
      navigate(targetAt)
    },
    [breadcrumbs, navigate],
  )

  const handleCreateBoard = useCallback(async () => {
    const slug = `board-${Math.random().toString(36).slice(2, 6)}`
    const title = `Board ${boards.length + 1}`
    const answer = await call("/", "create_board", { source: "local", name: slug, title, state: "" })

    if (answer.outcome === "written") {
      setTrail([])
      navigate(`/boards/local/${slug}`)
    }
  }, [boards.length, call, navigate])

  const handleAddNote = useCallback(() => {
    stageHandleRef.current?.addStickyNote()
  }, [])

  const handleResolveOverlaps = useCallback(() => {
    if (!activeBoard) return
    void call(activeBoard.at, "resolve_overlaps", {})
  }, [activeBoard, call])

  const activeLabel = activeBoard ? activeBoard.title : "No board"

  useInspector(
    {
      id: "canvas-stage",
      name: "Studio Wall",
      slot: "frame/canvas",
      status: activeBoard && activeBoard.overlaps > 0 ? "warn" : undefined,
      summary: activeBoard ? `${activeBoard.title} (${activeBoard.source})` : `${boards.length} boards available`,
      facts: activeBoard
        ? {
            Widgets: activeBoard.widgets,
            Overlaps: activeBoard.overlaps,
            Zoom: `${Math.round(camera.zoom * 100)}%`,
          }
        : { Boards: boards.length },
      controls: [
        { id: "magnet", kind: "toggle", label: "Magnet guides", value: snap },
        { id: "grid", kind: "toggle", label: "Pinboard grid", value: showGrid },
        { id: "resolve", kind: "action", label: "Fix overlaps", disabled: !activeBoard || activeBoard.overlaps === 0 },
        { id: "fit", kind: "action", label: "Reset view", disabled: !activeBoard },
        { id: "new-board", kind: "action", label: "New draft" },
      ],
    },
    (controlId) => {
      if (controlId === "magnet") setSnap((cur) => !cur)
      else if (controlId === "grid") setShowGrid((cur) => !cur)
      else if (controlId === "resolve") handleResolveOverlaps()
      else if (controlId === "fit") stageHandleRef.current?.fit()
      else if (controlId === "new-board") void handleCreateBoard()
    }
  )

  const renderGroup = (label: string, items: BoardOption[]) => (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="font-mono text-badge tracking-wider text-muted-foreground/80 uppercase">{label}</DropdownMenuLabel>
      {items.map((item) => {
        const isCurrent = item.at === activeAt

        return (
          <DropdownMenuItem key={item.at} onSelect={() => handleSelectFromPicker(item.at)} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.meta && (
              <span className={cn("shrink-0 font-mono text-badge tabular-nums", item.hasWarning ? "text-warning" : "text-muted-foreground/75")}>
                {item.meta}
              </span>
            )}
            <CheckIcon aria-hidden className={cn("size-3 shrink-0", isCurrent ? "opacity-100" : "opacity-0")} />
          </DropdownMenuItem>
        )
      })}
    </DropdownMenuGroup>
  )

  const identity = (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Switch board"
                className="-ml-[7px] inline-flex size-row shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors
                  hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-foreground/[0.08]
                  aria-expanded:text-foreground"
              >
                <LayoutGridIcon aria-hidden className="size-glyph shrink-0" />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Switch board</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-76">
          {localOptions.length > 0 && renderGroup("Draft boards · .local/canvases", localOptions)}
          {localOptions.length > 0 && trackedOptions.length > 0 && <DropdownMenuSeparator />}
          {trackedOptions.length > 0 && renderGroup("Project boards · canvases", trackedOptions)}
          {options.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={() => void handleCreateBoard()} className="flex items-center gap-2 font-medium">
            <PlusIcon aria-hidden className="size-3.5 shrink-0" />
            <span>New board</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <nav aria-label="Board path" className="flex min-w-0 items-center gap-1">
        <Header.Crumb label="Imagine" onClick={() => navigate("/")} />
        {breadcrumbs.map((crumbAt, i) => {
          const crumb = optionByAt.get(crumbAt)

          if (!crumb) return null

          return (
            <Header.Crumb
              key={crumbAt}
              label={<span title={crumb.label} className="block max-w-52 truncate">{crumb.label}</span>}
              onClick={() => handleNavigateCrumb(i)}
            />
          )
        })}
        <span
          aria-current="page"
          className="inline-flex max-w-[28rem] min-w-0 items-center gap-1.5 px-1 text-body font-semibold text-foreground"
        >
          <span title={activeLabel} className="min-w-0 truncate">{activeLabel}</span>
          {loadingBoard && <Loader2Icon aria-label="Loading board" className="size-3 shrink-0 animate-spin text-muted-foreground/75" />}
        </span>
      </nav>

      <Header.Copy uri={uri} className="-mr-[7px] rounded-full" />
    </>
  )

  const toolbar = activeBoard ? (
    <>
      <Button
        variant={tool === "select" ? "secondary" : "ghost"}
        size="icon-sm"
        tip="Move & interact (middle-click drag to pan)"
        aria-pressed={tool === "select"}
        onClick={() => setTool("select")}
      >
        <MousePointer2Icon />
      </Button>
      <Button
        variant={tool === "pan" ? "secondary" : "ghost"}
        size="icon-sm"
        tip="Hand / Pan (double-click a widget to select & move)"
        aria-pressed={tool === "pan"}
        onClick={() => setTool("pan")}
      >
        <HandIcon />
      </Button>
      <Toolbar.Divider />
      <Button variant="ghost" size="icon-sm" tip="Add sticky note" onClick={handleAddNote}>
        <StickyNoteIcon />
      </Button>
      <Button
        variant={snap ? "secondary" : "ghost"}
        size="icon-sm"
        tip={snap ? "Magnet alignment on (Shift locks axis, Alt bypasses)" : "Magnet alignment off"}
        aria-pressed={snap}
        onClick={() => setSnap((was) => !was)}
      >
        <MagnetIcon />
      </Button>
      <Button
        variant={showGrid ? "secondary" : "ghost"}
        size="icon-sm"
        tip={showGrid ? "Hide pinboard grid" : "Show pinboard grid"}
        aria-pressed={showGrid}
        onClick={() => setShowGrid((was) => !was)}
      >
        <Grid3x3Icon />
      </Button>
      <Button
        variant={overlaps > 0 ? "secondary" : "ghost"}
        size="icon-sm"
        tip={overlaps > 0 ? `Auto-resolve ${overlaps} overlap${overlaps === 1 ? "" : "s"}` : "Wall clear — no overlaps"}
        disabled={overlaps === 0}
        onClick={handleResolveOverlaps}
      >
        <SparklesIcon className={overlaps > 0 ? "text-warning" : undefined} />
      </Button>
      <Toolbar.Divider />
      <Button variant="ghost" size="icon-sm" tip="Zoom out" onClick={() => stageHandleRef.current?.zoomBy(0.85)}>
        <MinusIcon />
      </Button>
      <button
        type="button"
        title="Reset zoom to 100%"
        onClick={() => stageHandleRef.current?.resetZoom()}
        className="h-row rounded-md px-1.5 font-mono text-meta text-muted-foreground tabular-nums hover:bg-muted hover:text-foreground"
      >
        {Math.round(camera.zoom * 100)}%
      </button>
      <Button variant="ghost" size="icon-sm" tip="Zoom in" onClick={() => stageHandleRef.current?.zoomBy(1.18)}>
        <PlusIcon />
      </Button>
      <Button variant="ghost" size="icon-sm" tip="Fit wall to screen" onClick={() => stageHandleRef.current?.fit()}>
        <Maximize2Icon />
      </Button>
    </>
  ) : undefined

  const selectionLabel =
    selection.ids.length === 1 ? (selection.singleTitle ?? "1 selected") : `${selection.ids.length} selected`

  const selectionBar =
    activeBoard && selection.ids.length > 0 ? (
      <>
        <span className="inline-flex max-w-36 min-w-0 items-center px-1 text-meta font-medium text-foreground tabular-nums">
          <span title={selectionLabel} className="min-w-0 truncate">{selectionLabel}</span>
        </span>
        {selection.canEditNoteSingle && (
          <Button variant="ghost" size="icon-sm" tip="Edit sticky note" onClick={() => stageHandleRef.current?.editSelectedNote()}>
            <PencilIcon />
          </Button>
        )}
        {selection.canInspectSingle && (
          <Button variant="ghost" size="icon-sm" tip="Inspect up close" onClick={() => stageHandleRef.current?.inspectSelected()}>
            <Maximize2Icon />
          </Button>
        )}
        {selection.ids.length >= 2 && (
          <Button variant="ghost" size="icon-sm" tip="Wrap selection in a frame" onClick={() => stageHandleRef.current?.groupSelectedInFrame()}>
            <GroupIcon />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          tip={selection.ids.length === 1 ? "Remove selected" : `Remove ${selection.ids.length} selected`}
          onClick={() => stageHandleRef.current?.removeSelected()}
          className="hover:text-destructive"
        >
          <Trash2Icon />
        </Button>
        <Toolbar.Divider />
        <Button variant="ghost" size="icon-sm" tip="Cancel selection (Esc)" onClick={() => stageHandleRef.current?.clearSelection()}>
          <XIcon />
        </Button>
      </>
    ) : undefined

  return (
    <Frame.Canvas
      id="canvas"
      identity={identity}
      headerExtra={selectionBar}
      toolbar={toolbar}
      toolbarLabel="Wall controls"
    >
      {error || view?.broken ? (
        <Content.Error title="Board unavailable" message={error ?? view?.broken} />
      ) : activeBoard ? (
        <SpatialStage
          boardAt={activeBoard.at}
          tool={tool}
          onToolChange={setTool}
          snap={snap}
          showGrid={showGrid}
          onToggleGrid={() => setShowGrid((was) => !was)}
          linkTargets={linkTargets}
          onOpenLink={handleOpenLink}
          onToggleSnap={() => setSnap((was) => !was)}
          onCameraChange={setCamera}
          onOverlapsChange={setOverlaps}
          onSelectionChange={setSelection}
          onLoadingChange={setLoadingBoard}
          stageHandleRef={stageHandleRef}
        />
      ) : (
        <Content.Empty>
          <p className="text-body font-medium text-foreground">No board here</p>
          <p className="mt-1 text-meta">
            Nothing stands at <code className="font-mono">{route}</code>: the board was deleted or renamed on disk.
          </p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => navigate("/")}>
            Back to Imagine
          </Button>
        </Content.Empty>
      )}
    </Frame.Canvas>
  )
}
