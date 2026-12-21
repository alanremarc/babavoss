// Host calls grouped by kind and label, with count, failures, typical duration, and the person's controls beside each row

import { useMemo } from "react"
import { ChevronDownIcon } from "lucide-react"
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "babavoss/ui"
import type { AuditEvent, CallControl, CallControls, CallKind, CallRule, ConfigLayer } from "../sdk/contracts/index.ts"
import { resolveCallControl } from "../sdk/core/calls.ts"
import {
  CALL_KIND_LABEL,
  CONTROL_LABEL,
  editControls,
  groupHostCalls,
  ruleOf,
  type CallStats,
  type CallTarget,
} from "./host-calls.ts"

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_4.5rem_6.5rem_6.5rem] items-center gap-x-2"
const CAUSES: readonly (keyof CallRule)[] = ["agent", "person"]
const CAUSE_LABEL: Readonly<Record<keyof CallRule, string>> = { agent: "Agent", person: "You & system" }

function formatDuration(ms: number | null): string {
  if (ms === null) {
    return "—"
  }

  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`
}

function Figures({ stats }: { readonly stats: CallStats }) {
  return (
    <>
      <span
        className="text-right font-mono text-meta text-muted-foreground tabular-nums"
        title={stats.stopped > 0 ? `${stats.stopped} declined or off` : undefined}
      >
        {stats.count || "—"}
      </span>
      <span
        className={cn(
          "text-right font-mono text-meta tabular-nums",
          stats.failed > 0 ? "text-destructive" : "text-subtle-foreground",
        )}
      >
        {stats.failed || "—"}
      </span>
      <span className="text-right font-mono text-meta text-muted-foreground tabular-nums">
        {formatDuration(stats.typicalMs)}
      </span>
    </>
  )
}

export function HostCallsTable({
  events,
  controls,
  layer,
  layerControls,
  onChange,
}: {
  readonly events: readonly AuditEvent[]
  // What applies here, all layers merged.
  readonly controls: CallControls | undefined
  // The layer an edit is written to, and what it already holds.
  readonly layer: ConfigLayer
  readonly layerControls: CallControls | undefined
  readonly onChange: (next: CallControls) => void
}) {
  const groups = useMemo(() => groupHostCalls(events, controls), [events, controls])

  const control = (target: CallTarget, kind: CallKind | null, cause: keyof CallRule, name: string) => {
    const call = { ...("label" in target ? { label: target.label } : {}), ...(kind ? { kind } : {}) }
    const value = resolveCallControl(controls, call, cause)
    const isSet = ruleOf(controls, target)?.[cause] !== undefined
    const setHere = ruleOf(layerControls, target)?.[cause] !== undefined
    const apply = (next: CallControl | null) => onChange(editControls(layerControls, target, cause, next))

    return (
      <DropdownMenu key={cause}>
        <DropdownMenuTrigger asChild>
          <Button
            size="xs"
            variant="ghost"
            aria-label={`${name}, ${CAUSE_LABEL[cause]}: ${CONTROL_LABEL[value]}`}
            data-control={cause}
            className={cn("w-full justify-between font-normal", isSet ? "text-foreground" : "text-muted-foreground")}
          >
            {CONTROL_LABEL[value]}
            <ChevronDownIcon className="size-3 opacity-50" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={value} onValueChange={(next) => apply(next as CallControl)}>
            {(["auto", "ask", "off"] as const).map((option) => (
              <DropdownMenuRadioItem key={option} value={option}>
                {CONTROL_LABEL[option]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {setHere && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => apply(null)}>Reset {layer} value</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <section aria-label="Host calls" className="flex flex-col gap-2 overflow-x-auto">
      <div className={cn(COLUMNS, "min-w-xl text-badge text-subtle-foreground")}>
        <h2 className="text-meta font-normal text-muted-foreground">Host calls</h2>
        <span className="text-right">calls</span>
        <span className="text-right">failed</span>
        <span className="text-right">typical</span>
        {CAUSES.map((cause) => (
          <span key={cause} className="px-2">
            {CAUSE_LABEL[cause]}
          </span>
        ))}
      </div>
      <div className="flex min-w-xl flex-col">
        {groups.map((group) => {
          const { kind } = group
          const title = kind ? CALL_KIND_LABEL[kind] : "No kind"

          return (
            <div key={title} data-call-kind={kind ?? "none"} className="border-t border-border-subtle py-1">
              <div className={cn(COLUMNS, "h-7")}>
                <span className="truncate text-body font-medium text-foreground">{title}</span>
                <Figures stats={group} />
                {kind && CAUSES.map((cause) => control({ kind }, kind, cause, title))}
              </div>
              {group.rows.map((row) => (
                <div key={`${row.label ? "label" : "none"}:${row.name}`} data-call-label={row.label} className={cn(COLUMNS, "h-7")}>
                  <span
                    className={cn("truncate pl-4 text-body", row.label ? "text-foreground" : "text-muted-foreground")}
                    title={row.label ? undefined : kind ? `No label, so it follows ${title}` : "No label and no kind, so it always runs"}
                  >
                    {row.label ?? `${row.name} · unlabelled`}
                  </span>
                  <Figures stats={row} />
                  {row.label && CAUSES.map((cause) => control({ label: row.name }, kind, cause, row.name))}
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </section>
  )
}
