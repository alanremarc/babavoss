// Edit Mode's two inspector tabs. Overview is the baba, whatever route is shown: its Routes, the Handles it declares, its
// Checks (its health) and its Tests. Screen is what is open now: the layout X-Ray of the page with the tools that act on
// it (X-Ray outlines, the picker, refresh, reload), mounted useInspector() widgets, the handles offered here, Live Facts.
import { CrosshairIcon, RefreshCwIcon, RotateCcwIcon, RouteIcon, ScanIcon } from "lucide-react"
import type { DeclaredAction } from "../../../../core/baba/authoring.ts"
import type { Input } from "../../../../core/baba/view.ts"
import { cn } from "../../../../ui/kit/cn.ts"
import { Button } from "../../../../ui/kit/components/button.tsx"
import type { InspectorRect, InspectorSnapshot } from "../../../../ui/kit/inspector.ts"
import { Sidebar } from "../../../../ui/kit/layouts/sidebar.tsx"
import type { BabaReport } from "../../src/checks.ts"
import { HealthPanel, InspectorCard, TestsPanel } from "./edit-panels.tsx"
import { LEVEL_STYLE, type LayoutNode, type OfferedHandle, type RouteEntry } from "./layout-xray.ts"

const inputLabel = (name: string, input: Input) => `${name}${typeof input === "object" && input.optional ? "?" : ""}`

/** Overview: the baba as a whole. Its handles are every action it declares, else, titled so, those offered at its root view. */
export function OverviewInspector({
  baba,
  route,
  routeMap,
  declared,
  rootHandles,
  report,
  loading,
  onRun,
  onNavigate,
}: {
  baba: string
  route: string
  routeMap: RouteEntry[]
  declared?: DeclaredAction[]
  rootHandles: OfferedHandle[]
  report?: BabaReport
  loading: boolean
  onRun: () => void
  onNavigate: (path: string) => void
}) {
  const tests = report?.tests
  const health = report?.health ?? []
  const handles = declared
    ? declared.map((a) => ({
        name: a.name,
        description: a.description ?? "",
        open: Object.entries(a.inputs).map(([k, v]) => inputLabel(k, v)),
        agentOnly: a.agentOnly,
      }))
    : rootHandles.map((h) => ({ ...h, agentOnly: undefined }))

  return (
    <div className="flex flex-col">
      <Sidebar.Section title={`Routes (${routeMap.length})`}>
        <div className="flex flex-col gap-0.5">
          {routeMap.map((entry) =>
            entry.kind === "live" ? (
              <button
                key={entry.path}
                type="button"
                aria-current={route === entry.path ? "page" : undefined}
                onClick={() => onNavigate(entry.path)}
                className={cn(
                  "flex h-6 w-full cursor-pointer items-center gap-1.5 rounded px-1.5 text-left font-mono text-badge transition-colors",
                  route === entry.path
                    ? "bg-foreground/10 font-medium text-foreground"
                    : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                )}
              >
                <RouteIcon aria-hidden className="size-3 shrink-0 opacity-60" />
                <span className="min-w-0 flex-1 truncate">{entry.path}</span>
              </button>
            ) : (
              <div key={entry.path} className="flex h-6 items-center justify-between gap-1.5 px-1.5 font-mono text-badge text-muted-foreground/75">
                <span className="truncate">{entry.path}</span>
                <span className="shrink-0 rounded bg-foreground/6 px-1 text-badge">pattern</span>
              </div>
            )
          )}
        </div>
      </Sidebar.Section>

      <Sidebar.Section title={declared ? `Handles (${handles.length})` : `Handles offered at / (${handles.length})`} defaultOpen={false}>
        {handles.length > 0 && (
          <div className="flex flex-col divide-y divide-border/60 text-meta">
            {handles.map((h, i) => (
              <div key={`${h.name}-${i}`} className="flex flex-col gap-0.5 py-1.5">
                <span className="flex items-center gap-1.5 font-mono font-medium text-foreground">
                  <span className="min-w-0 truncate">
                    {h.name}
                    {h.open.length > 0 && <span className="text-muted-foreground">({h.open.join(", ")})</span>}
                  </span>
                  {h.agentOnly && (
                    <span className="shrink-0 rounded bg-foreground/6 px-1 font-sans text-badge font-normal text-muted-foreground">agent only</span>
                  )}
                </span>
                {h.description && <span className="text-badge text-muted-foreground">{h.description}</span>}
              </div>
            ))}
          </div>
        )}
      </Sidebar.Section>

      <Sidebar.Section title={health.length ? `Checks (${health.filter((c) => c.status === "passed").length}/${health.length})` : "Checks"}>
        <HealthPanel health={health} loading={loading} />
      </Sidebar.Section>

      <Sidebar.Section title={tests && tests.total > 0 ? `Tests (${tests.passed}/${tests.total})` : "Tests"}>
        <TestsPanel baba={baba} checks={tests} loading={loading} onRun={onRun} />
      </Sidebar.Section>
    </div>
  )
}

