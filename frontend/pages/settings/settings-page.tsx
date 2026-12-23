// The settings of Studio: what each layer sets, on top of the ones under it, and the status of the voss

import { useMemo, useState, type ReactNode } from "react"
import {
  CircleSlashIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightIcon,
  SparklesIcon,
  SunIcon,
} from "lucide-react"
import { Button, matchCuratedTheme, PropertyRow, Segmented, type SegmentedOption, Switch } from "babavoss/ui"
import type { AppearanceMode, ConfigLayer, MotionPref, RailSide, StudioSettingsPatch } from "../../../sdk/contracts/index.ts"
import {
  extractGroupPatch,
  inspectSettingGroup,
  layerShortTag,
  resolveSettingsAtLayer,
  type SettingGroupId,
  type SettingGroupState,
} from "../../core/settings-layers.ts"
import { useStudio } from "../../tab/context.ts"
import type { LayerEditing } from "./inheritance-popover.tsx"
import { LayerBar } from "./layer-bar.tsx"
import { ScaleStepper } from "./scale-stepper.tsx"
import { SettingRow } from "./setting-row.tsx"
import { ThemePicker } from "./theme-picker.tsx"
import { VossStatus } from "./voss-status.tsx"

const MODE_OPTIONS: readonly SegmentedOption<AppearanceMode>[] = [
  { value: "light", label: "Light", icon: <SunIcon aria-hidden /> },
  { value: "dark", label: "Dark", icon: <MoonIcon aria-hidden /> },
  { value: "system", label: "System", icon: <MonitorIcon aria-hidden /> },
]

const SIDE_OPTIONS: readonly SegmentedOption<RailSide>[] = [
  { value: "left", label: "Left", icon: <PanelLeftIcon aria-hidden /> },
  { value: "right", label: "Right", icon: <PanelRightIcon aria-hidden /> },
]

const MOTION_OPTIONS: readonly SegmentedOption<MotionPref>[] = [
  { value: "full", label: "Full", icon: <SparklesIcon aria-hidden /> },
  { value: "reduced", label: "Reduced", icon: <CircleSlashIcon aria-hidden /> },
]

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1" aria-label={title}>
      <h2 className="pb-1 text-meta font-semibold text-muted-foreground">{title}</h2>
      <div className="flex flex-col gap-1">{children}</div>
    </section>
  )
}

