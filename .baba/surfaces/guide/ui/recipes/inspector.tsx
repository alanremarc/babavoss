// Mock inspector panel demonstrating modern property-inspector UX patterns (Figma, Linear, tldraw, Apple HIG):
// 3-state contextual adaptation (canvas / single / multi-select with Mixed states), scrubbable numeric inputs
// (drag label with Shift 10x / arrow keys), 3-tier progressive disclosure (+ add optional attributes), inline
// popovers over heavy selects, hover-revealed reset/remove actions, and multi-select alignment tools.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import {
  AlignCenterHorizontalIcon,
  AlignHorizontalSpaceAroundIcon,
  AlignStartHorizontalIcon,
  AlignStartVerticalIcon,
  ArrowRightIcon,
  ChevronRightIcon,
  PlusIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react"
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "babavoss/kit/index.ts"

export type NodeKind = "http" | "token" | "actor" | "disk"
export type NodeStatus = "live" | "degraded" | "idle"
export type OptionalKey = "rateLimit" | "cacheTtl" | "note"

export type GraphNode = {
  id: string
  group: "edge" | "core"
  title: string
  kind: NodeKind
  status: NodeStatus
  x: number
  y: number
  w: number
  // Type-specific primary controls: edge nodes use timeoutMs + retries; core nodes use concurrency + batchMs.
  timeoutMs: number
  retries: number
  concurrency: number
  batchMs: number
  // Level-2 optional attributes (hidden until explicitly added via `+`).
  optional: Partial<Record<OptionalKey, string>>
}

export type GraphEdge = { from: string; to: string }

export type CanvasPrefs = {
  grid: boolean
  snap: boolean
  gridSize: number
}

const KINDS: readonly { value: NodeKind; label: string; group: "edge" | "core" }[] = [
  { value: "http", label: "HTTP", group: "edge" },
  { value: "token", label: "Auth", group: "edge" },
  { value: "actor", label: "Actor", group: "core" },
  { value: "disk", label: "Store", group: "core" },
]

const STATUSES: readonly { value: NodeStatus; label: string; dot: string }[] = [
  { value: "live", label: "Live", dot: "bg-success" },
  { value: "degraded", label: "Degraded", dot: "bg-warning" },
  { value: "idle", label: "Idle", dot: "bg-muted-foreground/40" },
]

const OPTIONAL_META: Record<OptionalKey, { label: string; unit?: string; defaultValue: string; numeric?: boolean }> = {
  rateLimit: { label: "Rate limit", unit: "req/s", defaultValue: "120", numeric: true },
  cacheTtl: { label: "Cache TTL", unit: "s", defaultValue: "60", numeric: true },
  note: { label: "Note", defaultValue: "" },
}

export const STATUS_DOT: Record<NodeStatus, string> = {
  live: "bg-success",
  degraded: "bg-warning",
  idle: "bg-muted-foreground/40",
}

