// Inspector sub-panels for Edit Mode: 4-tier `useInspector()` widget diagnostic cards (`InspectorCard`), the baba's
// behavioral `story()` tests (`TestsPanel`), and its health, one line a check (`HealthPanel`).
import { CheckCircle2Icon, CircleMinusIcon, PlayIcon, RefreshCwIcon, XCircleIcon } from "lucide-react"
import { cn } from "../../../../ui/kit/cn.ts"
import { Badge } from "../../../../ui/kit/components/badge.tsx"
import { Button } from "../../../../ui/kit/components/button.tsx"
import { Switch } from "../../../../ui/kit/components/switch.tsx"
import type { InspectorControl, InspectorRect, InspectorSnapshot, InspectorStatus } from "../../../../ui/kit/inspector.ts"
import { Header } from "../../../../ui/kit/layouts/bars.tsx"
import type { CheckSuite, BabaChecks } from "../../src/checks.ts"
import type { HealthCheck } from "../../src/health.ts"

const STATUS_META: Record<InspectorStatus, { dot: string; label?: string; cls?: string }> = {
  ok: { dot: "bg-success" },
  warn: { dot: "bg-warning", label: "Warn", cls: "bg-warning/15 text-warning" },
  error: { dot: "bg-destructive", label: "Error", cls: "bg-destructive/15 text-destructive" },
}

function PortSettingRow({
  control,
  onInvoke,
}: {
  control: Extract<InspectorControl, { kind: "toggle" | "select" }>
  onInvoke: (controlId: string, value?: string | boolean) => void
}) {
  const label = (
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-foreground/85">{control.label}</span>
      {control.hint && <span className="truncate text-badge text-muted-foreground">{control.hint}</span>}
    </span>
  )

  if (control.kind === "toggle") {
    return (
      <label
        className={cn(
          "flex min-h-6 w-full items-center justify-between gap-3 text-meta",
          control.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
        )}
      >
        {label}
        <Switch checked={control.value} disabled={control.disabled} onCheckedChange={(checked) => onInvoke(control.id, checked)} />
      </label>
    )
  }

  return (
    <div className={cn("flex min-h-6 w-full items-center justify-between gap-3 text-meta", control.disabled && "pointer-events-none opacity-50")}>
      {label}
      <Header.Segments
        label={control.label}
        options={control.options.map((o) => ({ id: o.value, label: o.label }))}
        value={control.value}
        set={(v) => onInvoke(control.id, v)}
      />
    </div>
  )
}

/** 4-tier diagnostic card for a mounted `useInspector()` widget port with hover highlight and live controls. */
export function InspectorCard({
  widget,
  onHover,
  onInvoke,
}: {
  widget: InspectorSnapshot
  onHover: (target: { name: string; rect: InspectorRect } | undefined) => void
  onInvoke: (controlId: string, value?: string | boolean) => void
}) {
  const factEntries = Object.entries(widget.facts ?? {})
  const controls = widget.controls ?? []
  const settings = controls.filter((c): c is Extract<InspectorControl, { kind: "toggle" | "select" }> => c.kind !== "action")
  const actions = controls.filter((c): c is Extract<InspectorControl, { kind: "action" }> => c.kind === "action")
  const status = widget.status ? STATUS_META[widget.status] : undefined

  return (
    <section
      aria-label={widget.name}
      onMouseEnter={() => widget.rect && onHover({ name: widget.name, rect: widget.rect })}
      onMouseLeave={() => onHover(undefined)}
      className="flex flex-col gap-2 px-3 py-2.5 transition-colors hover:bg-foreground/[0.025]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-body font-medium text-foreground">
          {status && <span aria-label={`Status: ${widget.status}`} className={cn("size-1.5 shrink-0 rounded-full", status.dot)} />}
          <span className="truncate">{widget.name}</span>
          {status?.label && <span className={cn("shrink-0 rounded px-1 py-0 text-badge font-medium", status.cls)}>{status.label}</span>}
        </span>
        {widget.slot && <span className="shrink-0 font-mono text-badge text-muted-foreground/65">{widget.slot}</span>}
      </div>

      {widget.summary && <p className="text-meta leading-snug text-muted-foreground">{widget.summary}</p>}

      {factEntries.length > 0 && (
        <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {factEntries.map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <dt className="text-badge text-muted-foreground/80">{k}</dt>
              <dd className="font-mono text-badge font-medium text-foreground tabular-nums">{String(v)}</dd>
            </div>
          ))}
        </dl>
      )}

      {settings.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-0.5">
          {settings.map((ctrl) => (
            <PortSettingRow key={ctrl.id} control={ctrl} onInvoke={onInvoke} />
          ))}
        </div>
      )}

      {actions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {actions.map((ctrl) => (
            <Button
              key={ctrl.id}
              size="xs"
              variant={ctrl.tone === "destructive" ? "destructive" : "outline"}
              disabled={ctrl.disabled}
              onClick={() => onInvoke(ctrl.id)}
            >
              {ctrl.label}
            </Button>
          ))}
        </div>
      )}

      {widget.handles && widget.handles.length > 0 && (
        <div className="truncate font-mono text-badge text-muted-foreground/65" title={widget.handles.join(", ")}>
          {widget.handles.join(" · ")}
        </div>
      )}
    </section>
  )
}

function suiteCounts(suite: CheckSuite): { passed: number; total: number } {
  let passed = suite.cases.filter((c) => c.status === "passed").length
  let total = suite.cases.length

  for (const child of suite.suites) {
    const sub = suiteCounts(child)

    passed += sub.passed
    total += sub.total
  }

  return { passed, total }
}

