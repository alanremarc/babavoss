// Registered 3-layer Settings component for the Explorer skill (`User > Workspace > Local`)

import { useState } from "react"
import {
  Input,
  SkillSettingRow,
  SkillSettingsSheet,
  Switch,
  useSkillSettings,
} from "babavoss/ui"
import type { ConfigLayer } from "babavoss/contracts"

export const EXPLORER_SETTINGS_DEFAULTS = {
  defaultBase: "main",
  expandTrace: false,
  readerLineNumbers: true,
  compactExcerpts: false,
} as const

export type ExplorerSettingsValues = {
  defaultBase: string
  expandTrace: boolean
  readerLineNumbers: boolean
  compactExcerpts: boolean
}

export function ExplorerSettings() {
  const { snapshot, isProjectScoped, patch, reset } = useSkillSettings<ExplorerSettingsValues>({
    ...EXPLORER_SETTINGS_DEFAULTS,
  })
  const [activeLayer, setActiveLayer] = useState<ConfigLayer>(isProjectScoped ? "local" : "user")

  const commit = (layer: ConfigLayer, values: Partial<ExplorerSettingsValues>) => {
    void patch(layer, values)
  }

  return (
    <SkillSettingsSheet
      title="Explorer settings"
      description="Configure defaults shared across Explorer tabs. Changes sync live to open tabs."
      snapshot={snapshot}
      defaults={EXPLORER_SETTINGS_DEFAULTS}
      activeLayer={activeLayer}
      onActiveLayerChange={setActiveLayer}
      onReset={async (layer, keys) => {
        await reset(layer, keys as readonly (keyof ExplorerSettingsValues)[] | undefined)
      }}
    >
      <SkillSettingRow
        settingKey="defaultBase"
        label="Default base branch"
        description="Git ref used when reading changes from the Change view."
      >
        {(value, layer) => {
          const text = typeof value === "string" ? value : EXPLORER_SETTINGS_DEFAULTS.defaultBase

          return (
            <Input
              key={`${layer}:${text}`}
              defaultValue={text}
              onBlur={(e) => {
                const next = e.target.value.trim()
                if (next && next !== text) {
                  commit(layer, { defaultBase: next })
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur()
                }
              }}
              placeholder="main"
              className="h-7 w-40 font-mono text-meta"
            />
          )
        }}
      </SkillSettingRow>

      <SkillSettingRow
        settingKey="expandTrace"
        label="Expand trace by default"
        description="Open exploration command traces automatically when viewing Journal."
      >
        {(value, layer) => (
          <Switch
            checked={Boolean(value)}
            onCheckedChange={(checked) => commit(layer, { expandTrace: checked })}
          />
        )}
      </SkillSettingRow>

      <SkillSettingRow
        settingKey="readerLineNumbers"
        label="Show reader line numbers"
        description="Display clickable line number gutters inside the Reader file view."
      >
        {(value, layer) => (
          <Switch
            checked={Boolean(value)}
            onCheckedChange={(checked) => commit(layer, { readerLineNumbers: checked })}
          />
        )}
      </SkillSettingRow>

      <SkillSettingRow
        settingKey="compactExcerpts"
        label="Compact kept excerpts"
        description="Tighten vertical spacing around kept code excerpts in Journal."
      >
        {(value, layer) => (
          <Switch
            checked={Boolean(value)}
            onCheckedChange={(checked) => commit(layer, { compactExcerpts: checked })}
          />
        )}
      </SkillSettingRow>
    </SkillSettingsSheet>
  )
}
