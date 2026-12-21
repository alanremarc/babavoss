// Audit screen: one clean-rate verdict, the pulse figure, three quiet vitals, the agent journal, and the raw trace on demand

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  ChevronRightIcon,
  GitBranchIcon,
  LaptopIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
} from "lucide-react"
import {
  Button,
  cn,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  Switch,
} from "babavoss/ui"
import type {
  ApiAuditResponse,
  AuditEvent,
  ConfigLayer,
  DiagnosticFinding,
  DiagnosticKind,
  DiagnosticThresholds,
  JournalEntry,
  LayeredAuditSettings,
} from "../sdk/contracts/index.ts"
import {
  badEventSeverity,
  computeAuditAnalytics,
  DEFAULT_THRESHOLDS,
  filterEventsByWindow,
  isBadEvent,
  type AuditVerdict,
  type AuditWindowKind,
} from "./audit-analytics.ts"
import { AuditPulse, IdlePulse, SEVERITY_FILL } from "./audit-pulse.tsx"
import { useStudio } from "./context.tsx"
import { HostCallsTable } from "./host-calls-table.tsx"

type AuditConfigPatch = {
  readonly enabled?: boolean
  readonly thresholds?: Partial<DiagnosticThresholds>
  readonly reset?: boolean
}

const VERDICT: Readonly<Record<Exclude<AuditVerdict, "idle">, { readonly label: string; readonly dot: string }>> = {
  smooth: { label: "Running smoothly", dot: "bg-success" },
  improving: { label: "Getting smoother", dot: "bg-success" },
  rough: { label: "A few rough spots", dot: "bg-warning" },
  attention: { label: "Needs attention", dot: "bg-destructive" },
}

const FINDING_LABEL: Readonly<Record<DiagnosticKind, string>> = {
  view_bloat: "Heavy views",
  refusal_loop: "Repeated refusals",
  conflict_churn: "Conflict churn",
  slow_path: "Slow path",
  capability_denied: "Capability denied",
  unstructured_fact: "Unstructured fact",
  unscoped_route: "Unscoped route",
  diff_amplification: "Diff amplification",
  offered_handle_refused: "Offered handle refused",
  undocumented_handle: "Undocumented handle",
  vague_answer: "Vague answer",
  noisy_gen_churn: "Noisy gen churn",
  read_storm: "Read storm",
}

const THRESHOLD_FIELDS: ReadonlyArray<{
  readonly key: keyof DiagnosticThresholds
  readonly label: string
  readonly unit: string
}> = [
  { key: "maxViewBytes", label: "Max view size", unit: "bytes" },
  { key: "slowViewMs", label: "Slow view", unit: "ms" },
  { key: "slowActMs", label: "Slow act", unit: "ms" },
  { key: "refusalLoopCount", label: "Refusal loop", unit: "×" },
  { key: "conflictChurnCount", label: "Conflict churn", unit: "×" },
]

function formatKB(bytes: number): string {
  const kb = bytes / 1024

  return kb >= 10 ? String(Math.round(kb)) : kb.toFixed(1)
}

function findingMetric(f: DiagnosticFinding): string {
  const raw = f.metric ?? f.count
  if (raw === undefined) {
    return ""
  }
  if (f.kind === "view_bloat") {
    return `${formatKB(raw)} KB`
  }
  if (f.kind === "unstructured_fact") {
    return raw > 64 ? `${formatKB(raw)} KB` : `depth ${Math.round(raw)}`
  }
  if (f.kind === "diff_amplification") {
    return `${Math.round(raw)}%`
  }
  if (f.kind === "slow_path") {
    return `${Math.round(raw)} ms`
  }

  return `${raw}×`
}

// Local wall-clock time, matching the pulse axis.
function formatClock(ts: string): string {
  const d = new Date(ts)

  return Number.isNaN(d.getTime()) ? ts.slice(11, 19) : d.toLocaleTimeString(undefined, { hour12: false })
}

