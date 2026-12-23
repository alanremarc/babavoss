// The choice of a theme: the curated ones as swatches, and one of the person's own

import { cn, CURATED_THEMES, matchCuratedTheme, Popover, PopoverContent, PopoverTrigger, type Theme } from "babavoss/ui"
import type { StudioSettings, StudioSettingsPatch } from "../../../sdk/contracts/index.ts"
import { HUE_STOPS, swatchBackground } from "../../core/appearance-choices.ts"
import { ColorPad } from "./color-pad.tsx"

export function ThemePicker({
  settings,
  dark,
  onPreview,
  onCommit,
}: {
  readonly settings: StudioSettings
  readonly dark: boolean
  readonly onPreview: (patch: StudioSettingsPatch) => void
  readonly onCommit: (patch: StudioSettingsPatch) => void
}) {
  const { theme: name, hue, tint, vivid } = settings
  const matched = matchCuratedTheme(name, hue, tint, vivid)
  const isCustom = name === "dynamic" && !matched
  const custom: Theme = name === "dynamic" ? { hue, tint, vivid } : { hue: hue || 265, tint: tint || 24, vivid: vivid || 68 }

  return (
    <div role="radiogroup" aria-label="Theme" className="flex flex-wrap items-center gap-1.5">
      {CURATED_THEMES.map((preset) => {
        const selected = matched?.id === preset.id
        const bg = swatchBackground(preset, dark)

        return (
          <button
            key={preset.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={preset.label}
            title={preset.label}
            data-theme-swatch={preset.id}
            style={{ background: bg }}
            onClick={() =>
              onCommit({
                theme: preset.storageTheme,
                hue: preset.theme.hue,
                tint: preset.theme.tint,
                vivid: preset.theme.vivid,
              })
            }
            className={cn(
              "size-4.5 cursor-pointer rounded-full transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              selected
                ? "scale-105 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                : "ring-1 ring-foreground/15 ring-inset hover:scale-110",
            )}
          />
        )
      })}

      <span aria-hidden className="mx-0.5 h-3.5 w-px bg-border" />

      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Custom theme"
            title="Custom hue, vividness & wash"
            data-theme-swatch="custom"
            style={{ backgroundImage: `conic-gradient(${HUE_STOPS})` }}
            className={cn(
              "size-4.5 cursor-pointer rounded-full transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              isCustom
                ? "scale-105 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                : "ring-1 ring-foreground/15 ring-inset hover:scale-110",
            )}
          />
        </PopoverTrigger>
        <PopoverContent align="end" sideOffset={8} className="w-72 gap-2.5 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-meta font-medium text-foreground">Custom theme</span>
            <span className="text-badge text-subtle-foreground tabular-nums">
              Hue {Math.round(custom.hue)}° · Vivid {Math.round(custom.vivid)}%
            </span>
          </div>
          <ColorPad
            value={custom}
            dark={dark}
            onPreview={(theme) => onPreview({ theme: "dynamic", ...theme })}
            onCommit={(theme) => onCommit({ theme: "dynamic", ...theme })}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