/** Flat hairline collapsible section (Level 1 progressive disclosure) with optional trailing action (`+`). */
function InspectorSection({
  title,
  defaultOpen = true,
  action,
  children,
}: {
  title: string
  defaultOpen?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <section className="border-t border-border/70">
      <div className="flex h-7 items-center justify-between gap-1 px-2.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1 text-start text-meta font-medium text-muted-foreground hover:text-foreground"
        >
          <ChevronRightIcon aria-hidden className={cn("size-3 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
          <span className="truncate">{title}</span>
        </button>
        {action}
      </div>
      {open && <div className="flex flex-col gap-2 px-2.5 pt-0.5 pb-2.5">{children}</div>}
    </section>
  )
}

/**
 * Scrubbable compact numeric field (Figma / Blender / Xcode pattern):
 * - Drag horizontally on the prefix label (`cursor-ew-resize`) to scrub live; hold Shift for 10x step.
 * - Click input to type directly (`Enter` commits, `Escape` reverts, ArrowUp/ArrowDown steps by 1 or 10 with Shift).
 * - Displays `—` placeholder when `mixed` is true; committing overwrites all selected items.
 * - Hover reveals a quiet Reset button when `modified` is true.
 */
function ScrubField({
  label,
  tip,
  value,
  mixed,
  unit,
  min = -9999,
  max = 9999,
  step = 1,
  modified,
  onReset,
  onChange,
}: {
  label: string
  tip: string
  value: number
  mixed?: boolean
  unit?: string
  min?: number
  max?: number
  step?: number
  modified?: boolean
  onReset?: () => void
  onChange: (next: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const drag = useRef<{ startX: number; origin: number } | null>(null)
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)))

  useEffect(() => {
    if (!editing) setDraft(mixed ? "" : String(value))
  }, [value, mixed, editing])

  const startScrub = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startX: event.clientX, origin: mixed ? 0 : value }
  }

  const moveScrub = (event: PointerEvent<HTMLSpanElement>) => {
    if (!drag.current) return

    const dx = event.clientX - drag.current.startX
    const mult = event.shiftKey ? step * 10 : event.altKey ? Math.max(1, step * 0.5) : step

    onChange(clamp(drag.current.origin + Math.round(dx / 3) * mult))
  }

  const endScrub = () => {
    drag.current = null
  }

  const commit = () => {
    setEditing(false)
    const parsed = Number(draft.trim())

    if (draft.trim() !== "" && Number.isFinite(parsed)) onChange(clamp(parsed))
    else setDraft(mixed ? "" : String(value))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.currentTarget.blur()
      return
    }
    if (event.key === "Escape") {
      setDraft(mixed ? "" : String(value))
      setEditing(false)
      event.currentTarget.blur()
      return
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault()

      const delta = (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? step * 10 : step)

      onChange(clamp((mixed ? 0 : value) + delta))
    }
  }

  return (
    <div className="group relative flex h-6 min-w-0 items-center gap-1 rounded-md bg-foreground/[0.04] px-1.5 ring-ring/40 transition-colors focus-within:bg-background focus-within:ring-1 hover:bg-foreground/[0.06]">
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            onPointerDown={startScrub}
            onPointerMove={moveScrub}
            onPointerUp={endScrub}
            className="shrink-0 cursor-ew-resize text-meta font-medium text-muted-foreground select-none hover:text-foreground"
          >
            {label}
          </span>
        </TooltipTrigger>
        <TooltipContent>{tip} — drag to scrub (Shift = 10×)</TooltipContent>
      </Tooltip>
      <input
        type="text"
        inputMode="numeric"
        aria-label={tip}
        value={editing ? draft : mixed ? "" : String(value)}
        placeholder={mixed ? "Mixed" : undefined}
        onFocus={(e) => {
          setEditing(true)
          setDraft(mixed ? "" : String(value))
          e.currentTarget.select()
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className="w-full min-w-0 bg-transparent font-mono text-meta text-foreground tabular-nums outline-none placeholder:text-muted-foreground/70"
      />
      {unit && !modified && <span className="shrink-0 font-mono text-badge text-muted-foreground/70 select-none">{unit}</span>}
      {modified && onReset && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`Reset ${tip}`}
              onClick={onReset}
              className="shrink-0 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground"
            >
              <RotateCcwIcon aria-hidden className="size-2.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Reset {tip}</TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

/** Inline Linear-style metadata picker over DropdownMenu. */
function InlineChoice<T extends string>({
  label,
  value,
  mixed,
  options,
  onSelect,
}: {
  label: string
  value?: T
  mixed?: boolean
  options: readonly { value: T; label: string; dot?: string }[]
  onSelect: (value: T) => void
}) {
  const current = options.find((o) => o.value === value)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="inline-flex h-6 min-w-0 items-center gap-1.5 rounded-md bg-foreground/[0.04] px-2 text-meta text-foreground transition-colors outline-none hover:bg-foreground/[0.08] focus-visible:ring-1 focus-visible:ring-ring"
        >
          {!mixed && current?.dot && <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", current.dot)} />}
          <span className={cn("truncate", mixed && "text-muted-foreground")}>{mixed ? "Mixed" : (current?.label ?? value)}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-32">
        {options.map((opt) => (
          <DropdownMenuItem key={opt.value} onClick={() => onSelect(opt.value)} className="gap-2 text-meta">
            {opt.dot && <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", opt.dot)} />}
            <span>{opt.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function GraphInspector({
  nodes,
  defaults,
  edges,
  selectedIds,
  canvasPrefs,
  onUpdateCanvas,
  onResetLayout,
  onUpdateNodes,
  onAlign,
  onFocusNode,
}: {
  nodes: readonly GraphNode[]
  defaults: readonly GraphNode[]
  edges: readonly GraphEdge[]
  selectedIds: readonly string[]
  canvasPrefs: CanvasPrefs
  onUpdateCanvas: (patch: Partial<CanvasPrefs>) => void
  onResetLayout: () => void
  onUpdateNodes: (ids: readonly string[], updater: (node: GraphNode) => GraphNode) => void
  onAlign: (mode: "left" | "centerX" | "top" | "distributeX") => void
  onFocusNode: (id: string) => void
}) {
  const selected = nodes.filter((n) => selectedIds.includes(n.id))

  // State 0: Nothing selected → show Canvas / Document properties (never a dead empty box).
  if (selected.length === 0) {
    return (
      <div className="flex flex-col">
        <div className="flex items-center justify-between gap-2 px-2.5 py-2">
          <span className="text-body font-medium text-foreground">Canvas</span>
          <span className="font-mono text-meta text-muted-foreground tabular-nums">
            {nodes.length} nodes · {edges.length} links
          </span>
        </div>
        <InspectorSection title="Grid & Snapping">
          <div className="flex items-center justify-between gap-2 text-meta">
            <span className="text-muted-foreground">Dot grid</span>
            <Button
              variant={canvasPrefs.grid ? "secondary" : "ghost"}
              size="xs"
              onClick={() => onUpdateCanvas({ grid: !canvasPrefs.grid })}
            >
              {canvasPrefs.grid ? "On" : "Off"}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2 text-meta">
            <span className="text-muted-foreground">Snap to grid</span>
            <Button
              variant={canvasPrefs.snap ? "secondary" : "ghost"}
              size="xs"
              onClick={() => onUpdateCanvas({ snap: !canvasPrefs.snap })}
            >
              {canvasPrefs.snap ? "On" : "Off"}
            </Button>
          </div>
          <ScrubField
            label="Step"
            tip="Grid step"
            value={canvasPrefs.gridSize}
            unit="px"
            min={8}
            max={48}
            step={2}
            modified={canvasPrefs.gridSize !== 20}
            onReset={() => onUpdateCanvas({ gridSize: 20 })}
            onChange={(gridSize) => onUpdateCanvas({ gridSize })}
          />
        </InspectorSection>
        <InspectorSection title="Layout">
          <div className="flex items-center justify-between gap-2 text-meta">
            <span className="text-muted-foreground">Positions</span>
            <Button variant="outline" size="xs" onClick={onResetLayout}>
              Reset graph
            </Button>
          </div>
          <p className="text-meta text-muted-foreground/80">Click a node to inspect it, or Shift+Click multiple nodes to test Mixed states & alignment.</p>
        </InspectorSection>
      </div>
    )
  }

  // State 2: Multi-selection (2+ nodes) → Alignment bar + shared properties with honest Mixed (`—`) values.
  if (selected.length > 1) {
    const ids = selected.map((n) => n.id)
    const sameX = selected.every((n) => n.x === selected[0]!.x)
    const sameY = selected.every((n) => n.y === selected[0]!.y)
    const sameW = selected.every((n) => n.w === selected[0]!.w)
    const sameStatus = selected.every((n) => n.status === selected[0]!.status)
    const allEdge = selected.every((n) => n.group === "edge")
    const allCore = selected.every((n) => n.group === "core")

    return (
      <div className="flex flex-col">
        <div className="flex items-center justify-between gap-2 px-2.5 py-2">
          <span className="text-body font-semibold text-foreground tabular-nums">{selected.length} nodes selected</span>
          <span className="text-meta text-muted-foreground">Multi</span>
        </div>

        <InspectorSection title="Align & Distribute">
          <div className="flex items-center gap-1">
            {[
              { id: "left" as const, label: "Align left edges", icon: <AlignStartVerticalIcon /> },
              { id: "centerX" as const, label: "Align horizontal centers", icon: <AlignCenterHorizontalIcon /> },
              { id: "top" as const, label: "Align top edges", icon: <AlignStartHorizontalIcon /> },
              { id: "distributeX" as const, label: "Distribute horizontally", icon: <AlignHorizontalSpaceAroundIcon /> },
            ].map((tool) => (
              <Tooltip key={tool.id}>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={tool.label} onClick={() => onAlign(tool.id)}>
                    {tool.icon}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{tool.label}</TooltipContent>
              </Tooltip>
            ))}
          </div>
        </InspectorSection>

        <InspectorSection title="Shared Geometry">
          <div className="grid grid-cols-2 gap-1.5">
            <ScrubField
              label="X"
              tip="X position"
              value={selected[0]!.x}
              mixed={!sameX}
              step={4}
              onChange={(x) => onUpdateNodes(ids, (n) => ({ ...n, x }))}
            />
            <ScrubField
              label="Y"
              tip="Y position"
              value={selected[0]!.y}
              mixed={!sameY}
              step={4}
              onChange={(y) => onUpdateNodes(ids, (n) => ({ ...n, y }))}
            />
          </div>
          <ScrubField
            label="W"
            tip="Node width"
            value={selected[0]!.w}
            mixed={!sameW}
            unit="px"
            min={104}
            max={240}
            step={4}
            onChange={(w) => onUpdateNodes(ids, (n) => ({ ...n, w }))}
          />
        </InspectorSection>

        <InspectorSection title="Shared State">
          <div className="flex items-center justify-between gap-2 text-meta">
            <span className="text-muted-foreground">Status</span>
            <InlineChoice
              label="Shared status"
              value={sameStatus ? selected[0]!.status : undefined}
              mixed={!sameStatus}
              options={STATUSES}
              onSelect={(status) => onUpdateNodes(ids, (n) => ({ ...n, status }))}
            />
          </div>
          {allEdge && (
            <ScrubField
              label="Timeout"
              tip="Request timeout"
              value={selected[0]!.timeoutMs}
              mixed={!selected.every((n) => n.timeoutMs === selected[0]!.timeoutMs)}
              unit="ms"
              min={50}
              max={10000}
              step={50}
              onChange={(timeoutMs) => onUpdateNodes(ids, (n) => ({ ...n, timeoutMs }))}
            />
          )}
          {allCore && (
            <ScrubField
              label="Workers"
              tip="Concurrency"
              value={selected[0]!.concurrency}
              mixed={!selected.every((n) => n.concurrency === selected[0]!.concurrency)}
              min={1}
              max={64}
              step={1}
              onChange={(concurrency) => onUpdateNodes(ids, (n) => ({ ...n, concurrency }))}
            />
          )}
        </InspectorSection>
      </div>
    )
  }

  // State 1: Single selection → Type-specific controls + Level-2 `+` optional attributes + clickable connections.
  const node = selected[0]!
  const baseline = defaults.find((d) => d.id === node.id)
  const update = (patch: Partial<GraphNode>) => onUpdateNodes([node.id], (n) => ({ ...n, ...patch }))
  const presentOptional = Object.keys(node.optional) as OptionalKey[]
  const missingOptional = (Object.keys(OPTIONAL_META) as OptionalKey[]).filter((k) => !(k in node.optional))
  const linked = edges
    .filter((e) => e.from === node.id || e.to === node.id)
    .map((e) => {
      const otherId = e.from === node.id ? e.to : e.from
      const other = nodes.find((n) => n.id === otherId)

      return other ? { dir: e.from === node.id ? "out" : "in", node: other } : undefined
    })
    .filter((entry): entry is { dir: "in" | "out"; node: GraphNode } => entry !== undefined)

  return (
    <div className="flex flex-col">
      {/* Level 0: Always visible identity & status */}
      <div className="flex flex-col gap-2 px-2.5 py-2">
        <input
          type="text"
          aria-label="Node title"
          value={node.title}
          onChange={(e) => update({ title: e.target.value })}
          className="h-6 w-full rounded-md bg-transparent px-1 text-body font-semibold text-foreground outline-none hover:bg-foreground/[0.04] focus:bg-background focus:ring-1 focus:ring-ring"
        />
        <div className="flex items-center justify-between gap-2">
          <InlineChoice
            label="Node type"
            value={node.kind}
            options={KINDS}
            onSelect={(kind) => {
              const found = KINDS.find((k) => k.value === kind)!

              update({ kind, group: found.group })
            }}
          />
          <InlineChoice
            label="Node status"
            value={node.status}
            options={STATUSES}
            onSelect={(status) => update({ status })}
          />
        </div>
      </div>

      {/* Level 1: Compact 2-column scrubbable geometry */}
      <InspectorSection title="Geometry">
        <div className="grid grid-cols-2 gap-1.5">
          <ScrubField
            label="X"
            tip="X position"
            value={node.x}
            step={4}
            modified={baseline !== undefined && node.x !== baseline.x}
            onReset={baseline ? () => update({ x: baseline.x }) : undefined}
            onChange={(x) => update({ x })}
          />
          <ScrubField
            label="Y"
            tip="Y position"
            value={node.y}
            step={4}
            modified={baseline !== undefined && node.y !== baseline.y}
            onReset={baseline ? () => update({ y: baseline.y }) : undefined}
            onChange={(y) => update({ y })}
          />
        </div>
        <ScrubField
          label="W"
          tip="Node width"
          value={node.w}
          unit="px"
          min={104}
          max={240}
          step={4}
          modified={baseline !== undefined && node.w !== baseline.w}
          onReset={baseline ? () => update({ w: baseline.w }) : undefined}
          onChange={(w) => update({ w })}
        />
      </InspectorSection>

      {/* Level 1: State-driven visibility (only sections relevant to this node's group/type appear) */}
      {node.group === "edge" ? (
        <InspectorSection title="Routing">
          <div className="grid grid-cols-2 gap-1.5">
            <ScrubField
              label="Timeout"
              tip="Timeout"
              value={node.timeoutMs}
              unit="ms"
              min={50}
              max={10000}
              step={50}
              modified={baseline !== undefined && node.timeoutMs !== baseline.timeoutMs}
              onReset={baseline ? () => update({ timeoutMs: baseline.timeoutMs }) : undefined}
              onChange={(timeoutMs) => update({ timeoutMs })}
            />
            <ScrubField
              label="Retry"
              tip="Retries"
              value={node.retries}
              min={0}
              max={10}
              step={1}
              modified={baseline !== undefined && node.retries !== baseline.retries}
              onReset={baseline ? () => update({ retries: baseline.retries }) : undefined}
              onChange={(retries) => update({ retries })}
            />
          </div>
        </InspectorSection>
      ) : (
        <InspectorSection title="Execution">
          <div className="grid grid-cols-2 gap-1.5">
            <ScrubField
              label="Workers"
              tip="Concurrency"
              value={node.concurrency}
              min={1}
              max={64}
              step={1}
              modified={baseline !== undefined && node.concurrency !== baseline.concurrency}
              onReset={baseline ? () => update({ concurrency: baseline.concurrency }) : undefined}
              onChange={(concurrency) => update({ concurrency })}
            />
            <ScrubField
              label="Batch"
              tip="Batch window"
              value={node.batchMs}
              unit="ms"
              min={0}
              max={1000}
              step={5}
              modified={baseline !== undefined && node.batchMs !== baseline.batchMs}
              onReset={baseline ? () => update({ batchMs: baseline.batchMs }) : undefined}
              onChange={(batchMs) => update({ batchMs })}
            />
          </div>
        </InspectorSection>
      )}

      {/* Level 2: Optional attributes hidden until added via `+`, with hover-revealed remove */}
      <InspectorSection
        title="Properties"
        action={
          missingOptional.length > 0 ? (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-xs" aria-label="Add property">
                      <PlusIcon />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>Add optional property</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end" className="min-w-36">
                {missingOptional.map((key) => (
                  <DropdownMenuItem
                    key={key}
                    className="text-meta"
                    onClick={() => update({ optional: { ...node.optional, [key]: OPTIONAL_META[key].defaultValue } })}
                  >
                    {OPTIONAL_META[key].label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      >
        {presentOptional.length === 0 ? (
          <p className="text-meta text-muted-foreground/75">None — click + to attach rate limit, cache TTL, or note.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {presentOptional.map((key) => {
              const meta = OPTIONAL_META[key]
              const val = node.optional[key] ?? ""
              const remove = () => {
                const next = { ...node.optional }

                delete next[key]
                update({ optional: next })
              }

              return (
                <div key={key} className="group flex items-center gap-1.5">
                  <div className="min-w-0 flex-1">
                    {meta.numeric ? (
                      <ScrubField
                        label={meta.label}
                        tip={meta.label}
                        value={Number(val) || 0}
                        unit={meta.unit}
                        min={0}
                        max={10000}
                        step={5}
                        onChange={(n) => update({ optional: { ...node.optional, [key]: String(n) } })}
                      />
                    ) : (
                      <input
                        type="text"
                        aria-label={meta.label}
                        placeholder="Add note…"
                        value={val}
                        onChange={(e) => update({ optional: { ...node.optional, [key]: e.target.value } })}
                        className="h-6 w-full rounded-md bg-foreground/[0.04] px-2 text-meta text-foreground outline-none placeholder:text-muted-foreground/70 focus:bg-background focus:ring-1 focus:ring-ring"
                      />
                    )}
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Remove ${meta.label}`}
                        onClick={remove}
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-muted hover:text-foreground"
                      >
                        <XIcon aria-hidden className="size-3" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>Remove {meta.label}</TooltipContent>
                  </Tooltip>
                </div>
              )
            })}
          </div>
        )}
      </InspectorSection>

      {/* Level 1: Clickable relationship jump-links */}
      <InspectorSection title="Connections" defaultOpen={false}>
        {linked.length === 0 ? (
          <p className="text-meta text-muted-foreground/75">No connected nodes.</p>
        ) : (
          <div className="flex flex-col gap-0.5">
            {linked.map(({ dir, node: target }) => (
              <button
                key={`${dir}-${target.id}`}
                type="button"
                onClick={() => onFocusNode(target.id)}
                className="flex h-6 items-center justify-between gap-2 rounded-sm px-1.5 text-start text-meta text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <ArrowRightIcon aria-hidden className={cn("size-3 shrink-0 opacity-60", dir === "in" && "rotate-180")} />
                  <span className="truncate text-foreground">{target.title}</span>
                </span>
                <span className="font-mono text-badge text-muted-foreground">{target.kind}</span>
              </button>
            ))}
          </div>
        )}
      </InspectorSection>
    </div>
  )
}