function ScenarioBranch({ suites, depth = 0 }: { suites: readonly CheckSuite[]; depth?: number }) {
  return (
    <div className={cn("flex flex-col", depth === 0 ? "gap-3" : "mt-1.5 gap-2 border-l border-border/60 pl-2.5")}>
      {suites.map((suite, i) => {
        const { passed, total } = suiteCounts(suite)
        const allPass = total > 0 && passed === total

        return (
          <div key={`${suite.name}-${i}`} className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-badge font-medium tracking-wide text-muted-foreground uppercase">{suite.name}</span>
              {total > 0 && (
                <span className={cn("shrink-0 font-mono text-badge tabular-nums", allPass ? "text-muted-foreground" : "text-destructive")}>
                  {passed}/{total}
                </span>
              )}
            </div>
            {suite.cases.length > 0 && (
              <ul className="flex flex-col gap-1">
                {suite.cases.map((c, j) => (
                  <li
                    key={`${c.name}-${j}`}
                    className={cn(
                      "flex flex-col gap-1 rounded-md border px-2 py-1.5",
                      c.status === "failed" ? "border-destructive/40 bg-destructive/5" : "border-border/60 bg-background/60"
                    )}
                  >
                    <div className="flex items-start gap-1.5">
                      {c.status === "passed" ? (
                        <CheckCircle2Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success" />
                      ) : c.status === "failed" ? (
                        <XCircleIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                      ) : (
                        <CircleMinusIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="min-w-0 flex-1 text-meta leading-snug text-foreground">{c.name}</span>
                    </div>
                    <div className="flex items-center gap-2 pl-5 font-mono text-badge text-muted-foreground/75 tabular-nums">
                      {c.assertions > 0 && <span>{c.assertions} expect</span>}
                      <span>{c.durationMs < 1 ? "<1ms" : `${Math.round(c.durationMs)}ms`}</span>
                    </div>
                    {c.failure && (
                      <pre
                        className={cn(
                          "mt-0.5 ml-5 max-h-32 overflow-auto rounded bg-destructive/10 p-1.5 font-mono text-badge whitespace-pre-wrap text-destructive"
                        )}
                      >
                        {c.failure}
                      </pre>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {suite.suites.length > 0 && <ScenarioBranch suites={suite.suites} depth={depth + 1} />}
          </div>
        )
      })}
    </div>
  )
}

/** Live `story()` narrative summary, Run trigger (which runs the health checks too), and scenario tree for Overview's Tests. */
export function TestsPanel({
  baba,
  checks,
  loading,
  onRun,
}: {
  baba: string
  checks?: BabaChecks
  loading: boolean
  onRun: () => void
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/70 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {checks?.status === "passed" ? (
              <Badge variant="secondary" className="bg-success/15 text-badge text-success">
                Passing
              </Badge>
            ) : checks?.status === "failed" || checks?.status === "error" ? (
              <Badge variant="destructive" className="text-badge">
                {checks.status === "failed" ? "Failing" : "Error"}
              </Badge>
            ) : (
              <Badge variant="secondary" className="text-badge">
                {loading ? "Running…" : "No specs"}
              </Badge>
            )}
            {checks && checks.total > 0 && (
              <span className="font-mono text-badge text-muted-foreground tabular-nums">
                {checks.passed}/{checks.total} · {checks.assertions} expect · {checks.durationMs}ms
              </span>
            )}
          </div>
          <Button size="xs" variant="outline" disabled={loading} onClick={onRun}>
            {loading ? <RefreshCwIcon className="animate-spin" /> : <PlayIcon />}
            Run
          </Button>
        </div>
        <p className="text-body leading-snug text-foreground">
          {loading && !checks ? `Running ${baba} stories…` : (checks?.narrative ?? `Run checks to inspect ${baba}'s behavioral stories.`)}
        </p>
        {checks?.error && (
          <pre className="max-h-36 overflow-auto rounded bg-destructive/10 p-2 font-mono text-badge whitespace-pre-wrap text-destructive">
            {checks.error}
          </pre>
        )}
      </div>
      {checks && checks.suites.length > 0 && <ScenarioBranch suites={checks.suites} />}
    </div>
  )
}

const HEALTH_LAMP: Record<HealthCheck["status"], string> = { passed: "bg-success", failed: "bg-destructive", skipped: "bg-muted-foreground/50" }

/** The baba's health: one line a check, a lamp, its name and its time, and where it did not pass, why. */
export function HealthPanel({ health, loading }: { health: readonly HealthCheck[]; loading: boolean }) {
  if (!health.length) return <p className="text-meta text-muted-foreground">{loading ? "Checking…" : "Run to check the baba's health."}</p>

  return (
    <ul className="flex flex-col gap-1">
      {health.map((check) => (
        <li key={check.name} data-health={check.name} data-status={check.status} className="flex flex-col gap-0.5 py-0.5">
          <div className="flex items-center gap-1.5 text-meta">
            <span aria-label={check.status} className={cn("size-1.5 shrink-0 rounded-full", HEALTH_LAMP[check.status])} />
            <span className="min-w-0 flex-1 truncate text-foreground">{check.label}</span>
            <span className="shrink-0 font-mono text-badge text-muted-foreground/75 tabular-nums">{check.durationMs}ms</span>
          </div>
          {check.reason && (
            <p className={cn("pl-3 font-mono text-badge break-words", check.status === "failed" ? "text-destructive" : "text-muted-foreground")}>
              {check.reason}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}
