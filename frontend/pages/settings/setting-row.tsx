// One setting: its name, its control, and the way back to its default once the person set it

import type { ReactNode } from "react"
import { PropertyRow } from "babavoss/ui"
import type { SettingGroupState } from "../../core/setting-groups.ts"

export function SettingRow({
  label,
  note,
  state,
  onReset,
  children,
}: {
  readonly label: string
  readonly note: ReactNode
  readonly state: SettingGroupState
  readonly onReset: (state: SettingGroupState) => void
  readonly children: ReactNode
}) {
  return (
    <PropertyRow
      layout="sheet"
      label={label}
      note={note}
      state={state.isSet ? "overridden" : "default"}
      onReset={state.isSet ? () => onReset(state) : undefined}
      resetLabel={`Reset ${label} to its default (${state.defaultSummary})`}
    >
      {children}
    </PropertyRow>
  )
}
