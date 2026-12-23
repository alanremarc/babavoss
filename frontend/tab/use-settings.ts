// The settings this tab shows: a change shows at once, is saved in its layer, and is not overwritten by news from before it

import { useCallback, useRef, useState } from "react"
import type { ConfigLayer, LayeredSettingsSnapshot, StudioBootstrap, StudioSettings, StudioSettingsPatch } from "../../sdk/contracts/index.ts"
import { shownPatch } from "../core/settings-layers.ts"
import type { VossApi } from "../voss/connection.ts"
import * as requests from "../voss/requests.ts"

export function useSettings({ bootstrap, slug, api }: { readonly bootstrap: StudioBootstrap; readonly slug: string; readonly api: VossApi }) {
  const [settings, setSettings] = useState<StudioSettings>(
    () => bootstrap.initial.layeredSettings?.effective ?? bootstrap.settings,
  )
  const [layeredSettings, setLayeredSettings] = useState<LayeredSettingsSnapshot | null>(
    () => bootstrap.initial.layeredSettings ?? null,
  )
  const layeredRef = useRef(layeredSettings)
  layeredRef.current = layeredSettings
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const editingUntilRef = useRef(0)
  const editSeqRef = useRef(0)

  /** The person changes a setting now, so what the voss reports may be older than what shows. */
  const isEditing = useCallback((): boolean => Date.now() < editingUntilRef.current, [])

  const receiveSettings = useCallback(
    (next: LayeredSettingsSnapshot) => {
      setLayeredSettings(next)
      if (!isEditing()) {
        setSettings(next.effective)
      }
    },
    [isEditing],
  )

  const previewSettings = useCallback(
    (patch: StudioSettingsPatch) => {
      editSeqRef.current += 1
      editingUntilRef.current = Date.now() + 450
      setSettings((cur) => ({ ...cur, ...patch }))
      clearTimeout(previewTimerRef.current)
      previewTimerRef.current = setTimeout(() => {
        editingUntilRef.current = Date.now() + 450
        void requests.previewSettings(api, slug, patch).catch(() => {})
      }, 40)
    },
    [api, slug],
  )

  const updateSettings = useCallback(
    async (
      patch: StudioSettingsPatch,
      { layer = "person", resetKeys }: { readonly layer?: ConfigLayer; readonly resetKeys?: readonly string[] } = {},
    ) => {
      clearTimeout(previewTimerRef.current)
      const seq = editSeqRef.current + 1
      editSeqRef.current = seq
      editingUntilRef.current = Date.now() + 500
      const shown = shownPatch(layeredRef.current, layer, patch)
      if (Object.keys(shown).length > 0) {
        setSettings((cur) => ({ ...cur, ...shown }))
      }
      const saved = await requests.saveSettings(api, slug, layer, patch, resetKeys)
      if (editSeqRef.current === seq && saved?.effective) {
        setLayeredSettings(saved)
        setSettings(saved.effective)
      }
    },
    [api, slug],
  )

  return { settings, layeredSettings, isEditing, receiveSettings, previewSettings, updateSettings }
}
