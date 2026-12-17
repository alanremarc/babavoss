// Layered Audit & Self-Diagnostics view for User global and Project (.baba/ git-tracked + .local override) scopes

import { useCallback, useEffect, useState } from "react"
import { GitBranchIcon, LaptopIcon, RefreshCwIcon, RotateCcwIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle, Badge, Button, Content, Frame, Input, Switch, ToggleGroup, ToggleGroupItem } from "babavoss/ui"
import type { ApiAuditResponse, AuditEvent, ConfigLayer, DiagnosticThresholds } from "../contracts/index.ts"
import { useShell } from "./context.tsx"
import { Column, Head, Places, ProjectPlaces } from "./skills/parts.tsx"

function describeEvent(ev: AuditEvent): string {
  if (ev.kind === "view") {
    return `${ev.route} gen=${ev.gen} (${ev.viewBytes}B, ${ev.latencyMs}ms)`
  }
  if (ev.kind === "act") {
    return `${ev.handle} -> ${ev.status} (g${ev.genBefore}->g${ev.genAfter})`
  }
  if (ev.kind === "syscall") {
    return `${ev.capability} [${ev.decision}] ${ev.target}${ev.reason ? ` (${ev.reason})` : ""}`
  }

  return `${ev.from} -> ${ev.to} (${ev.reason})`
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

export function AuditPage({ projectSlug }: { readonly projectSlug?: string }) {
  const { api, projects, notify } = useShell()
  const [filter, setFilter] = useState("")
  const [userScopeMode, setUserScopeMode] = useState<"user" | "all">("all")
  const [editLayer, setEditLayer] = useState<"project" | "local">("local")
  const [data, setData] = useState<ApiAuditResponse | null>(null)
  const [savingConfig, setSavingConfig] = useState(false)

  const isProject = Boolean(projectSlug)
  const project = projectSlug ? projects.find((p) => p.slug === projectSlug) : undefined
  const projectName = project?.name ?? projectSlug ?? "project"
  const activeLayer: ConfigLayer = isProject ? editLayer : "user"

  const load = useCallback(
    async (pageIdFilter = filter) => {
      try {
        const params = new URLSearchParams()

        if (pageIdFilter.trim()) {
          params.set("pageId", pageIdFilter.trim())
        }
        if (projectSlug) {
          params.set("project", projectSlug)
          params.set("scope", "project")
        } else {
          params.set("scope", userScopeMode)
        }
        const q = params.toString() ? `?${params.toString()}` : ""
        const res = await api<ApiAuditResponse & { error?: unknown }>(`/__api/audit${q}`)

        if (res && typeof res === "object" && !("error" in res) && res.report) {
          setData(res)
        }
      } catch {
        // Ignore transient load errors (e.g. during host restart)
      }
    },
    [api, filter, projectSlug, userScopeMode],
  )

  useEffect(() => {
    void load()
  }, [load])

  const patchAuditConfig = async (patch: {
    enabled?: boolean
    thresholds?: Partial<DiagnosticThresholds>
    reset?: boolean
  }) => {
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

  const findings = data?.report?.findings ?? []
  const events = data?.events ?? []
  const cfg = data?.settings
  const activeLayerPatch = cfg
    ? activeLayer === "user"
      ? cfg.layers.user
      : activeLayer === "project"
        ? cfg.layers.project
        : cfg.layers.local
    : undefined
  const hasLayerOverrides = Boolean(
    activeLayerPatch &&
      (activeLayerPatch.enabled !== undefined ||
        (activeLayerPatch.thresholds && Object.keys(activeLayerPatch.thresholds).length > 0)),
  )

  return (
    <Frame.Sheet
      headerLabel="Audit"
      headerNav={
        isProject && projectSlug ? (
          <ProjectPlaces
            projectSlug={projectSlug}
            projectName={projectName}
            meta={data ? `${data.report.totalEvents} events` : projectName}
          />
        ) : (
          <Places meta={data ? `${data.report.totalEvents} events` : undefined} />
        )
      }
      headerTools={
        <div className="flex items-center gap-1.5">
          {!isProject && (
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              spacing={0}
              aria-label="Audit scope"
              value={userScopeMode}
              onValueChange={(next) => {
                if (next === "user" || next === "all") {
                  setUserScopeMode(next)
                }
              }}
            >
              <ToggleGroupItem value="all" className="h-6 px-2 text-badge">
                All
              </ToggleGroupItem>
              <ToggleGroupItem value="user" className="h-6 px-2 text-badge">
                User pages
              </ToggleGroupItem>
            </ToggleGroup>
          )}
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void load(filter)}
            placeholder="Filter pageId…"
            className="h-6 w-36 font-mono text-meta"
          />
          <Button size="icon-xs" variant="ghost" tip="Refresh audit" onClick={() => void load(filter)}>
            <RefreshCwIcon className="size-3.5" />
          </Button>
        </div>
      }
    >
      <Content.Prose>
        <Column>
          <section className="flex flex-col gap-2">
            <Head title="Self-diagnostics" count={findings.length} />
            {findings.length === 0 ? (
              <p className="text-body text-muted-foreground">
                Clean — no view bloat, refusal loops, conflict churn, or capability denials flagged.
              </p>
            ) : (
              findings.map((f, i) => (
                <Alert key={`${f.kind}-${i}`} variant={f.severity === "error" ? "destructive" : "default"}>
                  <AlertTitle>
                    {f.skill} · {f.kind}
                  </AlertTitle>
                  <AlertDescription>{f.message}</AlertDescription>
                </Alert>
              ))
            )}
          </section>

          {cfg && (
            <section className="flex flex-col gap-2">
              <Head title="Audit configuration">
                {isProject && (
                  <ToggleGroup
                    type="single"
                    size="sm"
                    variant="outline"
                    spacing={0}
                    aria-label="Audit config layer"
                    value={editLayer}
                    onValueChange={(next) => {
                      if (next === "project" || next === "local") {
                        setEditLayer(next)
                      }
                    }}
                  >
                    <ToggleGroupItem value="local" className="h-5 gap-1 px-2 font-mono text-badge">
                      <LaptopIcon className="size-2.5" aria-hidden />
                      <span>Local</span>
                    </ToggleGroupItem>
                    <ToggleGroupItem value="project" className="h-5 gap-1 px-2 font-mono text-badge">
                      <GitBranchIcon className="size-2.5" aria-hidden />
                      <span>Project (git)</span>
                    </ToggleGroupItem>
                  </ToggleGroup>
                )}
                {hasLayerOverrides && (
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={() => void patchAuditConfig({ reset: true })}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 font-mono text-badge text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcwIcon className="size-2.5" aria-hidden />
                    <span>Reset {activeLayer}</span>
                  </button>
                )}
              </Head>

              <div className="flex flex-col divide-y divide-border/60 border-y border-border/60">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex flex-col">
                    <span className="inline-flex items-center gap-2 text-body font-medium text-foreground">
                      <span>Record audit telemetry</span>
                      <span className="font-mono text-badge font-normal text-muted-foreground">
                        from {cfg.origins.enabled}
                      </span>
                    </span>
                    <span className="font-mono text-badge text-muted-foreground">
                      {activeLayer === "user"
                        ? cfg.files.user
                        : activeLayer === "project"
                          ? ".baba/audit.json (git-tracked)"
                          : ".baba/audit.local.json (local override)"}
                    </span>
                  </div>
                  <Switch
                    checked={cfg.effective.enabled}
                    disabled={savingConfig}
                    onCheckedChange={(checked) => void patchAuditConfig({ enabled: checked })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-2 py-2.5 sm:grid-cols-3">
                  {THRESHOLD_FIELDS.map((field) => {
                    const currentVal = cfg.effective.thresholds[field.key]
                    const origin = cfg.origins.thresholds[field.key]

                    return (
                      <label key={field.key} className="flex flex-col gap-1">
                        <span className="flex items-baseline justify-between gap-1 text-badge text-muted-foreground">
                          <span>{field.label}</span>
                          <span className="font-mono text-[10px] opacity-70">{origin}</span>
                        </span>
                        <div className="flex items-center gap-1">
                          <Input
                            type="number"
                            min={1}
                            defaultValue={currentVal}
                            key={`${activeLayer}:${field.key}:${currentVal}`}
                            disabled={savingConfig}
                            onBlur={(e) => {
                              const parsed = Number(e.target.value)

                              if (Number.isFinite(parsed) && parsed > 0 && Math.round(parsed) !== currentVal) {
                                void patchAuditConfig({ thresholds: { [field.key]: Math.round(parsed) } })
                              }
                            }}
                            className="h-7 font-mono text-meta tabular-nums"
                          />
                          <span className="shrink-0 font-mono text-badge text-muted-foreground">{field.unit}</span>
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            </section>
          )}

          <section className="flex flex-col">
            <Head title="Recent events" count={events.length} />
            {events.length === 0 ? (
              <p className="text-body text-muted-foreground">No audit events recorded yet.</p>
            ) : (
              <div className="divide-y divide-border/60 border-y border-border/60 font-mono text-meta">
                {events.slice(-80).reverse().map((ev, i) => (
                  <div key={`${ev.ts}-${i}`} className="flex items-baseline gap-2.5 py-1.5">
                    <span className="shrink-0 text-badge text-muted-foreground tabular-nums">{ev.ts.slice(11, 19)}</span>
                    <span className="shrink-0 text-badge text-foreground/80">{ev.pageId}</span>
                    <Badge variant="secondary" className="shrink-0 text-badge">
                      {ev.kind}
                    </Badge>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      <span className="text-foreground">{ev.skill}</span> {describeEvent(ev)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </Column>
      </Content.Prose>
    </Frame.Sheet>
  )
}
