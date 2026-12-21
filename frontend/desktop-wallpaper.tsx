// Quiet theme-aware desktop wallpaper with Ambient Audit Pulse telemetry and minimal workspace shortcuts that open the Task Launcher modal

import { useEffect, useMemo, useState } from "react"
import {
  ActivityIcon,
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  ChevronRightIcon,
  CopyIcon,
  FolderOpenIcon,
  PlusIcon,
  Settings2Icon,
  Trash2Icon,
} from "lucide-react"
import {
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "babavoss/ui"
import type { ApiAuditResponse } from "../sdk/contracts/index.ts"
import { computeAuditAnalytics, DEFAULT_THRESHOLDS, type AuditVerdict } from "./audit-analytics.ts"
import { SEVERITY_FILL, smoothPath } from "./audit-pulse.tsx"
import { useStudio } from "./context.tsx"
import { ProjectPicker } from "./project-picker.tsx"
import { WorkspaceAvatar } from "./workspace-icon.tsx"
import { workspaceLabel } from "./workspace-switcher.tsx"

const VERDICT_META: Readonly<Record<AuditVerdict, { readonly label: string; readonly dot: string }>> = {
  idle: { label: "Idle", dot: "bg-foreground/25" },
  smooth: { label: "Running smoothly", dot: "bg-success" },
  improving: { label: "Getting smoother", dot: "bg-success" },
  rough: { label: "A few rough spots", dot: "bg-warning" },
  attention: { label: "Needs attention", dot: "bg-destructive" },
}

function formatKB(bytes: number): string {
  const kb = bytes / 1024

  return kb >= 10 ? String(Math.round(kb)) : kb.toFixed(1)
}

export function DesktopWallpaper({
  onOpenLauncher,
}: {
  readonly onOpenLauncher: (projectSlug?: string) => void
}) {
  const { api, projects, tasks, unreadTasks, activeProject, settings, selectProject, removeProject, navigate } = useStudio()
  const [data, setData] = useState<ApiAuditResponse | null>(null)

  const projectSlug = activeProject?.slug
  const isHomeWorkspace = activeProject?.displayPath === "~"
  const isGlobal = isHomeWorkspace || !projectSlug

  useEffect(() => {
    if (projects.length === 0) {
      return
    }
    let cancelled = false
    const params = new URLSearchParams()
    if (isGlobal) {
      params.set("scope", "all")
    } else if (projectSlug) {
      params.set("project", projectSlug)
      params.set("scope", "project")
    }

    void api<ApiAuditResponse & { error?: unknown }>(`/__api/audit?${params.toString()}`)
      .then((res) => {
        if (!cancelled && res && typeof res === "object" && !("error" in res) && res.report) {
          setData(res)
        }
      })
      .catch(() => {
        // Stay calm on transient host disconnects
      })

    return () => {
      cancelled = true
    }
  }, [api, isGlobal, projectSlug, projects.length])

  const analytics = useMemo(() => {
    const thresholds = data?.settings?.effective.thresholds ?? DEFAULT_THRESHOLDS

    return computeAuditAnalytics(data?.events ?? [], thresholds, {
      skillScoped: false,
      journal: data?.journal ?? [],
    })
  }, [data])

  if (projects.length === 0) {
    return (
      <div
        data-slot="desktop-wallpaper"
        className="stable-gutter relative flex min-h-0 flex-1 justify-center overflow-y-auto bg-well px-6 pt-[14vh] pb-12"
      >
        <div className="w-full max-w-md self-start">
          <ProjectPicker
            existingProjects={projects}
            autoFocus
            canClose={false}
            onSelectExisting={(proj) => selectProject(proj.slug)}
            onAdded={(created) => selectProject(created.slug)}
            className="rounded-none border-0 bg-transparent"
          />
        </div>
      </div>
    )
  }

  const { columns } = analytics
  const n = columns.length
  const idle = analytics.verdict === "idle"
  const meta = VERDICT_META[analytics.verdict]
  const cleanTrend = analytics.trend !== null && Math.abs(analytics.trend) >= 3 ? analytics.trend : null
  const scopeLabel = isGlobal ? "All workspaces" : activeProject?.name ?? "Audit"
  const journalCount = data?.journal?.length ?? 0

  // Build smooth clean-rate curve matching AuditPulse's adaptive vertical floor.
  const lowest = columns.reduce((min, c) => Math.min(min, c.cleanPct), 100)
  const floor = Math.max(0, Math.min(80, Math.floor((lowest - 5) / 10) * 10))
  const yOf = (pct: number) => 88 - ((pct - floor) / (100 - floor)) * 76
  const points = columns.map((c) => ({ x: c.index + 0.5, y: yOf(c.cleanPct) }))
  const line = smoothPath(points)
  const lastPoint = points[n - 1]
  const area = lastPoint && n > 1 ? `${line}L${lastPoint.x},100L${points[0]!.x},100Z` : ""

  return (
    <div
      data-slot="desktop-wallpaper"
      aria-label="Desktop"
      className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto bg-well px-6 py-10 select-none"
    >
      {/* Subtle ambient glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 60% 50% at 50% 42%, color-mix(in oklch, var(--primary) 4%, transparent), transparent 72%)",
        }}
      />
      {/* Whisper-quiet dot grid softly feathered toward viewport edges */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(color-mix(in oklch, var(--foreground) 7%, transparent) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
          maskImage: "radial-gradient(ellipse 72% 72% at 50% 50%, black 28%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 72% 72% at 50% 50%, black 28%, transparent 100%)",
        }}
      />

      <div className="relative z-10 flex w-full max-w-lg flex-col gap-9">
        {/* Dimmed ambient Audit Pulse — click anywhere on the telemetry figure to open full Audit */}
        <button
          type="button"
          data-slot="wallpaper-audit"
          aria-label={`Open audit (${scopeLabel})`}
          onClick={() => navigate("/audit")}
          className="group relative flex w-full cursor-pointer flex-col gap-4 rounded-md border border-transparent px-4 py-3 text-left opacity-50 outline-none transition-[opacity,background-color,border-color] duration-200 hover:border-border-subtle hover:bg-background/50 hover:opacity-90 focus-visible:opacity-95 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* Top line: essential clean rate + verdict */}
          <div className="flex items-end justify-between gap-4">
            <div className="flex items-baseline gap-2.5">
              <span className="font-mono text-[2rem] leading-none font-medium tracking-tight text-foreground tabular-nums">
                {idle ? "—" : analytics.cleanPct}
                <span className="pl-0.5 font-sans text-body font-normal tracking-normal text-muted-foreground">%</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-meta text-muted-foreground">
                <span aria-hidden className={cn("size-1.5 rounded-full", meta.dot)} />
                <span>{meta.label}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 font-mono text-badge text-subtle-foreground tabular-nums">
              {cleanTrend !== null && (
                <span
                  className={cn(
                    "inline-flex items-center gap-0.5",
                    cleanTrend > 0 ? "text-success" : "text-destructive",
                  )}
                >
                  {cleanTrend > 0 ? (
                    <ArrowUpRightIcon className="size-3" aria-hidden />
                  ) : (
                    <ArrowDownRightIcon className="size-3" aria-hidden />
                  )}
                  {Math.abs(cleanTrend)}
                </span>
              )}
              <span>
                {analytics.operations} {analytics.operations === 1 ? "op" : "ops"}
                {analytics.bad > 0 ? ` · ${analytics.bad} flagged` : ""}
              </span>
            </div>
          </div>

          {/* Minimal pulse graph + compact operation status strip */}
          <div className="flex flex-col gap-2">
            <div className="relative h-12 w-full border-b border-border-subtle">
              {n > 1 ? (
                <>
                  <svg
                    aria-hidden
                    viewBox={`0 0 ${n} 100`}
                    preserveAspectRatio="none"
                    className="absolute inset-0 block size-full overflow-visible"
                  >
                    <defs>
                      <linearGradient id="wallpaper-audit-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--foreground)" stopOpacity={0.1} />
                        <stop offset="100%" stopColor="var(--foreground)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <path d={area} fill="url(#wallpaper-audit-fill)" />
                    <path
                      d={line}
                      fill="none"
                      stroke="var(--foreground)"
                      strokeOpacity={0.75}
                      strokeWidth={1.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  {lastPoint && (
                    <span
                      aria-hidden
                      className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/85 ring-2 ring-well"
                      style={{ left: `${(lastPoint.x / n) * 100}%`, top: `${lastPoint.y}%` }}
                    />
                  )}
                </>
              ) : (
                <div className="flex h-full items-center">
                  <div className="h-px w-full border-t border-dashed border-border" />
                </div>
              )}
            </div>

            {n > 0 && (
              <div aria-hidden className="flex h-1.5 w-full items-stretch">
                {columns.map((col) => {
                  const fill =
                    col.bad === 0
                      ? "bg-foreground/[0.15]"
                      : col.severity
                        ? SEVERITY_FILL[col.severity]
                        : "bg-warning"

                  return (
                    <span key={col.index} className="block h-full min-w-0 flex-1 px-px">
                      <span className={cn("block h-full rounded-[2px]", fill)} />
                    </span>
                  )
                })}
              </div>
            )}
          </div>

          {/* Essential vitals + quiet audit affordance */}
          <div className="flex items-center justify-between gap-4 text-badge text-subtle-foreground tabular-nums">
            <span className="flex items-center gap-3 font-mono">
              <span>{idle ? "p95 —" : `p95 ${Math.round(analytics.p95LatencyMs)} ms`}</span>
              {analytics.avgViewBytes > 0 && <span>view {formatKB(analytics.avgViewBytes)} KB</span>}
              {journalCount > 0 && (
                <span>
                  {journalCount} {journalCount === 1 ? "note" : "notes"}
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors group-hover:text-foreground">
              <span>{scopeLabel}</span>
              <ChevronRightIcon className="size-3" aria-hidden />
            </span>
          </div>
        </button>

        {/* Minimal Workspace shortcuts — clicking any shortcut opens the Task Launcher modal scoped to that workspace */}
        <section aria-label="Workspaces" data-slot="desktop-shortcuts" className="flex flex-col gap-2.5 px-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-badge font-medium text-subtle-foreground">Workspaces</span>
            <button
              type="button"
              data-slot="desktop-launcher-trigger"
              onClick={() => onOpenLauncher()}
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[4px] border border-border-subtle bg-background/40 px-2 text-badge text-muted-foreground transition-colors outline-none hover:border-border hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Launch task</span>
              <kbd className="rounded border border-border-subtle bg-sidebar px-1 font-mono text-[9.5px] text-subtle-foreground">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {projects.map((proj) => {
              const isCurrent = proj.slug === activeProject?.slug
              const label = workspaceLabel(proj, proj.isWorktree)
              const liveCount = tasks.filter(
                (t) => t.projectDir === proj.path && (t.runtime !== "closed" || t.open),
              ).length
              const hasUnread = tasks.some((t) => t.projectDir === proj.path && unreadTasks.has(t.taskId))
              const sub = proj.isGit && proj.branch ? proj.branch : proj.displayPath ?? ""

              return (
                <ContextMenu key={proj.slug}>
                  <ContextMenuTrigger asChild>
                    <button
                      type="button"
                      data-slot="workspace-shortcut"
                      data-workspace={proj.slug}
                      title={proj.displayPath ?? proj.path}
                      onClick={() => {
                        selectProject(proj.slug)
                        onOpenLauncher(proj.slug)
                      }}
                      className={cn(
                        "group/tile flex cursor-pointer flex-col gap-2.5 rounded-[5px] border border-border-subtle bg-background/45 p-2.5 text-left transition-[background-color,border-color,transform] duration-150 outline-none hover:-translate-y-px hover:border-border hover:bg-background focus-visible:ring-2 focus-visible:ring-ring",
                        isCurrent && "border-foreground/15 bg-background/70",
                      )}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <WorkspaceAvatar
                          name={label}
                          icon={isCurrent ? settings.workspaceIcon ?? proj.icon : proj.icon}
                          color={isCurrent ? settings.workspaceColor ?? proj.iconColor : proj.iconColor}
                          iconColor={isCurrent ? settings.workspaceIconColor ?? proj.iconFgColor : proj.iconFgColor}
                          size="sm"
                          className="size-6 rounded-[4px] text-[10px] [&_svg]:size-3.5"
                        />
                        {(liveCount > 0 || hasUnread) && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                              hasUnread ? "text-primary" : "text-muted-foreground",
                            )}
                          >
                            {hasUnread && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
                            {liveCount > 0 && liveCount}
                          </span>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span
                          className={cn(
                            "truncate text-meta font-medium text-foreground",
                            !proj.exists && "text-muted-foreground line-through",
                          )}
                        >
                          {label}
                        </span>
                        <span className="truncate font-mono text-[10px] text-subtle-foreground">
                          {sub || "\u00A0"}
                        </span>
                      </div>
                    </button>
                  </ContextMenuTrigger>
                  <ContextMenuContent className="min-w-44">
                    <ContextMenuItem
                      onSelect={() => {
                        selectProject(proj.slug)
                        onOpenLauncher(proj.slug)
                      }}
                    >
                      <FolderOpenIcon aria-hidden />
                      Open launcher
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() => {
                        selectProject(proj.slug)
                        navigate("/audit")
                      }}
                    >
                      <ActivityIcon aria-hidden />
                      Audit
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() => {
                        selectProject(proj.slug)
                        navigate("/settings")
                      }}
                    >
                      <Settings2Icon aria-hidden />
                      Settings
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      onSelect={() => {
                        void navigator.clipboard?.writeText(proj.path)
                      }}
                    >
                      <CopyIcon aria-hidden />
                      Copy path
                    </ContextMenuItem>
                    <ContextMenuItem variant="destructive" onSelect={() => void removeProject(proj.slug)}>
                      <Trash2Icon aria-hidden />
                      Remove workspace
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              )
            })}

            <button
              type="button"
              data-slot="desktop-add-workspace"
              onClick={() => navigate("/workspaces/new")}
              className="flex min-h-[82px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[5px] border border-dashed border-border-subtle bg-transparent p-2.5 text-muted-foreground transition-colors outline-none hover:border-border hover:bg-background/45 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PlusIcon className="size-4" aria-hidden />
              <span className="text-badge">Workspace</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
