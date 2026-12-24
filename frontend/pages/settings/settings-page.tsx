// The settings of Studio, and the status of the voss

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
import type { AppearanceMode, MotionPref, RailSide, StudioSettingsPatch } from "../../../sdk/contracts/index.ts"
import { inspectSettingGroup, type SettingGroupState, shortenConfigPath } from "../../core/setting-groups.ts"
import { useStudio } from "../../tab/context.ts"
import { ScaleStepper } from "./scale-stepper.tsx"
import { SettingRow } from "./setting-row.tsx"
import { SettingsBar } from "./settings-bar.tsx"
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

export function SettingsPage() {
  const { settings, settingsSnapshot, resolvedDark, previewSettings, updateSettings } = useStudio()
  const [onlySet, setOnlySet] = useState(false)

  const states = useMemo(
    () => ({
      mode: inspectSettingGroup(settingsSnapshot, "mode"),
      theme: inspectSettingGroup(settingsSnapshot, "theme"),
      scale: inspectSettingGroup(settingsSnapshot, "scale"),
      side: inspectSettingGroup(settingsSnapshot, "side"),
      motion: inspectSettingGroup(settingsSnapshot, "motion"),
      bar: inspectSettingGroup(settingsSnapshot, "bar"),
    }),
    [settingsSnapshot],
  )

  const commit = (patch: StudioSettingsPatch) => {
    void updateSettings(patch)
  }

  const resetGroup = (groupState: SettingGroupState) => {
    void updateSettings({}, groupState.keys)
  }

  const matchedTheme = matchCuratedTheme(settings.theme, settings.hue, settings.tint, settings.vivid)

  const visible = (groupState: SettingGroupState) => !onlySet || groupState.isSet
  const showAppearanceSection = visible(states.mode) || visible(states.theme)
  const showInterfaceSection = visible(states.scale) || visible(states.side) || visible(states.motion) || visible(states.bar)
  const anyVisible = showAppearanceSection || showInterfaceSection

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <SettingsBar
        file={settingsSnapshot ? shortenConfigPath(settingsSnapshot.file) : ""}
        anySet={Object.values(states).some((s) => s.isSet)}
        onlySet={onlySet}
        onReset={() => void updateSettings({}, [])}
        onOnlySet={setOnlySet}
      />

      <div data-page="settings" className="stable-gutter min-h-0 flex-1 overflow-y-auto">
        <div className="@container mx-auto flex max-w-2xl flex-col gap-8 px-5 py-6 text-body">
          {onlySet && !anyVisible ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-border/80 px-4 py-5 text-meta text-muted-foreground">
              <span>Nothing is set yet: every setting has its default.</span>
              <Button type="button" size="xs" variant="outline" onClick={() => setOnlySet(false)}>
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
                      onReset={resetGroup}
                    >
                      <Segmented
                        label="Mode"
                        value={settings.mode}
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
                          {matchedTheme ? matchedTheme.label : `Custom · ${Math.round(settings.hue)}°`}
                        </span>
                      }
                      state={states.theme}
                      onReset={resetGroup}
                    >
                      <ThemePicker
                        settings={settings}
                        dark={resolvedDark}
                        onPreview={(patch) => previewSettings(patch)}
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
                      onReset={resetGroup}
                    >
                      <ScaleStepper
                        value={settings.scale}
                        onPreview={(next) => previewSettings({ scale: next })}
                        onCommit={(next) => commit({ scale: next })}
                      />
                    </SettingRow>
                  )}

                  {visible(states.side) && (
                    <SettingRow
                      label="Side"
                      note="Where a baba's sidebar stands"
                      state={states.side}
                      onReset={resetGroup}
                    >
                      <Segmented
                        label="Side"
                        value={settings.side}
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
                      onReset={resetGroup}
                    >
                      <Segmented
                        label="Motion"
                        value={settings.motion}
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
                      onReset={resetGroup}
                    >
                      <Switch aria-label="Show the bar" checked={settings.bar} onCheckedChange={(bar) => commit({ bar })} />
                    </SettingRow>
                  )}
                </Section>
              )}

              {!onlySet && (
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