/** Screen: what is open now, at this route. */
export function ScreenInspector({
  formula,
  address,
  route,
  xray,
  onToggleXray,
  pickMode,
  onTogglePick,
  onReload,
  onRefresh,
  layoutNodes,
  portWidgets,
  targetHandles,
  targetFacts,
  onHover,
  onToggleHighlight,
  onInvokeControl,
}: {
  formula: string
  address: string
  route: string
  xray: boolean
  onToggleXray: () => void
  pickMode: boolean
  onTogglePick: () => void
  onReload?: () => void
  onRefresh: () => void
  layoutNodes: LayoutNode[]
  portWidgets: InspectorSnapshot[]
  targetHandles: OfferedHandle[]
  targetFacts: unknown
  onHover: (target: { name: string; rect: InspectorRect } | undefined) => void
  onToggleHighlight: (target: { name: string; rect: InspectorRect }) => void
  onInvokeControl: (widgetId: string, controlId: string, value?: string | boolean) => void
}) {
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-1.5 border-b border-border/70 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-mono text-badge text-foreground/90" title={formula}>
              {formula}
            </span>
            <span className="truncate font-mono text-badge text-muted-foreground/70">
              {address}
              {route === "/" ? "" : route}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              variant={xray ? "secondary" : "ghost"}
              size="icon-xs"
              tip={xray ? "Hide X-Ray layout outlines" : "Show X-Ray layout outlines"}
              aria-pressed={xray}
              onClick={onToggleXray}
            >
              <ScanIcon />
            </Button>
            <Button
              variant={pickMode ? "secondary" : "ghost"}
              size="icon-xs"
              tip={pickMode ? "Cancel picker (Esc)" : "Pick layout or widget on live baba"}
              aria-pressed={pickMode}
              onClick={onTogglePick}
            >
              <CrosshairIcon />
            </Button>
            <Button variant="ghost" size="icon-xs" tip="Refresh inspector" onClick={onRefresh}>
              <RefreshCwIcon />
            </Button>
            {onReload && (
              <Button variant="ghost" size="icon-xs" tip="Reload live baba" onClick={onReload}>
                <RotateCcwIcon />
              </Button>
            )}
          </div>
        </div>
        {layoutNodes.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {layoutNodes.map((node) => (
              <button
                key={node.id}
                type="button"
                onMouseEnter={() => node.rect && onHover({ name: node.name, rect: node.rect })}
                onMouseLeave={() => onHover(undefined)}
                onClick={() => node.rect && onToggleHighlight({ name: node.name, rect: node.rect })}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-badge",
                  LEVEL_STYLE[node.level].badge
                )}
              >
                <span className="opacity-65">{node.level}</span>
                <span>{node.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {portWidgets.length > 0 ? (
        <div className="flex flex-col divide-y divide-border/70 border-b border-border/70">
          {portWidgets.map((widget) => (
            <InspectorCard
              key={widget.id}
              widget={widget}
              onHover={onHover}
              onInvoke={(controlId, value) => onInvokeControl(widget.id, controlId, value)}
            />
          ))}
        </div>
      ) : (
        <div className="border-b border-border/70 px-3 py-3">
          <p className="text-meta text-muted-foreground">
            No inspectors mounted — call <code className="font-mono">useInspector()</code> in focal widgets to surface live state and controls here.
          </p>
        </div>
      )}

      <Sidebar.Section title={`Handles here (${targetHandles.length})`} defaultOpen={portWidgets.length === 0 && targetHandles.length > 0}>
        {targetHandles.length ? (
          <div className="flex flex-col divide-y divide-border/60 text-meta">
            {targetHandles.map((h, i) => (
              <div key={`${h.name}-${i}`} className="flex flex-col gap-0.5 py-1.5">
                <span className="font-mono font-medium text-foreground">
                  {h.name}
                  {h.open.length > 0 && <span className="text-muted-foreground">({h.open.join(", ")})</span>}
                </span>
                {h.description && <span className="text-badge text-muted-foreground">{h.description}</span>}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-meta text-muted-foreground">No handles offered at {route}.</p>
        )}
      </Sidebar.Section>

      <Sidebar.Section title="Live Facts" defaultOpen={false}>
        <pre className="max-h-64 overflow-auto rounded-md border bg-background/70 p-2 font-mono text-badge text-foreground">
          {targetFacts !== undefined ? JSON.stringify(targetFacts, null, 2) : "Loading…"}
        </pre>
      </Sidebar.Section>
    </div>
  )
}
