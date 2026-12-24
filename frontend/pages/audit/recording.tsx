// What the audit records and when it calls something trouble

import { RotateCcwIcon, SlidersHorizontalIcon } from "lucide-react"
import { Button, Input, Popover, PopoverContent, PopoverTrigger, Switch } from "babavoss/ui"
import type { ApiAuditSettingsPatchRequest, AuditSettingsSnapshot, DiagnosticThresholds } from "../../../sdk/contracts/index.ts"

const THRESHOLD_FIELDS: ReadonlyArray<{
  readonly key: keyof DiagnosticThresholds
  readonly label: string
  readonly unit: string
}> = [
  { key: "maxViewBytes", label: "Large view", unit: "bytes" },
  { key: "slowViewMs", label: "Slow view", unit: "ms" },
  { key: "slowActMs", label: "Slow action", unit: "ms" },
  { key: "refusalLoopCount", label: "Repeated refusals", unit: "×" },
  { key: "conflictChurnCount", label: "Repeated conflicts", unit: "×" },
]

export function AuditSettings({
  cfg,
  saving,
  onPatch,
}: {
  readonly cfg: AuditSettingsSnapshot
  readonly saving: boolean
  readonly onPatch: (patch: ApiAuditSettingsPatchRequest) => void
}) {
  const isAnySet = cfg.set.enabled !== undefined || Object.keys(cfg.set.thresholds ?? {}).length > 0

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="icon-xs" variant="ghost" tip="Recording and limits">
          <SlidersHorizontalIcon className="size-3.5" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 p-3">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-meta font-semibold text-foreground">Recording</span>
            {isAnySet && (
              <Button size="icon-xs" variant="ghost" tip="Reset" disabled={saving} onClick={() => onPatch({ reset: true })}>
                <RotateCcwIcon className="size-3" aria-hidden />
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-y border-border-subtle py-2">
            <span className="text-meta font-medium text-foreground">Record what happens</span>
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
                  <span className="text-badge text-muted-foreground">{field.label}</span>
                  <div className="flex items-center gap-1">
                    <Input
                      type="number"
                      min={1}
                      defaultValue={current}
                      key={`${field.key}:${current}`}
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
