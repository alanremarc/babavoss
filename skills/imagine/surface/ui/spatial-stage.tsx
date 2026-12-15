// Spatial board stage (Imagine): positions declarative widgets (sheet, note, bare, frame) on an infinite wall with
// Move-by-default selection, marquee multi-select, SketchUp drafting inference, zoom-compensated resize corners,
// inline Markdown sticky-note editing, right-click context menu, nested board links, and live React ViewTree rendering.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react"
import {
  AlertTriangleIcon,
  ArrowUpRightIcon,
  HandIcon,
  Maximize2Icon,
  MousePointer2Icon,
  PencilIcon,
  RotateCcwIcon,
  SparklesIcon,
  StickyNoteIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import {
  cn,
  Content,
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "babavoss/kit"
import { useConventions, useShell, useTab } from "babavoss/ui"
import type { Source } from "../src/files.ts"
import {
  analyzeLayout,
  computeBounds,
  connectorGeometry,
  ELEMENT_TONES,
  inferMove,
  inferResize,
  minSizeFor,
  widgetsInMarquee,
  type AlignmentGuide,
  type ElementTone,
  type LayoutReport,
  type Rect,
  type SpatialEdge,
  type SpatialWidget,
} from "../src/spatial.ts"
import {
  canInspectView,
  extractNoteMarkdown,
  noteView,
  type WidgetChrome,
} from "../src/tree.ts"
import { BoardStateProvider, ViewTree, WidgetErrorBoundary, WidgetStateProvider } from "./view-tree.tsx"
import { WidgetScrollSurface } from "./widget-scroll.tsx"

export type CanvasCamera = { tx: number; ty: number; zoom: number }
export type LinkTargetInfo = { label: string }

export type SelectionSummary = {
  ids: string[]
  singleTitle?: string
  canInspectSingle: boolean
  canEditNoteSingle: boolean
}

export type SpatialStageHandle = {
  fit: () => void
  zoomBy: (factor: number) => void
  resetZoom: () => void
  addStickyNote: (at?: { x: number; y: number }) => void
  clearSelection: () => void
  removeSelected: () => void
  inspectSelected: () => void
  editSelectedNote: () => void
  groupSelectedInFrame: () => void
}

type BoardView = {
  title: string
  file: string
  source: Source
  name: string
  grid: number
  state?: Record<string, unknown>
  widgets: SpatialWidget[]
  edges: SpatialEdge[]
  layout: LayoutReport
  viewVersions?: Record<string, number>
  unknownViews?: string[]
  lastFeedback?: string
}

type DragState =
  | {
      kind: "pan"
      pointerId: number
      startX: number
      startY: number
      originTx: number
      originTy: number
      deselectOnRelease: boolean
      moved: boolean
    }
  | {
      kind: "marquee"
      pointerId: number
      startX: number
      startY: number
      startWorldX: number
      startWorldY: number
      baseSelection: string[]
      moved: boolean
    }
  | {
      kind: "move"
      pointerId: number
      items: { id: string; originX: number; originY: number; w: number; h: number }[]
      groupOrigin: Rect
      narrowToId?: string
      startX: number
      startY: number
      lastX: number
      lastY: number
      moved: boolean
      shiftLock: "x" | "y" | null
      arrowLock: "x" | "y" | null
    }
  | {
      kind: "resize"
      id: string
      chrome: WidgetChrome
      viewType?: string
      startX: number
      startY: number
      lastX: number
      lastY: number
      x: number
      y: number
      originW: number
      originH: number
    }

const TONE_STROKE: Record<ElementTone, string> = {
  neutral: "text-foreground/30",
  accent: "text-primary/50",
  success: "text-success/55",
  warning: "text-warning/60",
  danger: "text-destructive/55",
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 2.5

export function SpatialStage({
  boardAt,
  tool,
  onToolChange,
  snap,
  showGrid,
  onToggleGrid,
  linkTargets,
  onOpenLink,
  onToggleSnap,
  onCameraChange,
  onOverlapsChange,
  onSelectionChange,
  onLoadingChange,
  stageHandleRef,
}: {
  boardAt: string
  tool: "select" | "pan"
  onToolChange: (tool: "select" | "pan") => void
  snap: boolean
  showGrid: boolean
  onToggleGrid: () => void
  linkTargets: ReadonlyMap<string, LinkTargetInfo>
  onOpenLink: (targetAt: string) => void
  onToggleSnap: () => void
  onCameraChange: (camera: CanvasCamera) => void
  onOverlapsChange: (overlaps: number) => void
  onSelectionChange: (summary: SelectionSummary) => void
  onLoadingChange: (loading: boolean) => void
  stageHandleRef: { current: SpatialStageHandle | null }
}) {
  const { call, live } = useTab()
  const [view, setView] = useState<BoardView | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [revealed, setRevealed] = useState(false)
  const { mode, scale, motion } = useConventions()
  const {
    appearance: { theme, numbers },
  } = useShell()
  const stageRef = useRef<HTMLDivElement>(null)
  const [camera, setCamera] = useState<CanvasCamera>({ tx: 60, ty: 60, zoom: 1 })
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [inspectId, setInspectId] = useState<string | null>(null)
  const [editingNote, setEditingNote] = useState<{ id: string; body: string } | null>(null)
  const [pendingAdds, setPendingAdds] = useState<SpatialWidget[]>([])
  const [pendingRemoves, setPendingRemoves] = useState<ReadonlySet<string>>(() => new Set())
  const [contextTarget, setContextTarget] = useState<{ worldX: number; worldY: number; elementId: string | null }>({
    worldX: 160,
    worldY: 120,
    elementId: null,
  })
  const [drafts, setDrafts] = useState<Record<string, { x: number; y: number; w: number; h: number; seq: number }>>({})
  const draftsRef = useRef(drafts)
  const draftSeqRef = useRef(1)
  const [draggingKind, setDraggingKind] = useState<DragState["kind"] | null>(null)
  const [draggingIds, setDraggingIds] = useState<ReadonlySet<string>>(() => new Set())
  const [originGhost, setOriginGhost] = useState<Rect | null>(null)
  const [activeGuides, setActiveGuides] = useState<AlignmentGuide[]>([])
  const [inferenceLabel, setInferenceLabel] = useState<string | undefined>(undefined)
  const [acquiredIds, setAcquiredIds] = useState<string[]>([])
  const acquiredRef = useRef<string[]>([])
  const recentHoverRef = useRef<{ id: string; at: number }[]>([])
  const dwellRef = useRef<{ id: string; since: number } | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const fittedBoardRef = useRef<string | null>(null)
  const cameraRef = useRef(camera)

  draftsRef.current = drafts
  cameraRef.current = camera

  // Subscribe non-suspendingly so switching boards immediately opens an empty wall while the new board loads.
  useEffect(() => {
    setView(undefined)
    setError(undefined)
    setRevealed(false)
    setSelectedIds([])
    setMarquee(null)
    setInspectId(null)
    setEditingNote(null)
    setDrafts({})
    setPendingAdds([])
    setPendingRemoves(new Set())
    fittedBoardRef.current = null
    onLoadingChange(true)

    return live<BoardView>(
      boardAt,
      (next) => {
        setError(undefined)
        setView(next)
        onLoadingChange(false)
      },
      (err) => {
        setError(err)
        onLoadingChange(false)
      },
    )
  }, [boardAt, live, onLoadingChange])

  // Drop settled optimistic drafts, pending adds, and pending removes once the live server view catches up.
  useEffect(() => {
    if (!view) return
    const serverIds = new Set(view.widgets.map((el) => el.id))

    setPendingAdds((cur) => {
      if (cur.length === 0) return cur
      const next = cur.filter((w) => !serverIds.has(w.id))

      return next.length === cur.length ? cur : next
    })
    setPendingRemoves((cur) => {
      if (cur.size === 0) return cur
      const next = new Set([...cur].filter((id) => serverIds.has(id)))

      return next.size === cur.size ? cur : next
    })
    setDrafts((cur) => {
      let changed = false
      const next = { ...cur }

      for (const [id, d] of Object.entries(cur)) {
        if (draggingIds.has(id)) continue
        const server = view.widgets.find((el) => el.id === id)

        if (!server || (server.x === d.x && server.y === d.y && server.w === d.w && server.h === d.h)) {
          delete next[id]
          changed = true
        }
      }

      return changed ? next : cur
    })
  }, [view, draggingIds])

  useEffect(() => {
    onCameraChange(camera)
  }, [camera, onCameraChange])

  const liveWidgets = useMemo<SpatialWidget[]>(() => {
    if (!view) return []
    const serverIds = new Set(view.widgets.map((el) => el.id))
    const merged = [
      ...view.widgets.filter((el) => !pendingRemoves.has(el.id)),
      ...pendingAdds.filter((el) => !serverIds.has(el.id) && !pendingRemoves.has(el.id)),
    ]

    return merged.map((el) => {
      const d = drafts[el.id]

      return d ? { ...el, x: d.x, y: d.y, w: d.w, h: d.h } : el
    })
  }, [view, drafts, pendingAdds, pendingRemoves])

  const liveReport = useMemo(() => {
    if (!view) return null

    return analyzeLayout(liveWidgets, view.grid, view.edges)
  }, [view, liveWidgets])

  const liveOverlapMap = useMemo(() => {
    const map = new Map<string, string[]>()

    if (!liveReport) return map
    for (const issue of liveReport.overlaps) {
      map.set(issue.a, [...(map.get(issue.a) ?? []), issue.b])
      map.set(issue.b, [...(map.get(issue.b) ?? []), issue.a])
    }

    return map
  }, [liveReport])

  useEffect(() => {
    if (liveReport) onOverlapsChange(liveReport.overlapCount)
  }, [liveReport, onOverlapsChange])

  const fit = useCallback(() => {
    const host = stageRef.current

    if (!host || !liveReport) return
    const rect = host.getBoundingClientRect()

    if (rect.width <= 0 || rect.height <= 0) return
    if (!liveReport.bounds) {
      setCamera({ tx: Math.round(rect.width / 2 - 200), ty: Math.round(rect.height / 2 - 120), zoom: 1 })

      return
    }

    const pad = 96
    const b = liveReport.bounds
    const availW = Math.max(120, rect.width - pad * 2)
    const availH = Math.max(120, rect.height - pad * 2)
    const zoom = Math.max(MIN_ZOOM, Math.min(1.12, Math.min(availW / Math.max(1, b.width), availH / Math.max(1, b.height))))
    const tx = Math.round((rect.width - b.width * zoom) / 2 - b.minX * zoom)
    const ty = Math.round((rect.height - b.height * zoom) / 2 - b.minY * zoom)

    setCamera({ tx, ty, zoom: Number(zoom.toFixed(3)) })
  }, [liveReport])

  const zoomBy = useCallback((factor: number) => {
    const host = stageRef.current
    const rect = host?.getBoundingClientRect()
    const cx = rect ? rect.width / 2 : 400
    const cy = rect ? rect.height / 2 : 300

    setCamera((cur) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((cur.zoom * factor).toFixed(3))))
      const ratio = nextZoom / cur.zoom

      return {
        zoom: nextZoom,
        tx: Math.round(cx - (cx - cur.tx) * ratio),
        ty: Math.round(cy - (cy - cur.ty) * ratio),
      }
    })
  }, [])

  const resetZoom = useCallback(() => {
    setCamera((cur) => ({ ...cur, zoom: 1 }))
  }, [])

  const viewportCenter = useCallback(() => {
    const host = stageRef.current
    const rect = host?.getBoundingClientRect()
    const cur = cameraRef.current
    const cx = rect ? rect.width / 2 : 400
    const cy = rect ? rect.height / 2 : 300

    return {
      x: Math.round((cx - cur.tx) / cur.zoom),
      y: Math.round((cy - cur.ty) / cur.zoom),
    }
  }, [])

  const addStickyNote = useCallback(
    (at?: { x: number; y: number }) => {
      if (!view) return
      const pos = at ?? viewportCenter()
      const id = `note-${Math.random().toString(36).slice(2, 6)}`
      const x = Math.round(pos.x - 110)
      const y = Math.round(pos.y - 60)
      const maxZ = view.widgets.reduce((max, el) => Math.max(max, el.z), 0)
      const optimistic: SpatialWidget = {
        id,
        chrome: "note",
        x,
        y,
        w: 220,
        h: 120,
        title: "Sticky note",
        tone: "neutral",
        z: maxZ + 1,
        view: noteView(""),
      }

      setPendingAdds((cur) => [...cur, optimistic])
      setSelectedIds([id])
      setEditingNote({ id, body: "" })

      void call(boardAt, "place", {
        id,
        chrome: "note",
        title: "Sticky note",
        view: "",
        markdown: "",
        state: "",
        tag: "",
        salience: "normal",
        link: "",
        x,
        y,
        w: 220,
        h: 120,
        tone: "neutral",
        snap: false,
      }).then((answer) => {
        if (answer.outcome === "refused") {
          setPendingAdds((cur) => cur.filter((w) => w.id !== id))
          setEditingNote((cur) => (cur?.id === id ? null : cur))
        }
      })
    },
    [boardAt, call, view, viewportCenter],
  )

  const commitEditingNote = useCallback(() => {
    if (!editingNote || !view) {
      setEditingNote(null)

      return
    }
    const draft = editingNote
    const existing = liveWidgets.find((el) => el.id === draft.id)

    setEditingNote(null)
    if (!existing) return
    const prevBody = extractNoteMarkdown(existing.view)

    if (prevBody === draft.body) return
    setPendingAdds((cur) => cur.map((w) => (w.id === draft.id ? { ...w, view: noteView(draft.body) } : w)))
    void call(boardAt, "set_view", {
      id: existing.id,
      view: "",
      markdown: draft.body,
      state: "",
      title: "",
      tag: "",
      chrome: "",
      salience: "",
      tone: "",
      link: "",
    })
  }, [boardAt, call, editingNote, liveWidgets, view])

  // Fit camera before first paint of the loaded board.
  useLayoutEffect(() => {
    if (!view) return
    if (fittedBoardRef.current === boardAt) return
    fittedBoardRef.current = boardAt
    fit()
  }, [boardAt, view, fit])

  // Fade the fitted board content in smoothly once loaded (never cancelled by unrelated view updates).
  const hasView = Boolean(view)

  useEffect(() => {
    if (!hasView) return
    const raf = requestAnimationFrame(() => setRevealed(true))

    return () => cancelAnimationFrame(raf)
  }, [boardAt, hasView])

  const runResolve = useCallback(() => {
    if (!view) return
    void call(boardAt, "resolve_overlaps", {})
  }, [boardAt, call, view])

  const runRemoveMany = useCallback(
    (ids: readonly string[]) => {
      if (!view || ids.length === 0) return
      const removeSet = new Set(ids)

      setSelectedIds((cur) => cur.filter((id) => !removeSet.has(id)))
      setEditingNote((cur) => (cur && removeSet.has(cur.id) ? null : cur))
      setInspectId((cur) => (cur && removeSet.has(cur) ? null : cur))
      setPendingAdds((cur) => cur.filter((w) => !removeSet.has(w.id)))
      setPendingRemoves((cur) => new Set([...cur, ...ids]))

      for (const id of ids) {
        void call(boardAt, "remove", { id }).then((answer) => {
          if (answer.outcome === "refused") {
            setPendingRemoves((cur) => {
              const next = new Set(cur)

              next.delete(id)

              return next
            })
          }
        })
      }
    },
    [boardAt, call, view],
  )

  const clearSelection = useCallback(() => setSelectedIds([]), [])

  const removeSelected = useCallback(() => {
    runRemoveMany(selectedIds)
  }, [runRemoveMany, selectedIds])

  const inspectSelected = useCallback(() => {
    if (selectedIds.length === 1) setInspectId(selectedIds[0]!)
  }, [selectedIds])

  const editSelectedNote = useCallback(() => {
    if (selectedIds.length !== 1) return
    const note = liveWidgets.find((el) => el.id === selectedIds[0] && el.chrome === "note")

    if (note) setEditingNote({ id: note.id, body: extractNoteMarkdown(note.view) })
  }, [liveWidgets, selectedIds])

  const groupSelectedInFrame = useCallback(() => {
    if (!view || selectedIds.length < 2) return
    const id = `frame-${Math.random().toString(36).slice(2, 6)}`

    void call(boardAt, "fit_frame", {
      id,
      title: "Group",
      members: selectedIds.join(","),
      padding: 40,
      tag: "",
      tone: "neutral",
      link: "",
    })
  }, [boardAt, call, selectedIds, view])

  useEffect(() => {
    stageHandleRef.current = {
      fit,
      zoomBy,
      resetZoom,
      addStickyNote,
      clearSelection,
      removeSelected,
      inspectSelected,
      editSelectedNote,
      groupSelectedInFrame,
    }

    return () => {
      stageHandleRef.current = null
    }
  }, [
    fit,
    zoomBy,
    resetZoom,
    addStickyNote,
    clearSelection,
    removeSelected,
    inspectSelected,
    editSelectedNote,
    groupSelectedInFrame,
    stageHandleRef,
  ])

  // Keep selectedIds pruned to live widgets (including optimistic adds) and notify the parent header selection bar.
  useEffect(() => {
    if (!view) {
      onSelectionChange({ ids: [], canInspectSingle: false, canEditNoteSingle: false })

      return
    }
    const liveIds = new Set(liveWidgets.map((el) => el.id))
    const valid = selectedIds.filter((id) => liveIds.has(id))

    if (valid.length !== selectedIds.length) {
      setSelectedIds(valid)

      return
    }
    const sole = valid.length === 1 ? liveWidgets.find((el) => el.id === valid[0]) : undefined

    onSelectionChange({
      ids: valid,
      ...(sole ? { singleTitle: sole.title || sole.id } : {}),
      canInspectSingle: Boolean(sole && canInspectView(sole.view, sole.chrome)),
      canEditNoteSingle: Boolean(sole && sole.chrome === "note"),
    })
  }, [view, liveWidgets, selectedIds, onSelectionChange])

  const seedAcquiredRefs = useCallback((excludeIds: readonly string[]) => {
    const excluded = new Set(excludeIds)
    const now = Date.now()
    const fresh = recentHoverRef.current
      .filter((entry) => !excluded.has(entry.id) && now - entry.at <= 8_000)
      .map((entry) => entry.id)
      .slice(-2)

    acquiredRef.current = fresh
    setAcquiredIds(fresh)
    dwellRef.current = null
  }, [])

  const applyDragInference = useCallback(
    (clientX: number, clientY: number, shiftKey: boolean, altKey: boolean) => {
      const active = dragRef.current

      if (!active || !view || active.kind === "pan" || active.kind === "marquee") return
      const dx = clientX - active.startX
      const dy = clientY - active.startY
      const curCam = cameraRef.current
      const zoom = curCam.zoom
      const worldDx = dx / zoom
      const worldDy = dy / zoom
      const threshold = Math.max(5, Math.min(16, 8 / zoom))
      const movingSet = new Set(active.kind === "move" ? active.items.map((item) => item.id) : [active.id])
      const peers = view.widgets.filter((el) => !movingSet.has(el.id))

      const hostRect = stageRef.current?.getBoundingClientRect()

      if (hostRect) {
        const wx = (clientX - hostRect.left - curCam.tx) / zoom
        const wy = (clientY - hostRect.top - curCam.ty) / zoom
        const hit =
          peers.find((p) => p.chrome !== "frame" && wx >= p.x && wx <= p.x + p.w && wy >= p.y && wy <= p.y + p.h) ??
          peers.find((p) => wx >= p.x && wx <= p.x + p.w && wy >= p.y && wy <= p.y + p.h)
        const now = Date.now()

        if (hit) {
          if (dwellRef.current?.id === hit.id) {
            if (now - dwellRef.current.since >= 120 && !acquiredRef.current.includes(hit.id)) {
              const next = [...acquiredRef.current.filter((id) => id !== hit.id), hit.id].slice(-2)

              acquiredRef.current = next
              setAcquiredIds(next)
            }
          } else {
            dwellRef.current = { id: hit.id, since: now }
          }
        } else {
          dwellRef.current = null
        }
      }

      if (active.kind === "move") {
        active.lastX = clientX
        active.lastY = clientY
        if (!active.moved) {
          if (Math.hypot(dx, dy) < 4) return
          active.moved = true
          try {
            stageRef.current?.setPointerCapture(active.pointerId)
          } catch {}
          setDraggingKind("move")
          setDraggingIds(new Set(active.items.map((item) => item.id)))
          setOriginGhost(active.groupOrigin)
        }
        if (shiftKey) {
          if (!active.shiftLock && Math.hypot(dx, dy) >= 4) {
            active.shiftLock = Math.abs(dx) >= Math.abs(dy) ? "x" : "y"
          }
        } else {
          active.shiftLock = null
        }

        const axisLock = active.arrowLock ?? active.shiftLock
        const rawGroup: Rect = {
          x: active.groupOrigin.x + worldDx,
          y: active.groupOrigin.y + worldDy,
          w: active.groupOrigin.w,
          h: active.groupOrigin.h,
        }
        const result = inferMove(rawGroup, active.groupOrigin, peers, {
          enabled: snap && !altKey,
          threshold,
          axisLock,
          preferredIds: acquiredRef.current,
        })
        const shiftX = result.rect.x - active.groupOrigin.x
        const shiftY = result.rect.y - active.groupOrigin.y
        const seq = draftSeqRef.current++

        setDrafts((cur) => {
          const next = { ...cur }

          for (const item of active.items) {
            next[item.id] = { x: item.originX + shiftX, y: item.originY + shiftY, w: item.w, h: item.h, seq }
          }

          return next
        })
        setActiveGuides(result.guides)
        setInferenceLabel(result.label)
      } else if (active.kind === "resize") {
        active.lastX = clientX
        active.lastY = clientY
        const min = minSizeFor(active.chrome, active.viewType)
        const result = inferResize(
          {
            x: active.x,
            y: active.y,
            w: Math.max(min.w, active.originW + worldDx),
            h: Math.max(min.h, active.originH + worldDy),
          },
          { x: active.x, y: active.y, w: active.originW, h: active.originH },
          peers,
          {
            enabled: snap && !altKey,
            threshold,
            lockAspect: shiftKey,
            chrome: active.chrome,
            viewType: active.viewType,
            preferredIds: acquiredRef.current,
          },
        )
        const seq = draftSeqRef.current++

        setDrafts((cur) => ({ ...cur, [active.id]: { ...result.rect, seq } }))
        setActiveGuides(result.guides)
        setInferenceLabel(result.label)
      }
    },
    [snap, view],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const active = dragRef.current

      if (active && (active.kind === "move" || active.kind === "resize")) {
        if (active.kind === "move" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          event.preventDefault()
          active.arrowLock = active.arrowLock === "x" ? null : "x"
          applyDragInference(active.lastX, active.lastY, event.shiftKey, event.altKey)

          return
        }
        if (active.kind === "move" && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
          event.preventDefault()
          active.arrowLock = active.arrowLock === "y" ? null : "y"
          applyDragInference(active.lastX, active.lastY, event.shiftKey, event.altKey)

          return
        }
        if (event.key === "Shift" || event.key === "Alt") {
          applyDragInference(active.lastX, active.lastY, event.shiftKey, event.altKey)

          return
        }
      }

      if (event.key === "Escape" && inspectId) {
        event.preventDefault()
        setInspectId(null)

        return
      }
      if (event.key === "Escape" && selectedIds.length > 0) {
        event.preventDefault()
        setSelectedIds([])

        return
      }
      if (selectedIds.length === 0 || inspectId) return
      const target = event.target as HTMLElement | null

      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault()
        runRemoveMany(selectedIds)
      }
    }

    const onKeyUp = (event: KeyboardEvent) => {
      const active = dragRef.current

      if (active && (active.kind === "move" || active.kind === "resize") && (event.key === "Shift" || event.key === "Alt")) {
        applyDragInference(active.lastX, active.lastY, event.shiftKey, event.altKey)
      }
    }

    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)

    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
    }
  }, [selectedIds, inspectId, runRemoveMany, applyDragInference])

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault()

    const host = stageRef.current

    if (!host) return
    const rect = host.getBoundingClientRect()

    if (event.ctrlKey || event.metaKey) {
      const px = event.clientX - rect.left
      const py = event.clientY - rect.top
      const factor = Math.exp(-event.deltaY * 0.004)

      setCamera((cur) => {
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((cur.zoom * factor).toFixed(3))))
        const ratio = nextZoom / cur.zoom

        return {
          zoom: nextZoom,
          tx: Math.round(px - (px - cur.tx) * ratio),
          ty: Math.round(py - (py - cur.ty) * ratio),
        }
      })

      return
    }

    setCamera((cur) => ({
      ...cur,
      tx: Math.round(cur.tx - event.deltaX),
      ty: Math.round(cur.ty - event.deltaY),
    }))
  }

  const onStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // Middle mouse button always pans in both tools without disturbing selection.
    if (event.button === 1) {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      setDraggingKind("pan")
      dragRef.current = {
        kind: "pan",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originTx: camera.tx,
        originTy: camera.ty,
        deselectOnRelease: false,
        moved: true,
      }

      return
    }

    if (event.button !== 0) return

    if (tool === "pan") {
      dragRef.current = {
        kind: "pan",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originTx: camera.tx,
        originTy: camera.ty,
        deselectOnRelease: selectedIds.length > 0,
        moved: false,
      }

      return
    }

    // In Move mode, pressing & dragging on empty wall background starts a marquee area selection (Shift unions).
    if (event.target === event.currentTarget || (event.target as HTMLElement).dataset.canvasBg === "1") {
      const hostRect = stageRef.current?.getBoundingClientRect()
      const curCam = cameraRef.current
      const startWorldX = hostRect ? (event.clientX - hostRect.left - curCam.tx) / curCam.zoom : 0
      const startWorldY = hostRect ? (event.clientY - hostRect.top - curCam.ty) / curCam.zoom : 0
      const baseSelection = event.shiftKey ? selectedIds : []

      if (!event.shiftKey && selectedIds.length > 0) setSelectedIds([])
      dragRef.current = {
        kind: "marquee",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startWorldX,
        startWorldY,
        baseSelection,
        moved: false,
      }
    }
  }

  const onStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = dragRef.current

    if (!active) {
      const hoveredId = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-element-id]")?.dataset.elementId

      if (hoveredId) {
        const now = Date.now()
        const existing = recentHoverRef.current

        if (existing[existing.length - 1]?.id !== hoveredId) {
          recentHoverRef.current = [...existing.filter((e) => e.id !== hoveredId && now - e.at <= 8_000), { id: hoveredId, at: now }].slice(-2)
        } else {
          existing[existing.length - 1]!.at = now
        }
      }

      return
    }
    if (!view) return
    const dx = event.clientX - active.startX
    const dy = event.clientY - active.startY

    if (active.kind === "pan") {
      if (!active.moved) {
        if (Math.hypot(dx, dy) < 4) return
        active.moved = true
        try {
          stageRef.current?.setPointerCapture(active.pointerId)
        } catch {}
        if (active.deselectOnRelease) setSelectedIds([])
        setDraggingKind("pan")
      }
      setCamera((cur) => ({
        ...cur,
        tx: Math.round(active.originTx + dx),
        ty: Math.round(active.originTy + dy),
      }))

      return
    }

    if (active.kind === "marquee") {
      if (!active.moved) {
        if (Math.hypot(dx, dy) < 4) return
        active.moved = true
        try {
          stageRef.current?.setPointerCapture(active.pointerId)
        } catch {}
        setDraggingKind("marquee")
      }
      const hostRect = stageRef.current?.getBoundingClientRect()
      const curCam = cameraRef.current
      const wx = hostRect ? (event.clientX - hostRect.left - curCam.tx) / curCam.zoom : active.startWorldX
      const wy = hostRect ? (event.clientY - hostRect.top - curCam.ty) / curCam.zoom : active.startWorldY
      const rect: Rect = {
        x: Math.min(active.startWorldX, wx),
        y: Math.min(active.startWorldY, wy),
        w: Math.abs(wx - active.startWorldX),
        h: Math.abs(wy - active.startWorldY),
      }
      const hit = widgetsInMarquee(rect, liveWidgets)
      const merged = active.baseSelection.length > 0 ? [...new Set([...active.baseSelection, ...hit])] : hit

      setMarquee(rect)
      setSelectedIds(merged)

      return
    }

    applyDragInference(event.clientX, event.clientY, event.shiftKey, event.altKey)
  }

  const endDrag = () => {
    const active = dragRef.current

    if (!active) return
    dragRef.current = null
    setDraggingKind(null)
    setDraggingIds(new Set())
    setMarquee(null)
    setOriginGhost(null)
    setActiveGuides([])
    setInferenceLabel(undefined)
    acquiredRef.current = []
    setAcquiredIds([])
    dwellRef.current = null

    if (active.kind === "pan") {
      if (!active.moved && active.deselectOnRelease) setSelectedIds([])

      return
    }
    if (active.kind === "marquee") return

    if (active.kind === "move") {
      if (!active.moved) {
        if (active.narrowToId) setSelectedIds([active.narrowToId])

        return
      }
      if (!view) return

      const movedEntries: { id: string; x: number; y: number; w: number; h: number; seq: number }[] = []

      for (const item of active.items) {
        const d = draftsRef.current[item.id]

        if (d) movedEntries.push({ id: item.id, ...d })
      }
      if (movedEntries.length === 0) return

      const unchanged = movedEntries.every((entry) => {
        const orig = active.items.find((i) => i.id === entry.id)

        return orig && entry.x === orig.originX && entry.y === orig.originY
      })
      const revertDrafts = () => {
        setDrafts((cur) => {
          const next = { ...cur }

          for (const entry of movedEntries) {
            if (next[entry.id]?.seq === entry.seq) delete next[entry.id]
          }

          return next
        })
      }

      if (unchanged) {
        revertDrafts()

        return
      }

      const req =
        movedEntries.length === 1
          ? call(boardAt, "move", {
              id: movedEntries[0]!.id,
              x: movedEntries[0]!.x,
              y: movedEntries[0]!.y,
              w: movedEntries[0]!.w,
              h: movedEntries[0]!.h,
              snap: false,
            })
          : call(boardAt, "move_many", {
              moves: JSON.stringify(movedEntries.map(({ id, x, y }) => ({ id, x, y }))),
            })

      void req.then((answer) => {
        if (answer.outcome === "refused") revertDrafts()
      }, revertDrafts)

      return
    }

    if (active.kind === "resize") {
      const finalDraft = draftsRef.current[active.id]

      if (!finalDraft || !view) return
      const unchanged =
        finalDraft.x === active.x && finalDraft.y === active.y && finalDraft.w === active.originW && finalDraft.h === active.originH
      const revert = () => {
        setDrafts((cur) => {
          if (cur[active.id]?.seq !== finalDraft.seq) return cur
          const next = { ...cur }

          delete next[active.id]

          return next
        })
      }

      if (unchanged) {
        revert()

        return
      }

      void call(boardAt, "move", {
        id: active.id,
        x: finalDraft.x,
        y: finalDraft.y,
        w: finalDraft.w,
        h: finalDraft.h,
        snap: false,
      }).then((answer) => {
        if (answer.outcome === "refused") revert()
      }, revert)
    }
  }

  const byId = useMemo(() => new Map(liveWidgets.map((el) => [el.id, el])), [liveWidgets])
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const soleSelectedEl = selectedIds.length === 1 ? byId.get(selectedIds[0]!) : undefined
  const activeRefIds = useMemo(() => {
    const ids = new Set<string>(acquiredIds)

    for (const g of activeGuides) {
      if ((g.kind === "edge" || g.kind === "center" || g.kind === "size") && g.refId) ids.add(g.refId)
    }

    return ids
  }, [acquiredIds, activeGuides])
  const spotlightIds = useMemo(() => {
    if (selectedIds.length === 0) return null
    if (selectedIds.length === 1) {
      if (!soleSelectedEl || soleSelectedEl.chrome === "frame") return null
      const ids = new Set<string>([soleSelectedEl.id])

      for (const edge of view?.edges ?? []) {
        if (edge.from === soleSelectedEl.id) ids.add(edge.to)
        else if (edge.to === soleSelectedEl.id) ids.add(edge.from)
      }

      return ids
    }

    return new Set(selectedIds)
  }, [selectedIds, soleSelectedEl, view?.edges])

  if (error) return <Content.Error title="Board unavailable" message={error} />

  const sortedWidgets = [...liveWidgets].sort((a, b) => a.z - b.z)
  const gridStep = Math.max(8, (view?.grid ?? 20) * camera.zoom)
  const reduced = motion === "reduced"
  const gridVisible = showGrid
  const viewVersions = view?.viewVersions ?? {}

  // Keep the corner resize hit target at least 24×24 screen pixels and draw the indicator outside the card.
  const resizeScale = 1 / Math.min(1, Math.max(MIN_ZOOM, camera.zoom))
  const resizeHit = Math.round(24 * resizeScale)
  const resizeOutset = Math.round(14 * resizeScale)
  const resizeGrip = Math.round(10 * resizeScale)
  const resizeBracketOffset = Math.round(8 * resizeScale)
  const resizeStroke = Number((1.75 * resizeScale).toFixed(2))

  const ctxEl = contextTarget.elementId ? byId.get(contextTarget.elementId) : undefined
  const ctxLink = ctxEl?.link ? linkTargets.get(ctxEl.link) : undefined

  return (
    <BoardStateProvider key={boardAt} initialState={view?.state} viewVersions={viewVersions}>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            ref={stageRef}
            data-canvas-bg="1"
            onContextMenuCapture={(event) => {
              const host = stageRef.current
              const rect = host?.getBoundingClientRect()
              const cur = cameraRef.current
              const worldX = rect ? Math.round((event.clientX - rect.left - cur.tx) / cur.zoom) : 160
              const worldY = rect ? Math.round((event.clientY - rect.top - cur.ty) / cur.zoom) : 120
              const elementId = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-element-id]")?.dataset.elementId ?? null

              setContextTarget({ worldX, worldY, elementId })
            }}
            onWheel={onWheel}
            onMouseDown={(e) => {
              if (e.button === 1) e.preventDefault()
            }}
            onPointerDown={onStagePointerDown}
            onPointerMove={onStagePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className={cn(
              "wall-stage relative flex h-full min-h-0 flex-1 overflow-hidden select-none",
              draggingKind === "pan" ? "cursor-grabbing" : tool === "pan" ? "cursor-grab active:cursor-grabbing" : "cursor-default",
            )}
            style={
              gridVisible
                ? {
                    backgroundImage: "radial-gradient(circle, var(--wall-dot) 1px, transparent 1px)",
                    backgroundSize: `${gridStep}px ${gridStep}px`,
                    backgroundPosition: `${camera.tx}px ${camera.ty}px`,
                  }
                : undefined
            }
          >
            {/* World-space stage — renders empty immediately on switch, fades in smoothly once fitted */}
            {view && (
            <div
              data-canvas-bg="1"
              className={cn(
                "pointer-events-none absolute top-0 left-0 origin-top-left",
                !reduced && "transition-opacity duration-200 ease-out",
                revealed ? "opacity-100" : "opacity-0",
              )}
              style={{ transform: `translate3d(${camera.tx}px, ${camera.ty}px, 0) scale(${camera.zoom})` }}
            >
              {/* Directional connectors */}
              <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1}>
                <defs>
                  {ELEMENT_TONES.map((tone) => (
                    <marker
                      key={tone}
                      id={`studio-chevron-${tone}`}
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6.5"
                      markerHeight="6.5"
                      orient="auto-start-reverse"
                      className={TONE_STROKE[tone]}
                    >
                      <path d="M 2 2 L 8 5 L 2 8" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
                    </marker>
                  ))}
                </defs>
                {view.edges.map((edge) => {
                  const fromEl = byId.get(edge.from)
                  const toEl = byId.get(edge.to)

                  if (!fromEl || !toEl) return null
                  const isBranch = edge.style === "branch"
                  const edgeTone: ElementTone = edge.tone ?? (isBranch ? toEl.tone : "neutral")
                  const geom = connectorGeometry(fromEl, toEl, edge.route ?? "curve")
                  const strokeWidth = isBranch ? (fromEl.view?.type === "Topic" ? 1.75 : 1.25) : 1.25
                  const edgeDimmed =
                    spotlightIds !== null &&
                    (selectedIds.length === 1
                      ? edge.from !== soleSelectedEl?.id && edge.to !== soleSelectedEl?.id
                      : !(selectedSet.has(edge.from) && selectedSet.has(edge.to)))

                  return (
                    <g key={edge.id} className={cn(TONE_STROKE[edgeTone], edgeDimmed && "opacity-15")}>
                      <path
                        d={geom.path}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={edge.style === "dashed" ? "4 4" : undefined}
                        markerEnd={isBranch ? undefined : `url(#studio-chevron-${edgeTone})`}
                      />
                      {edge.label && (
                        <g transform={`translate(${geom.midX}, ${geom.midY})`}>
                          <rect
                            x={-(edge.label.length * 3.1 + 7)}
                            y={-9}
                            width={edge.label.length * 6.2 + 14}
                            height={18}
                            rx={4}
                            style={{ fill: "var(--wall-bg)" }}
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            className="fill-muted-foreground/85 text-badge"
                          >
                            {edge.label}
                          </text>
                        </g>
                      )}
                    </g>
                  )
                })}
              </svg>

              {/* Origin ghost outline during drag */}
              {originGhost && (
                <div
                  aria-hidden
                  style={{
                    left: originGhost.x,
                    top: originGhost.y,
                    width: originGhost.w,
                    height: originGhost.h,
                  }}
                  className="pointer-events-none absolute rounded-[4px] border border-dashed border-foreground/22 bg-foreground/[0.02]"
                />
              )}

              {/* Declarative Widgets */}
              {sortedWidgets.map((el) => {
                const isSelected = selectedSet.has(el.id)
                const isFocused = selectedIds.length === 1 && selectedIds[0] === el.id
                const canMoveThis = tool === "select" || isSelected
                const overlaps = liveOverlapMap.get(el.id) ?? []
                const hasOverlap = overlaps.length > 0
                const isDragging = draggingIds.has(el.id)
                const isReferenced = draggingIds.size > 0 && !isDragging && activeRefIds.has(el.id)
                const isFrame = el.chrome === "frame"
                const isBare = el.chrome === "bare"
                const isNote = el.chrome === "note"
                const isPill = el.chrome === "sheet" && el.view?.type === "Pill"
                const isTopic = el.chrome === "sheet" && el.view?.type === "Topic"
                const isDimmed = spotlightIds !== null && !isFrame && !isBare && !spotlightIds.has(el.id)
                const linkedTarget = el.link ? linkTargets.get(el.link) : undefined
                const openLinked = () => {
                  if (el.link && linkedTarget) onOpenLink(el.link)
                }

                const startMove = (event: ReactPointerEvent<HTMLElement>) => {
                  if (!canMoveThis || event.button !== 0) return
                  event.stopPropagation()

                  if (tool === "select" && event.shiftKey) {
                    setSelectedIds((cur) => (cur.includes(el.id) ? cur.filter((id) => id !== el.id) : [...cur, el.id]))

                    return
                  }

                  const moveIds = isSelected && selectedIds.length > 1 ? selectedIds : [el.id]

                  if (!isSelected) setSelectedIds([el.id])

                  const moveEls = moveIds.map((id) => byId.get(id)).filter((item): item is SpatialWidget => Boolean(item))
                  const bounds = computeBounds(moveEls)
                  const groupOrigin: Rect = bounds
                    ? { x: bounds.minX, y: bounds.minY, w: bounds.width, h: bounds.height }
                    : { x: el.x, y: el.y, w: el.w, h: el.h }

                  seedAcquiredRefs(moveIds)
                  dragRef.current = {
                    kind: "move",
                    pointerId: event.pointerId,
                    items: moveEls.map((item) => ({ id: item.id, originX: item.x, originY: item.y, w: item.w, h: item.h })),
                    groupOrigin,
                    ...(isSelected && selectedIds.length > 1 ? { narrowToId: el.id } : {}),
                    startX: event.clientX,
                    startY: event.clientY,
                    lastX: event.clientX,
                    lastY: event.clientY,
                    moved: false,
                    shiftLock: null,
                    arrowLock: null,
                  }
                }

                const startResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
                  if (event.button !== 0) return
                  event.stopPropagation()
                  stageRef.current?.setPointerCapture(event.pointerId)
                  setSelectedIds([el.id])
                  setDraggingKind("resize")
                  setDraggingIds(new Set([el.id]))
                  seedAcquiredRefs([el.id])
                  dragRef.current = {
                    kind: "resize",
                    id: el.id,
                    chrome: el.chrome,
                    viewType: el.view?.type,
                    startX: event.clientX,
                    startY: event.clientY,
                    lastX: event.clientX,
                    lastY: event.clientY,
                    x: el.x,
                    y: el.y,
                    originW: el.w,
                    originH: el.h,
                  }
                }

                const surfaceClass = isFrame
                  ? "studio-frame rounded-[4px]"
                  : isBare
                    ? "bg-transparent"
                    : isNote
                      ? "studio-note rounded-[2px]"
                      : isTopic
                        ? "studio-topic rounded-[4px]"
                        : isPill
                          ? "studio-pill rounded-full"
                          : "studio-sheet rounded-[4px]"

                const widgetResizeRadius = isPill
                  ? resizeGrip
                  : Math.round((isNote ? 2 : 4) * resizeScale)

                const salienceClass =
                  el.salience === "background" ? "studio-bg" : el.salience === "foreground" && !isFrame ? "studio-fg" : undefined

                const treeHost = {
                  widgetId: el.id,
                  chrome: el.chrome,
                  focused: isFocused,
                  dragging: draggingKind !== null,
                  openLink: onOpenLink,
                  mode,
                  scale,
                  reduced,
                  theme,
                  numbers,
                }

                return (
                  <WidgetStateProvider key={el.id} initialState={el.state}>
                    <article
                      data-element-id={el.id}
                      onPointerDownCapture={(event) => {
                        if (event.button !== 0 || event.shiftKey) return
                        if (tool === "select" && !isSelected) setSelectedIds([el.id])
                      }}
                      onDoubleClick={(event) => {
                        if (tool === "pan" && !isSelected) {
                          event.stopPropagation()
                          setSelectedIds([el.id])

                          return
                        }
                        if (isNote) {
                          event.stopPropagation()
                          setSelectedIds([el.id])
                          setEditingNote({ id: el.id, body: extractNoteMarkdown(el.view) })
                        }
                      }}
                      onPointerDown={startMove}
                      style={{
                        left: el.x,
                        top: el.y,
                        width: el.w,
                        height: el.h,
                        zIndex: el.z,
                      }}
                      className={cn(
                        "group pointer-events-auto absolute flex flex-col",
                        surfaceClass,
                        salienceClass,
                        isDimmed && "studio-dimmed",
                        isSelected && !isFrame && "ring-1 ring-foreground/30",
                        isReferenced && "outline-1 outline-dashed outline-offset-2 outline-foreground/35",
                        hasOverlap && "ring-1 ring-warning",
                        isDragging && "studio-lifted",
                        "cursor-inherit",
                      )}
                    >
                      {isFrame ? (
                        <div className="flex h-full min-h-0 flex-col">
                          <div className="flex shrink-0 items-baseline justify-between gap-2 px-3 py-2">
                            <span className="text-meta font-medium text-muted-foreground">{el.title || el.id}</span>
                            <div className="flex items-center gap-2">
                              {el.tag && <span className="text-badge text-muted-foreground/70">{el.tag}</span>}
                              {el.link && linkedTarget && (
                                <button
                                  type="button"
                                  title={`Open ${linkedTarget.label}`}
                                  onPointerDown={(e) => {
                                    if (e.button === 0) e.stopPropagation()
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    openLinked()
                                  }}
                                  className="inline-flex items-center gap-0.5 rounded-xs px-1 text-badge text-muted-foreground transition-colors
                                    hover:bg-foreground/[0.06] hover:text-foreground"
                                >
                                  <span className="max-w-32 truncate">{linkedTarget.label}</span>
                                  <ArrowUpRightIcon aria-hidden className="size-2.5 shrink-0" />
                                </button>
                              )}
                            </div>
                          </div>
                          {el.view && (
                            <WidgetErrorBoundary widgetId={el.id} resetKey={JSON.stringify(el.view)}>
                              <ViewTree node={el.view} host={treeHost} />
                            </WidgetErrorBoundary>
                          )}
                        </div>
                      ) : isNote && editingNote?.id === el.id ? (
                        <div
                          onPointerDown={(e) => {
                            if (e.button === 0) e.stopPropagation()
                          }}
                          onWheel={(e) => e.stopPropagation()}
                          onBlur={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commitEditingNote()
                          }}
                          className="flex h-full min-h-0 flex-col p-3.5 select-text"
                        >
                          <textarea
                            autoFocus
                            wrap="soft"
                            value={editingNote.body}
                            onChange={(e) => setEditingNote((cur) => (cur ? { ...cur, body: e.target.value } : cur))}
                            onKeyDown={(e) => {
                              if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) {
                                e.stopPropagation()
                                commitEditingNote()
                              }
                            }}
                            placeholder="Write a note (Markdown supported)…"
                            className="min-h-0 w-full flex-1 resize-none overflow-x-hidden overflow-y-auto bg-transparent text-meta leading-relaxed
                              whitespace-pre-wrap break-words text-foreground/85 outline-none placeholder:text-muted-foreground/50"
                          />
                        </div>
                      ) : (
                        <div className="relative flex h-full min-h-0 flex-1 flex-col rounded-[inherit]">
                          {el.view ? (
                            <WidgetErrorBoundary widgetId={el.id} resetKey={`${JSON.stringify(el.view)}:${JSON.stringify(viewVersions)}`}>
                              <WidgetScrollSurface
                                focused={isFocused}
                                zoom={camera.zoom}
                                fadeBg={isNote ? "var(--paper-note-bg)" : isBare ? "var(--wall-bg)" : "var(--paper-bg)"}
                                fillHeight={el.view.type === "Html" || el.view.type === "Image"}
                                innerClassName={
                                  isNote || (el.chrome === "sheet" && (el.view.type === "Markdown" || el.view.type === "Text"))
                                    ? cn("px-3.5 pt-3", el.link ? "pb-2" : "pb-3.5")
                                    : undefined
                                }
                              >
                                <ViewTree node={el.view} host={treeHost} />
                              </WidgetScrollSurface>
                            </WidgetErrorBoundary>
                          ) : null}

                          {el.link && !isPill && (
                            <button
                              type="button"
                              disabled={!linkedTarget}
                              onPointerDown={(e) => {
                                if (e.button === 0) e.stopPropagation()
                              }}
                              onClick={(e) => {
                                e.stopPropagation()
                                openLinked()
                              }}
                              className={cn(
                                "mt-auto flex shrink-0 items-center justify-between gap-2 border-t border-border/45 px-3.5 py-1.5 text-meta transition-colors",
                                linkedTarget
                                  ? "text-muted-foreground hover:bg-foreground/[0.03] hover:text-foreground"
                                  : "cursor-not-allowed text-muted-foreground/45 line-through",
                              )}
                            >
                              <span className="min-w-0 truncate font-medium">{linkedTarget?.label ?? el.link}</span>
                              <ArrowUpRightIcon aria-hidden className="size-3 shrink-0 opacity-75" />
                            </button>
                          )}
                        </div>
                      )}

                      {/* Live coordinate & drafting-inference whisper while dragging/resizing */}
                      {isDragging && el.id === (dragRef.current?.kind === "move" ? dragRef.current.items[0]?.id : el.id) && (
                        <div
                          className="pointer-events-none absolute -bottom-5 left-0 flex items-center gap-1.5 font-mono text-badge whitespace-nowrap
                            text-muted-foreground tabular-nums"
                        >
                          <span>
                            {el.x}, {el.y} · {el.w}×{el.h}
                          </span>
                          {inferenceLabel && <span className="font-sans font-medium text-foreground/80">· {inferenceLabel}</span>}
                        </div>
                      )}

                      {/* Quiet overlap indicator */}
                      {hasOverlap && (
                        <div
                          className="pointer-events-none absolute right-2 -bottom-2.5 inline-flex items-center gap-1 rounded-full bg-warning/90 px-1.5 py-0.5
                            font-mono text-badge font-medium text-background"
                        >
                          <AlertTriangleIcon aria-hidden className="size-2.5" />
                          <span>{overlaps.join(", ")}</span>
                        </div>
                      )}

                      {/* Subtle remove action only when single-selected */}
                      {isFocused && (
                        <button
                          type="button"
                          aria-label={`Remove ${el.id}`}
                          onPointerDown={(e) => {
                            if (e.button === 0) e.stopPropagation()
                          }}
                          onClick={(e) => {
                            e.stopPropagation()
                            runRemoveMany([el.id])
                          }}
                          className="absolute -top-2.5 -right-2.5 z-10 inline-flex size-5 items-center justify-center rounded-full border bg-popover
                            text-muted-foreground shadow-xs hover:text-destructive"
                        >
                          <Trash2Icon aria-hidden className="size-2.5" />
                        </button>
                      )}

                      {/* Corner resize indicator drawn outside the widget card — stays >= 24×24 screen px on zoom out */}
                      {canMoveThis && selectedIds.length <= 1 && (
                        <button
                          type="button"
                          aria-label={`Resize ${el.id}`}
                          onPointerDown={startResize}
                          style={{
                            right: -resizeOutset,
                            bottom: -resizeOutset,
                            width: resizeHit,
                            height: resizeHit,
                          }}
                          className={cn(
                            "absolute z-10 cursor-nwse-resize transition-opacity",
                            isFocused ? "opacity-85 hover:opacity-100" : "opacity-0 group-hover:opacity-100",
                          )}
                        >
                          <span
                            aria-hidden
                            style={{
                              right: resizeBracketOffset,
                              bottom: resizeBracketOffset,
                              width: resizeGrip,
                              height: resizeGrip,
                              borderRightWidth: resizeStroke,
                              borderBottomWidth: resizeStroke,
                              borderBottomRightRadius: widgetResizeRadius,
                            }}
                            className="pointer-events-none absolute block border-muted-foreground/65"
                          />
                        </button>
                      )}
                    </article>
                  </WidgetStateProvider>
                )
              })}

              {/* Marquee rubber-band selection box */}
              {marquee && (
                <div
                  aria-hidden
                  style={{
                    left: marquee.x,
                    top: marquee.y,
                    width: marquee.w,
                    height: marquee.h,
                    zIndex: 9998,
                  }}
                  className="pointer-events-none absolute rounded-xs border border-foreground/45 bg-foreground/[0.06]"
                />
              )}

              {/* SketchUp-inspired live drafting inference guidelines */}
              {activeGuides.length > 0 && (
                <svg
                  aria-hidden
                  className="pointer-events-none absolute top-0 left-0 overflow-visible"
                  style={{ zIndex: 9999 }}
                  width={1}
                  height={1}
                >
                  {activeGuides.map((g, idx) => {
                    const inv = 1 / Math.max(0.5, camera.zoom)

                    if (g.kind === "gap") {
                      const color = "var(--guide-equal)"
                      const mid = (g.start + g.end) / 2
                      const labelText = `${Math.round(g.size)}`

                      return g.orientation === "h" ? (
                        <g key={idx}>
                          <line x1={g.start} y1={g.cross} x2={g.end} y2={g.cross} stroke={color} strokeWidth={1.25 * inv} />
                          <line x1={g.start} y1={g.cross - 4 * inv} x2={g.start} y2={g.cross + 4 * inv} stroke={color} strokeWidth={1.25 * inv} />
                          <line x1={g.end} y1={g.cross - 4 * inv} x2={g.end} y2={g.cross + 4 * inv} stroke={color} strokeWidth={1.25 * inv} />
                          <rect
                            x={mid - 14 * inv}
                            y={g.cross - 8 * inv}
                            width={28 * inv}
                            height={16 * inv}
                            rx={3 * inv}
                            fill="var(--wall-bg)"
                            stroke={color}
                            strokeWidth={0.75 * inv}
                          />
                          <text
                            x={mid}
                            y={g.cross}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill={color}
                            style={{ fontSize: `${9.5 * inv}px`, fontFamily: "ui-monospace, monospace", fontWeight: 600 }}
                          >
                            {labelText}
                          </text>
                        </g>
                      ) : (
                        <g key={idx}>
                          <line x1={g.cross} y1={g.start} x2={g.cross} y2={g.end} stroke={color} strokeWidth={1.25 * inv} />
                          <line x1={g.cross - 4 * inv} y1={g.start} x2={g.cross + 4 * inv} y2={g.start} stroke={color} strokeWidth={1.25 * inv} />
                          <line x1={g.cross - 4 * inv} y1={g.end} x2={g.cross + 4 * inv} y2={g.end} stroke={color} strokeWidth={1.25 * inv} />
                          <rect
                            x={g.cross - 14 * inv}
                            y={mid - 8 * inv}
                            width={28 * inv}
                            height={16 * inv}
                            rx={3 * inv}
                            fill="var(--wall-bg)"
                            stroke={color}
                            strokeWidth={0.75 * inv}
                          />
                          <text
                            x={g.cross}
                            y={mid}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill={color}
                            style={{ fontSize: `${9.5 * inv}px`, fontFamily: "ui-monospace, monospace", fontWeight: 600 }}
                          >
                            {labelText}
                          </text>
                        </g>
                      )
                    }

                    if (g.kind === "size") {
                      const color = "var(--guide-equal)"
                      const r = g.refRect
                      const labelText = `=${g.value}`

                      return g.dimension === "w" ? (
                        <g key={idx}>
                          <line
                            x1={r.x}
                            y1={r.y - 8 * inv}
                            x2={r.x + r.w}
                            y2={r.y - 8 * inv}
                            stroke={color}
                            strokeWidth={1.25 * inv}
                            strokeDasharray={`${3 * inv} ${2 * inv}`}
                          />
                          <line x1={r.x} y1={r.y - 12 * inv} x2={r.x} y2={r.y - 4 * inv} stroke={color} strokeWidth={1.25 * inv} />
                          <line x1={r.x + r.w} y1={r.y - 12 * inv} x2={r.x + r.w} y2={r.y - 4 * inv} stroke={color} strokeWidth={1.25 * inv} />
                          <text
                            x={r.x + r.w / 2}
                            y={r.y - 15 * inv}
                            textAnchor="middle"
                            fill={color}
                            style={{ fontSize: `${9.5 * inv}px`, fontFamily: "ui-monospace, monospace", fontWeight: 600 }}
                          >
                            {labelText}
                          </text>
                        </g>
                      ) : (
                        <g key={idx}>
                          <line
                            x1={r.x - 8 * inv}
                            y1={r.y}
                            x2={r.x - 8 * inv}
                            y2={r.y + r.h}
                            stroke={color}
                            strokeWidth={1.25 * inv}
                            strokeDasharray={`${3 * inv} ${2 * inv}`}
                          />
                          <line x1={r.x - 12 * inv} y1={r.y} x2={r.x - 4 * inv} y2={r.y} stroke={color} strokeWidth={1.25 * inv} />
                          <line x1={r.x - 12 * inv} y1={r.y + r.h} x2={r.x - 4 * inv} y2={r.y + r.h} stroke={color} strokeWidth={1.25 * inv} />
                          <text
                            x={r.x - 14 * inv}
                            y={r.y + r.h / 2}
                            textAnchor="end"
                            dominantBaseline="central"
                            fill={color}
                            style={{ fontSize: `${9.5 * inv}px`, fontFamily: "ui-monospace, monospace", fontWeight: 600 }}
                          >
                            {labelText}
                          </text>
                        </g>
                      )
                    }

                    const color =
                      g.kind === "center"
                        ? "var(--guide-center)"
                        : g.orientation === "h"
                          ? "var(--guide-x)"
                          : "var(--guide-y)"
                    const strokeWidth = g.locked ? 1.65 * inv : 1.05 * inv
                    const dash = g.kind === "center" ? `${4 * inv} ${3 * inv}` : g.kind === "origin" && !g.locked ? `${2 * inv} ${3 * inv}` : undefined
                    const tick = 3 * inv
                    const pad = g.locked ? 0 : 12 * inv

                    return g.orientation === "v" ? (
                      <g key={idx}>
                        <line
                          x1={g.pos}
                          y1={g.from - pad}
                          x2={g.pos}
                          y2={g.to + pad}
                          stroke={color}
                          strokeWidth={strokeWidth}
                          strokeDasharray={dash}
                          opacity={g.locked ? 0.92 : 0.8}
                        />
                        {g.kind === "center" ? (
                          <>
                            <polygon
                              points={[
                                `${g.pos},${g.from - 3.5 * inv}`,
                                `${g.pos + 3.5 * inv},${g.from}`,
                                `${g.pos},${g.from + 3.5 * inv}`,
                                `${g.pos - 3.5 * inv},${g.from}`,
                              ].join(" ")}
                              fill={color}
                            />
                            <polygon
                              points={`${g.pos},${g.to - 3.5 * inv} ${g.pos + 3.5 * inv},${g.to} ${g.pos},${g.to + 3.5 * inv} ${g.pos - 3.5 * inv},${g.to}`}
                              fill={color}
                            />
                          </>
                        ) : !g.locked ? (
                          <>
                            <line x1={g.pos - tick} y1={g.from} x2={g.pos + tick} y2={g.from} stroke={color} strokeWidth={1 * inv} />
                            <line x1={g.pos - tick} y1={g.to} x2={g.pos + tick} y2={g.to} stroke={color} strokeWidth={1 * inv} />
                          </>
                        ) : null}
                      </g>
                    ) : (
                      <g key={idx}>
                        <line
                          x1={g.from - pad}
                          y1={g.pos}
                          x2={g.to + pad}
                          y2={g.pos}
                          stroke={color}
                          strokeWidth={strokeWidth}
                          strokeDasharray={dash}
                          opacity={g.locked ? 0.92 : 0.8}
                        />
                        {g.kind === "center" ? (
                          <>
                            <polygon
                              points={[
                                `${g.from},${g.pos - 3.5 * inv}`,
                                `${g.from + 3.5 * inv},${g.pos}`,
                                `${g.from},${g.pos + 3.5 * inv}`,
                                `${g.from - 3.5 * inv},${g.pos}`,
                              ].join(" ")}
                              fill={color}
                            />
                            <polygon
                              points={`${g.to},${g.pos - 3.5 * inv} ${g.to + 3.5 * inv},${g.pos} ${g.to},${g.pos + 3.5 * inv} ${g.to - 3.5 * inv},${g.pos}`}
                              fill={color}
                            />
                          </>
                        ) : !g.locked ? (
                          <>
                            <line x1={g.from} y1={g.pos - tick} x2={g.from} y2={g.pos + tick} stroke={color} strokeWidth={1 * inv} />
                            <line x1={g.to} y1={g.pos - tick} x2={g.to} y2={g.pos + tick} stroke={color} strokeWidth={1 * inv} />
                          </>
                        ) : null}
                      </g>
                    )
                  })}
                </svg>
              )}
            </div>
            )}

            {/* Loupe inspection modal — renders the live ViewTree at full scale inside the same BoardStateProvider */}
            {(() => {
              const inspected = inspectId ? byId.get(inspectId) : undefined

              if (!inspected?.view) return null
              const inspectedLink = inspected.link ? linkTargets.get(inspected.link) : undefined

              return (
                <div
                  role="dialog"
                  aria-label={inspected.title || inspected.id}
                  onWheel={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    if (e.target === e.currentTarget) setInspectId(null)
                  }}
                  className="studio-loupe-backdrop absolute inset-0 z-40 flex items-center justify-center p-6 sm:p-10"
                >
                  <div className="studio-loupe-sheet relative flex h-[min(84%,42rem)] w-[min(94%,54rem)] flex-col overflow-hidden rounded-lg">
                    <header className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <h3 className="truncate text-body font-semibold text-foreground">{inspected.title || inspected.id}</h3>
                        {inspected.tag && <span className="font-mono text-badge text-muted-foreground">{inspected.tag}</span>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-meta text-muted-foreground">
                        {inspected.link && inspectedLink && (
                          <button
                            type="button"
                            onClick={() => {
                              const target = inspected.link!

                              setInspectId(null)
                              onOpenLink(target)
                            }}
                            className="inline-flex items-center gap-1 rounded-xs px-2 py-0.5 text-foreground/85
                              hover:bg-foreground/[0.06] hover:text-foreground"
                          >
                            <span>{inspectedLink.label}</span>
                            <ArrowUpRightIcon aria-hidden className="size-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Close inspection"
                          onClick={() => setInspectId(null)}
                          className="inline-flex size-6 items-center justify-center rounded-sm hover:bg-foreground/[0.06] hover:text-foreground"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                    </header>
                    <div className="relative flex min-h-0 flex-1 flex-col">
                      <WidgetStateProvider initialState={inspected.state}>
                        <WidgetErrorBoundary widgetId={inspected.id} resetKey={JSON.stringify(inspected.view)}>
                          <WidgetScrollSurface
                            focused
                            zoom={1}
                            edge="inset"
                            fadeBg="var(--paper-bg)"
                            fillHeight={inspected.view.type === "Html" || inspected.view.type === "Image"}
                          >
                            <ViewTree
                              node={inspected.view}
                              host={{
                                widgetId: inspected.id,
                                chrome: inspected.chrome,
                                focused: true,
                                dragging: false,
                                openLink: (target) => {
                                  setInspectId(null)
                                  onOpenLink(target)
                                },
                                mode,
                                scale,
                                reduced,
                                theme,
                                numbers,
                              }}
                            />
                          </WidgetScrollSurface>
                        </WidgetErrorBoundary>
                      </WidgetStateProvider>
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* Empty board whisper (only shown once loaded) */}
            {view && liveWidgets.length === 0 && (
              <div
                className={cn(
                  "pointer-events-none absolute inset-0 grid place-items-center p-6 text-center text-muted-foreground",
                  !reduced && "transition-opacity duration-200 ease-out",
                  revealed ? "opacity-100" : "opacity-0",
                )}
              >
                <div className="max-w-72">
                  <p className="text-body font-medium text-foreground">{view.title}</p>
                  <p className="mt-1 text-meta">Empty board. Right-click anywhere to add a sticky note, or ask the agent to compose widgets.</p>
                </div>
              </div>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent
          className="w-52"
          onCloseAutoFocus={(e) => {
            if (editingNote) e.preventDefault()
          }}
        >
          {ctxEl && (
            <>
              <ContextMenuLabel className="truncate">{ctxEl.title || ctxEl.id}</ContextMenuLabel>
              {ctxEl.link && ctxLink && (
                <ContextMenuItem onSelect={() => onOpenLink(ctxEl.link!)}>
                  <ArrowUpRightIcon />
                  <span className="truncate">Open {ctxLink.label}</span>
                </ContextMenuItem>
              )}
              {ctxEl.chrome === "note" && (
                <ContextMenuItem
                  onSelect={() => {
                    setSelectedIds([ctxEl.id])
                    setEditingNote({ id: ctxEl.id, body: extractNoteMarkdown(ctxEl.view) })
                  }}
                >
                  <PencilIcon />
                  <span>Edit sticky note</span>
                </ContextMenuItem>
              )}
              {canInspectView(ctxEl.view, ctxEl.chrome) && (
                <ContextMenuItem onSelect={() => setInspectId(ctxEl.id)}>
                  <Maximize2Icon />
                  <span>Inspect up close</span>
                </ContextMenuItem>
              )}
              <ContextMenuItem
                variant="destructive"
                onSelect={() => runRemoveMany(selectedSet.has(ctxEl.id) && selectedIds.length > 1 ? selectedIds : [ctxEl.id])}
              >
                <Trash2Icon />
                <span>{selectedSet.has(ctxEl.id) && selectedIds.length > 1 ? `Remove ${selectedIds.length} selected` : "Remove"}</span>
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuItem onSelect={() => addStickyNote({ x: contextTarget.worldX, y: contextTarget.worldY })}>
            <StickyNoteIcon />
            <span>Add sticky note here</span>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuCheckboxItem checked={tool === "select"} onCheckedChange={() => onToolChange("select")}>
            <MousePointer2Icon className="mr-1.5 size-3.5" />
            <span>Move tool</span>
          </ContextMenuCheckboxItem>
          <ContextMenuCheckboxItem checked={tool === "pan"} onCheckedChange={() => onToolChange("pan")}>
            <HandIcon className="mr-1.5 size-3.5" />
            <span>Pan tool</span>
          </ContextMenuCheckboxItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={fit}>
            <Maximize2Icon />
            <span>Fit wall to screen</span>
          </ContextMenuItem>
          <ContextMenuItem onSelect={resetZoom}>
            <RotateCcwIcon />
            <span>Reset zoom (100%)</span>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuCheckboxItem checked={snap} onCheckedChange={onToggleSnap}>
            <span>Magnet alignment</span>
          </ContextMenuCheckboxItem>
          <ContextMenuCheckboxItem checked={showGrid} onCheckedChange={onToggleGrid}>
            <span>Show grid</span>
          </ContextMenuCheckboxItem>
          {liveReport && liveReport.overlapCount > 0 && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={runResolve}>
                <SparklesIcon className="text-warning" />
                <span>Resolve {liveReport.overlapCount} overlap{liveReport.overlapCount === 1 ? "" : "s"}</span>
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
    </BoardStateProvider>
  )
}
