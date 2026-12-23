// One setting: its name, its control, and which layer its value comes from

import type { ReactNode } from "react"
import { PropertyRow } from "babavoss/ui"
import { layerLabel, type SettingGroupState } from "../../core/settings-layers.ts"
import { InheritancePopover, type LayerEditing } from "./inheritance-popover.tsx"

/** What the badge beside the name says. Null for a value no layer set. */
function badgeOf(state: SettingGroupState): { readonly title: string; readonly text: string; readonly className: string } | null {
  if (state.shadowedBy) {
    const { layer, summary } = state.shadowedBy

    return {
      title: `Overridden in ${layerLabel(layer)} (${summary})`,
      text: `→ ${layerLabel(layer)}`,
      className:
        "inline-flex h-5 shrink-0 cursor-pointer items-center rounded-sm px-1 text-badge leading-none font-medium text-info transition-colors hover:bg-info/10 outline-none focus-visible:ring-2 focus-visible:ring-ring",
    }
  }
  if (state.isSetInActive) {
    return {
      title: "Inspect inheritance or move to another layer",
      text: "override",
      className:
        "inline-flex h-5 shrink-0 cursor-pointer items-center rounded-sm px-1 text-badge leading-none font-medium text-primary/85 transition-colors hover:bg-primary/10 hover:text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring",
    }
  }
  if (state.sourceAtActive !== "default") {
    return {
      title: `Inherited from ${layerLabel(state.sourceAtActive)} — click to inspect`,
      text: `from ${layerLabel(state.sourceAtActive)}`,
      className:
        "inline-flex h-5 shrink-0 cursor-pointer items-center rounded-sm px-1 text-badge leading-none text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
    }
  }

  return null
}

export function SettingRow({
  label,
  note,
  state,
  editing,
  children,
}: {
  readonly label: string
  readonly note: ReactNode
  readonly state: SettingGroupState
  readonly editing: LayerEditing
  readonly children: ReactNode
}) {
  const badge = badgeOf(state)

  return (
    <PropertyRow
      layout="sheet"
      label={label}
      note={note}
      badge={
        badge && (
          <InheritancePopover
            state={state}
            editing={editing}
            trigger={
              <button type="button" title={badge.title} className={badge.className}>
                {badge.text}
              </button>
            }
          />
        )
      }
      state={state.isSetInActive ? "overridden" : state.sourceAtActive !== "default" ? "inherited" : "default"}
      dimmed={state.shadowedBy !== null}
      onReset={state.isSetInActive ? () => editing.onResetLayerGroup(editing.activeLayer, state.group.id) : undefined}
      resetLabel={`Reset ${label} to ${layerLabel(state.parentSource)} (${state.parentSummary})`}
    >
      {children}
    </PropertyRow>
  )
}