/** `layer` is the one it opens on: the settings of the voss are the person's. */
export function SettingsPage({ layer }: { readonly layer: ConfigLayer }) {
  const { settings, layeredSettings, resolvedDark, previewSettings, updateSettings, notify } = useStudio()
  const [activeLayer, setActiveLayer] = useState(layer)
  const [onlyModified, setOnlyModified] = useState(false)

  // A layer shows and edits its own values, not those that a layer above it puts in their place.
  const layerSettings = useMemo(
    () => resolveSettingsAtLayer(layeredSettings, activeLayer, settings),
    [layeredSettings, activeLayer, settings],
  )

  const states = useMemo(
    () => ({
      mode: inspectSettingGroup(layeredSettings, "mode", activeLayer),
      theme: inspectSettingGroup(layeredSettings, "theme", activeLayer),
      scale: inspectSettingGroup(layeredSettings, "scale", activeLayer),
      side: inspectSettingGroup(layeredSettings, "side", activeLayer),
      motion: inspectSettingGroup(layeredSettings, "motion", activeLayer),
      bar: inspectSettingGroup(layeredSettings, "bar", activeLayer),
    }),
    [layeredSettings, activeLayer],
  )

  const commit = (patch: StudioSettingsPatch) => {
    void updateSettings(patch, { layer: activeLayer })
  }

  const previewIfLive = (groupState: SettingGroupState, patch: StudioSettingsPatch) => {
    if (!groupState.shadowedBy) {
      previewSettings(patch)
    }
  }

  const resetGroupInLayer = (layer: ConfigLayer, groupId: SettingGroupId) => {
    const keys = states[groupId].group.keys
    void updateSettings({}, { layer, resetKeys: keys })
  }

  const moveGroupBetweenLayers = async (from: ConfigLayer, to: ConfigLayer, groupId: SettingGroupId) => {
    const patch = extractGroupPatch(layeredSettings, from, groupId)
    if (Object.keys(patch).length === 0) {
      return
    }
    const keys = states[groupId].group.keys
    await updateSettings(patch, { layer: to })
    await updateSettings({}, { layer: from, resetKeys: keys })
    notify(`Moved ${states[groupId].group.label} to ${layerShortTag(to)}`)
  }

  const matchedTheme = matchCuratedTheme(layerSettings.theme, layerSettings.hue, layerSettings.tint, layerSettings.vivid)

  const visible = (groupState: SettingGroupState) => !onlyModified || groupState.hasAnyOverride
  const showAppearanceSection = visible(states.mode) || visible(states.theme)
  const showInterfaceSection = visible(states.scale) || visible(states.side) || visible(states.motion) || visible(states.bar)
  const anyVisible = showAppearanceSection || showInterfaceSection

  const editing: LayerEditing = {
    activeLayer,
    onSelectLayer: setActiveLayer,
    onResetLayerGroup: resetGroupInLayer,
    onMoveToLayer: (from, to, groupId) => void moveGroupBetweenLayers(from, to, groupId),
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <LayerBar
        layeredSettings={layeredSettings}
        activeLayer={activeLayer}
        anyModified={Object.values(states).some((s) => s.hasAnyOverride)}
        onlyModified={onlyModified}
        onSelectLayer={setActiveLayer}
        onResetLayer={() => void updateSettings({}, { layer: activeLayer, resetKeys: [] })}
        onOnlyModified={setOnlyModified}
      />

      <div data-page="settings" className="stable-gutter min-h-0 flex-1 overflow-y-auto">
        <div className="@container mx-auto flex max-w-2xl flex-col gap-8 px-5 py-6 text-body">
          {onlyModified && !anyVisible ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-border/80 px-4 py-5 text-meta text-muted-foreground">
              <span>
                {activeLayer === "person"
                  ? "No overrides on person-scoped settings yet."
                  : "No overrides in any layer yet — every setting is using built-in defaults."}
              </span>
              <Button type="button" size="xs" variant="outline" onClick={() => setOnlyModified(false)}>
                Show all settings
              </Button>
            </div>
          ) : (
            <>
              {showAppearanceSection && (
                <Section title="Appearance">
                  {visible(states.mode) && (
                    <SettingRow
                      label="Mode"
                      note="Light, dark, or as the system is"
                      state={states.mode}
                      editing={editing}
                    >
                      <Segmented
                        label="Mode"
                        value={layerSettings.mode}
                        options={MODE_OPTIONS}
                        onChange={(mode) => commit({ mode })}
                      />
                    </SettingRow>
                  )}

                  {visible(states.theme) && (
                    <SettingRow
                      label="Theme"
                      note={
                        <span className="tabular-nums">
                          {matchedTheme ? matchedTheme.label : `Custom · ${Math.round(layerSettings.hue)}°`}
                        </span>
                      }
                      state={states.theme}
                      editing={editing}
                    >
                      <ThemePicker
                        settings={layerSettings}
                        dark={resolvedDark}
                        onPreview={(patch) => previewIfLive(states.theme, patch)}
                        onCommit={commit}
                      />
                    </SettingRow>
                  )}
                </Section>
              )}

              {showInterfaceSection && (
                <Section title="Interface">
                  {visible(states.scale) && (
                    <SettingRow
                      label="Text size"
                      note="Scale Studio and its babas"
                      state={states.scale}
                      editing={editing}
                    >
                      <ScaleStepper
                        value={layerSettings.scale}
                        onPreview={(next) => previewIfLive(states.scale, { scale: next })}
                        onCommit={(next) => commit({ scale: next })}
                      />
                    </SettingRow>
                  )}

                  {visible(states.side) && (
                    <SettingRow
                      label="Side"
                      note="Where a baba's sidebar stands"
                      state={states.side}
                      editing={editing}
                    >
                      <Segmented
                        label="Side"
                        value={layerSettings.side}
                        options={SIDE_OPTIONS}
                        onChange={(side) => commit({ side })}
                      />
                    </SettingRow>
                  )}

                  {visible(states.motion) && (
                    <SettingRow
                      label="Motion"
                      note="Animations and transitions"
                      state={states.motion}
                      editing={editing}
                    >
                      <Segmented
                        label="Motion"
                        value={layerSettings.motion}
                        options={MOTION_OPTIONS}
                        onChange={(motion) => commit({ motion })}
                      />
                    </SettingRow>
                  )}

                  {visible(states.bar) && (
                    <SettingRow
                      label="Show the bar"
                      note="The mark of the baba in view, at the bottom left. Ctrl K or ⌘ K opens the palette without it"
                      state={states.bar}
                      editing={editing}
                    >
                      <Switch aria-label="Show the bar" checked={layerSettings.bar} onCheckedChange={(bar) => commit({ bar })} />
                    </SettingRow>
                  )}
                </Section>
              )}

              {!onlyModified && (
                <Section title="Voss">
                  <PropertyRow
                    layout="sheet"
                    label="Status"
                    note="The voss of this computer: whether it starts by itself, and how it runs now"
                  >
                    <VossStatus />
                  </PropertyRow>
                </Section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