// Clock time for today's entries, date and time for older ones.
function formatWhen(ts: string): string {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) {
    return ts
  }
  const time = d.toLocaleTimeString(undefined, { hour12: false, hour: "2-digit", minute: "2-digit" })

  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${time}`
}

const JOURNAL_PREVIEW = 4

// The agent's own words: the one place on this screen where text is the data.
function JournalSection({ entries, showSkill }: { readonly entries: readonly JournalEntry[]; readonly showSkill: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const newestFirst = [...entries].reverse()
  const shown = expanded ? newestFirst : newestFirst.slice(0, JOURNAL_PREVIEW)

  return (
    <section aria-label="Journal" className="flex flex-col gap-3">
      <h2 className="flex items-baseline gap-2 text-meta font-normal text-muted-foreground">
        <span>Journal</span>
        <span className="font-mono text-badge text-subtle-foreground tabular-nums">{entries.length}</span>
      </h2>
      <div className="flex flex-col gap-3.5">
        {shown.map((entry) => {
          const where = [showSkill ? entry.skill : null, entry.taskId].filter(Boolean).join(" · ")

          return (
            <div key={entry.ts + entry.text} className={cn("flex items-start gap-2.5", entry.stale && "opacity-55")}>
              <span aria-hidden className="mt-1.5 block size-1.5 shrink-0 rounded-full bg-foreground" />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="text-large text-foreground">{entry.text}</p>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-badge text-subtle-foreground tabular-nums">
                  <span>{formatWhen(entry.ts)}</span>
                  {where && <span>{where}</span>}
                  {entry.after && (
                    <span title={entry.after.reason}>
                      after {entry.after.target.replace(/^host\./, "")} {entry.after.outcome}
                    </span>
                  )}
                  {entry.stale && <span className="rounded-full bg-foreground/[0.08] px-1.5 font-sans">before the last rebuild</span>}
                </p>
              </div>
            </div>
          )
        })}
      </div>
      {entries.length > JOURNAL_PREVIEW && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-fit cursor-pointer rounded-sm text-badge text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? "Show fewer" : `+${entries.length - JOURNAL_PREVIEW} earlier`}
        </button>
      )}
    </section>
  )
}

function describeEvent(ev: AuditEvent): string {
  if (ev.kind === "view") {
    const flags: string[] = []
    if (ev.fullRead) {
      flags.push("--full")
    }
    if ((ev.maxFactBytes ?? 0) > 1024) {
      flags.push(`max fact ${formatKB(ev.maxFactBytes!)}KB`)
    }
    if ((ev.maxFactDepth ?? 0) > 3) {
      flags.push(`depth ${ev.maxFactDepth}`)
    }
    if ((ev.undocumentedHandles ?? 0) > 0) {
      flags.push(`${ev.undocumentedHandles} undoc`)
    }
    const tail = flags.length > 0 ? ` · ${flags.join(", ")}` : ""

    return `${ev.route} g${ev.gen} · ${formatKB(ev.viewBytes)}KB (Δ${formatKB(ev.diffBytes)}KB) · ${Math.round(ev.latencyMs)}ms${tail}`
  }
  if (ev.kind === "act") {
    const flags: string[] = []
    if (ev.status === 422 && ev.offered === true) {
      flags.push("offered")
    }
    if (ev.emptyDiff) {
      flags.push("empty diff")
    }
    if (ev.emptySummary) {
      flags.push("no summary")
    }
    const tail = flags.length > 0 ? ` · ${flags.join(", ")}` : ""

    return `${ev.handle} → ${ev.status} (g${ev.genBefore}→${ev.genAfter}) · ${Math.round(ev.latencyMs)}ms${tail}`
  }
  if (ev.kind === "syscall") {
    const name = ev.label ? `${ev.label} (${ev.capability.replace(/^host\./, "")})` : ev.capability.replace(/^host\./, "")
    const code = ev.exitCode ? ` exit ${ev.exitCode}` : ev.httpStatus ? ` ${ev.httpStatus}` : ""
    const cause = ev.actor === "system" ? "" : ` · by ${ev.actor}${ev.handle ? ` ${ev.handle}` : ""}`
    const waited = ev.waitMs ? ` · waited ${(ev.waitMs / 1000).toFixed(1)}s` : ""

    return `${name} [${ev.outcome}${code}] ${ev.target} · ${Math.round(ev.latencyMs)}ms${cause}${waited}`
  }

  return `${ev.from} → ${ev.to} (${ev.reason})`
}

function TrendChip({
  delta,
  unit,
  goodWhen,
  note,
}: {
  readonly delta: number | null
  readonly unit: string
  readonly goodWhen: "up" | "down"
  readonly note?: string
}) {
  if (delta === null || delta === 0) {
    return null
  }
  const up = delta > 0
  const good = goodWhen === "up" ? up : !up
  const Icon = up ? ArrowUpRightIcon : ArrowDownRightIcon

  return (
    <span className={cn("inline-flex items-center gap-0.5 text-meta tabular-nums", good ? "text-success" : "text-destructive")}>
      <Icon className="size-3" aria-hidden />
      <span className="font-mono">
        {Math.abs(delta)}
        {unit}
      </span>
      {note && <span className="pl-1 text-muted-foreground">{note}</span>}
    </span>
  )
}

function Spark({ values }: { readonly values: readonly number[] }) {
  const max = Math.max(...values, 0)
  if (values.length < 2 || max === 0) {
    return <span aria-hidden className="block h-6" />
  }
  const d = values.map((v, i) => `${i === 0 ? "M" : "L"}${i + 0.5},${92 - (v / max) * 84}`).join("")

  return (
    <svg aria-hidden viewBox={`0 0 ${values.length} 100`} preserveAspectRatio="none" className="block h-6 w-full">
      <path
        d={d}
        fill="none"
        stroke="var(--muted-foreground)"
        strokeOpacity={0.7}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function Vital({
  label,
  value,
  unit,
  chip,
  note,
  children,
}: {
  readonly label: string
  readonly value: string
  readonly unit: string
  readonly chip?: ReactNode
  readonly note: ReactNode
  readonly children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-meta text-muted-foreground">{label}</span>
      <div className="flex items-baseline gap-1.5">
        <span className="font-mono text-figure font-medium text-foreground tabular-nums">{value}</span>
        <span className="text-meta text-muted-foreground">{unit}</span>
        {chip}
      </div>
      {children}
      <span className="truncate text-badge text-subtle-foreground tabular-nums">{note}</span>
    </div>
  )
}

function ActorSplit({ actors }: { readonly actors: Readonly<Record<AuditEvent["actor"], number>> }) {
  const parts = [
    { key: "agent", count: actors.agent, fill: "bg-foreground/60" },
    { key: "person", count: actors.person, fill: "bg-foreground/30" },
    { key: "system", count: actors.system, fill: "bg-foreground/[0.12]" },
  ].filter((p) => p.count > 0)

  return (
    <span aria-hidden className="flex h-6 items-center gap-0.5">
      {parts.map((p) => (
        <span key={p.key} style={{ flexGrow: p.count }} className={cn("h-1.5 min-w-1 basis-0 rounded-full", p.fill)} />
      ))}
    </span>
  )
}

function AuditConfigPopover({
  cfg,
  isProject,
  activeLayer,
  editLayer,
  saving,
  onEditLayer,
  onPatch,
}: {
  readonly cfg: LayeredAuditSettings
  readonly isProject: boolean
  readonly activeLayer: ConfigLayer
  readonly editLayer: "project" | "local"
  readonly saving: boolean
  readonly onEditLayer: (layer: "project" | "local") => void
  readonly onPatch: (patch: AuditConfigPatch) => void
}) {
  const layerPatch = cfg.layers[activeLayer]
  const hasOverrides = Boolean(
    layerPatch &&
      (layerPatch.enabled !== undefined || (layerPatch.thresholds && Object.keys(layerPatch.thresholds).length > 0)),
  )

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="icon-xs" variant="ghost" tip="Recording & thresholds">
          <SlidersHorizontalIcon className="size-3.5" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 p-3">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-meta font-semibold text-foreground">Audit config</span>
            <div className="flex items-center gap-1">
              {isProject && (
                <Segmented
                  label="Audit config layer"
                  size="xs"
                  value={editLayer}
                  options={[
                    { value: "local", label: "Local", icon: <LaptopIcon aria-hidden /> },
                    { value: "project", label: "Git", icon: <GitBranchIcon aria-hidden /> },
                  ]}
                  onChange={onEditLayer}
                />
              )}
              {hasOverrides && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  tip={`Reset ${activeLayer}`}
                  disabled={saving}
                  onClick={() => onPatch({ reset: true })}
                >
                  <RotateCcwIcon className="size-3" aria-hidden />
                </Button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-y border-border-subtle py-2">
            <div className="flex flex-col">
              <span className="text-meta font-medium text-foreground">Record telemetry</span>
              <span className="font-mono text-badge text-muted-foreground">from {cfg.origins.enabled}</span>
            </div>
            <Switch
              checked={cfg.effective.enabled}
              disabled={saving}
              onCheckedChange={(checked) => onPatch({ enabled: checked })}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {THRESHOLD_FIELDS.map((field) => {
              const current = cfg.effective.thresholds[field.key]

              return (
                <label key={field.key} className="flex flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-1 text-badge text-muted-foreground">
                    <span>{field.label}</span>
                    <span className="font-mono opacity-65">{cfg.origins.thresholds[field.key]}</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <Input
                      type="number"
                      min={1}
                      defaultValue={current}
                      key={`${activeLayer}:${field.key}:${current}`}
                      disabled={saving}
                      onBlur={(e) => {
                        const parsed = Math.round(Number(e.target.value))
                        if (Number.isFinite(parsed) && parsed > 0 && parsed !== current) {
                          onPatch({ thresholds: { [field.key]: parsed } })
                        }
                      }}
                      className="h-7 font-mono text-meta tabular-nums"
                    />
                    <span className="shrink-0 font-mono text-badge text-subtle-foreground">{field.unit}</span>
                  </div>
                </label>
              )
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function AuditPage({ skill }: { readonly skill?: string } = {}) {
  const { api, activeProject, layeredSettings, navigate, notify, updateSettings } = useStudio()
  const [filter, setFilter] = useState("")
  const [appliedFilter, setAppliedFilter] = useState("")
  const [userScopeMode, setUserScopeMode] = useState<"user" | "all">("all")
  const [windowKind, setWindowKind] = useState<AuditWindowKind>("all")
  const [editLayer, setEditLayer] = useState<"project" | "local">("local")
  const [traceOpen, setTraceOpen] = useState(false)
  const [flaggedOnly, setFlaggedOnly] = useState(false)
  const [data, setData] = useState<ApiAuditResponse | null>(null)
  const [savingConfig, setSavingConfig] = useState(false)

  const projectSlug = activeProject?.slug
  const isHomeWorkspace = activeProject?.displayPath === "~"
  const isProject = Boolean(projectSlug)
  const showGlobalScope = isHomeWorkspace || !isProject
  const isGlobalView = showGlobalScope && userScopeMode === "all"
  const activeLayer: ConfigLayer = isProject && !isGlobalView ? editLayer : "user"

  const load = useCallback(
    async () => {
      try {
        const params = new URLSearchParams()

        if (skill) {
          params.set("skill", skill)
        }
        if (appliedFilter) {
          params.set("taskId", appliedFilter)
        }
        if (isGlobalView) {
          params.set("scope", "all")
        } else if (projectSlug) {
          params.set("project", projectSlug)
          params.set("scope", "project")
        } else {
          params.set("scope", userScopeMode)
        }
        const res = await api<ApiAuditResponse & { error?: unknown }>(`/__api/audit?${params.toString()}`)

        if (res && typeof res === "object" && !("error" in res) && res.report) {
          setData(res)
        }
      } catch {
        // Ignore transient load errors (e.g. during host restart)
      }
    },
    [api, appliedFilter, isGlobalView, projectSlug, skill, userScopeMode],
  )

  useEffect(() => {
    void load()
  }, [load])

  const patchAuditConfig = async (patch: AuditConfigPatch) => {
    setSavingConfig(true)
    try {
      await api("/__api/audit/settings", {
        method: "PATCH",
        body: JSON.stringify({
          ...patch,
          layer: activeLayer,
          ...(projectSlug ? { project: projectSlug } : {}),
        }),
      })
      notify(patch.reset ? `Reset ${activeLayer} audit overrides` : `Saved audit config (${activeLayer})`)
      await load()
    } finally {
      setSavingConfig(false)
    }
  }

  const layerControls = layeredSettings?.layers[activeLayer]?.calls
  const controls = activeLayer === "user" ? layerControls : layeredSettings?.effective.calls

  const cfg = data?.settings
  const thresholds = cfg?.effective.thresholds ?? DEFAULT_THRESHOLDS
  const recording = cfg?.effective.enabled ?? true
  const rawEvents = data?.events
  const events = useMemo(() => filterEventsByWindow(rawEvents ?? [], windowKind), [rawEvents, windowKind])
  const rawJournal = data?.journal
  const journal = useMemo(() => filterEventsByWindow(rawJournal ?? [], windowKind), [rawJournal, windowKind])
  const analytics = useMemo(
    () => computeAuditAnalytics(events, thresholds, { skillScoped: Boolean(skill), journal }),
    [events, journal, skill, thresholds],
  )
  const findings = data?.report?.findings ?? []
  const traceEvents = useMemo(() => {
    const base = flaggedOnly ? events.filter((ev) => isBadEvent(ev, thresholds)) : events

    return [...base].reverse().slice(0, 120)
  }, [events, flaggedOnly, thresholds])

  const verdict = analytics.verdict === "idle" ? null : VERDICT[analytics.verdict]
  // Deltas smaller than this are noise, and a chip that flickers on noise teaches the eye to ignore it.
  const latencyDelta =
    analytics.latencyDeltaMs !== null &&
    Math.abs(analytics.latencyDeltaMs) >= Math.max(25, analytics.p95LatencyMs * 0.2)
      ? analytics.latencyDeltaMs
      : null
  const cleanTrend = analytics.trend !== null && Math.abs(analytics.trend) >= 3 ? analytics.trend : null
  const actorTotal = analytics.actors.agent + analytics.actors.person + analytics.actors.system
  const agentPct = actorTotal > 0 ? Math.round((analytics.actors.agent / actorTotal) * 100) : 0

  return (
    <div style={{ scrollbarGutter: "stable" }} className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-10 px-6 py-8 sm:px-8">
        <header className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center gap-2 text-meta text-muted-foreground">
              <span className="truncate">{skill ? `${skill} audit` : "Audit"}</span>
              {!recording && (
                <>
                  <span className="rounded-full bg-foreground/[0.07] px-1.5 py-px text-badge">paused</span>
                  {!skill && cfg && (
                    <button
                      type="button"
                      disabled={savingConfig}
                      onClick={() => void patchAuditConfig({ enabled: true })}
                      className="cursor-pointer rounded-sm text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Resume
                    </button>
                  )}
                </>
              )}
            </div>

            {verdict ? (
              <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
                <span className="font-mono text-[3.25rem] leading-[0.9] font-medium tracking-tight text-foreground tabular-nums">
                  {analytics.cleanPct}
                  <span className="pl-1 font-sans text-title font-normal tracking-normal text-muted-foreground">% clean</span>
                </span>
                <div className="flex flex-col gap-0.5 pb-0.5">
                  <span className="flex items-center gap-2 text-large font-medium text-foreground">
                    <span aria-hidden className={cn("size-2 rounded-full", verdict.dot)} />
                    {verdict.label}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 text-meta text-muted-foreground tabular-nums">
                    <TrendChip delta={cleanTrend} unit=" pts" goodWhen="up" note="vs earlier" />
                    <span>
                      {analytics.operations} operation{analytics.operations === 1 ? "" : "s"}
                      {analytics.bad > 0 ? ` · ${analytics.bad} flagged` : ""}
                    </span>
                  </span>
                </div>
              </div>
            ) : (
              data && (
                <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
                  <span className="font-mono text-[3.25rem] leading-[0.9] font-medium tracking-tight text-subtle-foreground tabular-nums">
                    —
                    <span className="pl-1 font-sans text-title font-normal tracking-normal text-muted-foreground">% clean</span>
                  </span>
                  <div className="flex flex-col gap-0.5 pb-0.5">
                    <span className="flex items-center gap-2 text-large font-medium text-muted-foreground">
                      <span aria-hidden className="size-2 rounded-full bg-foreground/20" />
                      {recording
                        ? windowKind === "all"
                          ? "No activity yet"
                          : "Quiet in this window"
                        : "Recording paused"}
                    </span>
                    <span className="text-meta text-subtle-foreground tabular-nums">
                      0 operations
                      {analytics.totalEvents > 0
                        ? ` · ${analytics.totalEvents} lifecycle event${analytics.totalEvents === 1 ? "" : "s"}`
                        : ""}
                    </span>
                  </div>
                </div>
              )
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {showGlobalScope && (
              <Segmented
                label="Audit scope"
                size="xs"
                value={userScopeMode}
                options={[
                  { value: "all", label: "All workspaces" },
                  { value: "user", label: isHomeWorkspace ? "This folder" : "User tasks" },
                ]}
                onChange={setUserScopeMode}
              />
            )}
            <Segmented
              label="Time window"
              size="xs"
              value={windowKind}
              options={[
                { value: "all", label: "All" },
                { value: "24h", label: "24h" },
                { value: "1h", label: "1h" },
              ]}
              onChange={setWindowKind}
            />
            {!skill && cfg && (
              <AuditConfigPopover
                cfg={cfg}
                isProject={isProject && !isGlobalView}
                activeLayer={activeLayer}
                editLayer={editLayer}
                saving={savingConfig}
                onEditLayer={setEditLayer}
                onPatch={(patch) => void patchAuditConfig(patch)}
              />
            )}
            <Button size="icon-xs" variant="ghost" tip="Refresh" onClick={() => void load()}>
              <RefreshCwIcon className="size-3.5" aria-hidden />
            </Button>
          </div>
        </header>

        {verdict ? (
          <>
            <AuditPulse
              analytics={analytics}
              onPickRow={skill ? undefined : (name) => navigate(`/skills/${encodeURIComponent(name)}/audit`)}
            />

            <section aria-label="Vitals" className="grid grid-cols-1 gap-x-10 gap-y-6 sm:grid-cols-3">
              <Vital
                label="Speed"
                value={String(analytics.p50LatencyMs)}
                unit="ms typical"
                chip={<TrendChip delta={latencyDelta} unit=" ms" goodWhen="down" />}
                note={`slowest 5% take ${analytics.p95LatencyMs} ms or more`}
              >
                <Spark values={analytics.columns.map((c) => c.p95Ms)} />
              </Vital>
              <Vital
                label="Payload"
                value={formatKB(analytics.avgSentBytes)}
                unit="KB per view"
                note={
                  analytics.diffSavingsPct > 0
                    ? `diffs save ${analytics.diffSavingsPct}% of ${formatKB(analytics.avgViewBytes)} KB`
                    : "full views, no diff savings yet"
                }
              >
                <Spark values={analytics.columns.map((c) => c.avgSentKB)} />
              </Vital>
              <Vital
                label="Activity"
                value={String(analytics.operations)}
                unit="operations"
                note={`${agentPct}% agent · ${100 - agentPct}% you & system`}
              >
                <ActorSplit actors={analytics.actors} />
              </Vital>
            </section>
          </>
        ) : (
          data && (
            <>
              <IdlePulse
                note={
                  recording
                    ? windowKind === "all"
                      ? "The pulse appears as soon as a task is viewed or acted on."
                      : "No operations recorded in this window."
                    : "Recording is paused."
                }
              />

              <section aria-label="Vitals" className="grid grid-cols-1 gap-x-10 gap-y-6 opacity-60 sm:grid-cols-3">
                <Vital label="Speed" value="—" unit="ms typical" note="waiting for first operation">
                  <span aria-hidden className="flex h-6 items-center">
                    <span className="h-px w-full bg-border-subtle" />
                  </span>
                </Vital>
                <Vital label="Payload" value="—" unit="KB per view" note="diff savings appear after views">
                  <span aria-hidden className="flex h-6 items-center">
                    <span className="h-px w-full bg-border-subtle" />
                  </span>
                </Vital>
                <Vital label="Activity" value="0" unit="operations" note="agent · person · system">
                  <span aria-hidden className="flex h-6 items-center">
                    <span className="h-1.5 w-full rounded-full bg-foreground/[0.06]" />
                  </span>
                </Vital>
              </section>
            </>
          )
        )}

        {data && (
          <HostCallsTable
            events={events}
            controls={controls}
            layer={activeLayer}
            layerControls={layerControls}
            onChange={(calls) =>
              void updateSettings({ calls }, { layer: activeLayer, resetKeys: ["calls"] }).catch(() =>
                notify("Could not save this control"),
              )
            }
          />
        )}

        {journal.length > 0 && <JournalSection entries={journal} showSkill={!skill} />}

        {findings.length > 0 && (
          <section aria-label="Worth a look" className="flex flex-col gap-2">
            <h2 className="text-meta font-normal text-muted-foreground">Worth a look</h2>
            <div className="flex flex-col">
              {findings.slice(0, 5).map((f, i) => {
                const drill = skill ? undefined : () => navigate(`/skills/${encodeURIComponent(f.skill)}/audit`)

                return (
                  <button
                    key={`${f.kind}-${f.skill}-${f.target ?? ""}-${i}`}
                    type="button"
                    title={f.message}
                    disabled={!drill}
                    onClick={drill}
                    className={cn(
                      "-mx-2 flex h-8 items-center gap-2.5 rounded-md px-2 text-left text-body outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      drill && "cursor-pointer hover:bg-foreground/[0.04]",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "size-2 shrink-0 rounded-[2px]",
                        f.severity === "info" ? "bg-foreground/25" : SEVERITY_FILL[f.severity],
                      )}
                    />
                    <span className="shrink-0 text-foreground">{FINDING_LABEL[f.kind]}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-meta text-muted-foreground">
                      {[skill ? null : f.skill, f.target].filter(Boolean).join(" · ")}
                    </span>
                    <span className="shrink-0 font-mono text-meta text-muted-foreground tabular-nums">
                      {findingMetric(f)}
                    </span>
                  </button>
                )
              })}
            </div>
            {findings.length > 5 && (
              <span className="text-badge text-subtle-foreground">+{findings.length - 5} more</span>
            )}
          </section>
        )}

        {analytics.totalEvents > 0 && (
          <section aria-label="Events" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={traceOpen}
                onClick={() => setTraceOpen((v) => !v)}
                className="-ml-1 inline-flex cursor-pointer items-center gap-1 rounded-sm text-meta text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRightIcon
                  className={cn("size-3.5 transition-transform motion-reduce:transition-none", traceOpen && "rotate-90")}
                  aria-hidden
                />
                <span>Events</span>
                <span className="pl-1 font-mono text-badge text-subtle-foreground tabular-nums">
                  {analytics.totalEvents}
                </span>
              </button>

              {traceOpen && (
                <div className="flex items-center gap-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-badge text-muted-foreground">
                    <Switch checked={flaggedOnly} onCheckedChange={setFlaggedOnly} />
                    <span>Flagged only</span>
                  </label>
                  <Input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && setAppliedFilter(filter.trim())}
                    placeholder="Filter taskId…"
                    className="ml-2 h-6 w-36 font-mono text-meta"
                  />
                </div>
              )}
            </div>

            {traceOpen && (
              <div className="flex flex-col font-mono text-meta">
                {traceEvents.length === 0 ? (
                  <p className="py-4 text-meta text-muted-foreground">No matching events.</p>
                ) : (
                  traceEvents.map((ev, i) => {
                    const sev = badEventSeverity(ev, thresholds)

                    return (
                      <div key={`${ev.ts}-${i}`} className="flex h-6 items-center gap-2.5">
                        <span
                          aria-hidden
                          className={cn("size-2 shrink-0 rounded-[2px]", sev ? SEVERITY_FILL[sev] : "bg-foreground/[0.1]")}
                        />
                        <span className="shrink-0 text-badge text-subtle-foreground tabular-nums">
                          {formatClock(ev.ts)}
                        </span>
                        <span className="w-12 shrink-0 text-badge text-subtle-foreground">{ev.kind}</span>
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">
                          <span className="text-foreground">{ev.taskId}</span> {describeEvent(ev)}
                        </span>
                      </div>
                    )
                  })
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
