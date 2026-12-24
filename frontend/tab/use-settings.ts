// The settings this tab shows: a change shows at once, is saved, and is not overwritten by news from before it

import { useCallback, useRef, useState } from "react"
import type { SettingsSnapshot, StudioBootstrap, StudioSettingKey, StudioSettings, StudioSettingsPatch } from "../../sdk/contracts/index.ts"
import type { VossApi } from "../voss/connection.ts"
import * as requests from "../voss/requests.ts"

export function useSettings({ bootstrap, api }: { readonly bootstrap: StudioBootstrap; readonly api: VossApi }) {
  const [settings, setSettings] = useState<StudioSettings>(bootstrap.settings)
  const [settingsSnapshot, setSettingsSnapshot] = useState<SettingsSnapshot | null>(bootstrap.initial.settings ?? null)
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const editingUntilRef = useRef(0)
  const editSeqRef = useRef(0)

  /** The person changes a setting now, so what the voss reports may be older than what shows. */
  const isEditing = useCallback((): boolean => Date.now() < editingUntilRef.current, [])

  const receiveSettings = useCallback(
    (next: SettingsSnapshot) => {
      setSettingsSnapshot(next)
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
        void requests.previewSettings(api, patch).catch(() => {})
      }, 40)
    },
    [api],
  )

  const updateSettings = useCallback(
    async (patch: StudioSettingsPatch, resetKeys?: readonly StudioSettingKey[]) => {
      clearTimeout(previewTimerRef.current)
      const seq = editSeqRef.current + 1
      editSeqRef.current = seq
      editingUntilRef.current = Date.now() + 500
      if (Object.keys(patch).length > 0) {
        setSettings((cur) => ({ ...cur, ...patch }))
      }
      const saved = await requests.saveSettings(api, patch, resetKeys)
      if (editSeqRef.current === seq && saved?.effective) {
        setSettingsSnapshot(saved)
        setSettings(saved.effective)
      }
    },
    [api],
  )

  return { settings, settingsSnapshot, isEditing, receiveSettings, previewSettings, updateSettings }
}
