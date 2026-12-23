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
import type { AuditEvent, CallControl, CallControls, CallKind, CallRule, ConfigLayer } from "../../../sdk/contracts/index.ts"
import { resolveCallControl } from "../../../sdk/core/calls.ts"
import { formatMs } from "../../core/figures.ts"
import {
  CALL_KIND_LABEL,
  CONTROL_LABEL,
  editControls,
  groupHostCalls,
  ruleOf,
  type CallStats,
  type CallTarget,
} from "../../core/host-calls.ts"

/** A narrow page keeps the count and the controls. */
const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_2rem_5.5rem_5.5rem] items-center gap-x-2 px-2 sm:grid-cols-[minmax(0,1fr)_3rem_3rem_4rem_6.5rem_6.5rem]"
const CAUSES: readonly (keyof CallRule)[] = ["agent", "person"]
const CAUSE_LABEL: Readonly<Record<keyof CallRule, string>> = { agent: "Agent", person: "You & baba" }

function formatDuration(ms: number | null): string {
  return ms === null ? "—" : formatMs(ms)
}

function Figures({ stats }: { readonly stats: CallStats }) {
  return (
    <>
      <span
        className="text-right text-meta text-muted-foreground tabular-nums"
        title={stats.stopped > 0 ? `${stats.stopped} declined or off` : undefined}
      >
        {stats.count || "—"}
      </span>
      <span
        className={cn(
          "text-right text-meta tabular-nums max-sm:hidden",
          stats.failed > 0 ? "text-destructive" : "text-subtle-foreground",
        )}
      >
        {stats.failed || "—"}
      </span>
      <span className="text-right text-meta text-muted-foreground tabular-nums max-sm:hidden">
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
  /** What applies here, all layers merged. */
  readonly controls: CallControls | undefined
  /** The layer an edit is written to, and what it already holds. */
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
    <section aria-label="Host calls" className="flex flex-col">
      <div className={cn(COLUMNS, "h-7 text-meta text-subtle-foreground")}>
        <h2 className="font-semibold text-muted-foreground">Host calls</h2>
        <span className="text-right">Calls</span>
        <span className="text-right max-sm:hidden">Failed</span>
        <span className="text-right max-sm:hidden">Typical</span>
        {CAUSES.map((cause) => (
          <span key={cause} className="px-2">
            {CAUSE_LABEL[cause]}
          </span>
        ))}
      </div>
      <div className="flex flex-col">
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
