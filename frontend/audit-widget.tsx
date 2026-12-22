// Audit at a glance on the home page: the clean rate, its verdict, and recent activity as one strip; a click opens the Audit page

import { useEffect, useMemo, useState } from "react"
import { ChevronRightIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { ApiAuditResponse } from "../sdk/contracts/index.ts"
import { computeAuditAnalytics, DEFAULT_THRESHOLDS } from "./audit-analytics.ts"
import { StripCell, VERDICT } from "./audit-pulse.tsx"
import { useStudio } from "./context.tsx"
import { plural, RING } from "./skills/parts.tsx"

export function AuditWidget() {
  const { api, workspace, navigate } = useStudio()
  const [data, setData] = useState<ApiAuditResponse | null>(null)
  // The Audit page of the home folder starts with every workspace, so its summary does too.
  const query = workspace.displayPath === "~" ? "scope=all" : `project=${encodeURIComponent(workspace.slug)}&scope=project`

  useEffect(() => {
    let current = true
    api<ApiAuditResponse & { error?: unknown }>(`/__api/audit?${query}`).then(
      (res) => {
        if (current && res && !("error" in res) && res.report) {
          setData(res)
        }
      },
      () => {
        // The widget stays blank until the next visit; the Audit page has its own refresh.
      },
    )

    return () => {
      current = false
    }
  }, [api, query])

  const cfg = data?.settings?.effective
  const analytics = useMemo(
    () => computeAuditAnalytics(data?.events ?? [], cfg?.thresholds ?? DEFAULT_THRESHOLDS, { skillScoped: false, journal: [] }),
    [data, cfg],
  )
  const verdict = analytics.verdict === "idle" ? null : VERDICT[analytics.verdict]
  const paused = cfg?.enabled === false

  return (
    <button
      type="button"
      data-slot="audit-widget"
      aria-label="Open audit"
      onClick={() => navigate("/audit")}
      className={cn(
        "group flex h-16 w-full cursor-pointer items-center gap-5 rounded-lg border border-border-subtle bg-card px-4 text-left transition-colors hover:border-border",
        RING,
      )}
    >
      {data && (
        <>
          {verdict && (
            <span className="flex shrink-0 items-baseline gap-1 tabular-nums">
              <span className="text-figure leading-none font-medium">{analytics.cleanPct}%</span>
              <span className="text-meta text-muted-foreground">clean</span>
            </span>
          )}
          <span className="flex min-w-0 shrink-0 flex-col gap-0.5 max-sm:shrink max-sm:grow">
            <span className="flex items-center gap-1.5 truncate text-body font-medium">
              <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", paused || !verdict ? "bg-foreground/20" : verdict.dot)} />
              {paused ? "Recording paused" : (verdict?.label ?? "No activity yet")}
            </span>
            <span className="truncate text-meta text-muted-foreground tabular-nums">
              Audit · {plural(analytics.operations, "operation")}
              {analytics.bad > 0 && ` · ${analytics.bad} flagged`}
            </span>
          </span>
          <span aria-hidden className="flex h-5 min-w-0 flex-1 max-sm:hidden">
            {analytics.columns.map((cell) => (
              <StripCell key={cell.index} cell={cell} active={false} />
            ))}
          </span>
        </>
      )}
      <ChevronRightIcon
        aria-hidden
        className="ml-auto size-3.5 shrink-0 text-subtle-foreground transition-colors group-hover:text-foreground"
      />
    </button>
  )
}
