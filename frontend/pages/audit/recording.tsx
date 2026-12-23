// What the audit records and when it calls something trouble, per settings layer

import { GitBranchIcon, LaptopIcon, RotateCcwIcon, SlidersHorizontalIcon } from "lucide-react"
import { Button, Input, Popover, PopoverContent, PopoverTrigger, Segmented, Switch } from "babavoss/ui"
import type { AuditSettingsPatch, ConfigLayer, DiagnosticThresholds, LayeredAuditSettings } from "../../../sdk/contracts/index.ts"

export type AuditConfigPatch = AuditSettingsPatch & { readonly reset?: boolean }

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
  isHome,
  activeLayer,
  editLayer,
  saving,
  onEditLayer,
  onPatch,
}: {
  readonly cfg: LayeredAuditSettings
  readonly isHome: boolean
  readonly activeLayer: ConfigLayer
  readonly editLayer: "home" | "local"
  readonly saving: boolean
  readonly onEditLayer: (layer: "home" | "local") => void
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
        <Button size="icon-xs" variant="ghost" tip="Recording and limits">
          <SlidersHorizontalIcon className="size-3.5" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 p-3">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-meta font-semibold text-foreground">Recording</span>
            <div className="flex items-center gap-1">
              {isHome && (
                <Segmented
                  label="Layer the change is written to"
                  size="xs"
                  value={editLayer}
                  options={[
                    { value: "local", label: "Local", icon: <LaptopIcon aria-hidden /> },
                    { value: "home", label: "Home", icon: <GitBranchIcon aria-hidden /> },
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
              <span className="text-meta font-medium text-foreground">Record what happens</span>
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
