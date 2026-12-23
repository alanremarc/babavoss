// Where the value of one setting comes from, layer by layer, and moving or clearing it

import { type ReactNode, useState } from "react"
import { ArrowDownLeftIcon, RotateCcwIcon } from "lucide-react"
import { Button, cn, Popover, PopoverContent, PopoverTrigger } from "babavoss/ui"
import type { ConfigLayer } from "../../../sdk/contracts/index.ts"
import { layerLabel, layerShortTag, type SettingGroupId, type SettingGroupState } from "../../core/settings-layers.ts"

/** The layer the person edits, and what can be done to a setting across the layers. */
export interface LayerEditing {
  readonly activeLayer: ConfigLayer
  readonly onSelectLayer: (layer: ConfigLayer) => void
  readonly onResetLayerGroup: (layer: ConfigLayer, groupId: SettingGroupId) => void
  readonly onMoveToLayer: (from: ConfigLayer, to: ConfigLayer, groupId: SettingGroupId) => void
}

export function InheritancePopover({
  state,
  editing: { activeLayer, onSelectLayer, onResetLayerGroup, onMoveToLayer },
  trigger,
}: {
  readonly state: SettingGroupState
  readonly editing: LayerEditing
  readonly trigger: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const canMoveToHome = state.isSetInActive && activeLayer === "local"
  const canMoveToPerson =
    state.isSetInActive && (activeLayer === "local" || activeLayer === "home")
  const hasActions = Boolean(state.shadowedBy || state.isSetInActive)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-72 p-0">
        <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2">
          <span className="text-meta font-semibold text-muted-foreground">
            Inheritance · {state.group.label}
          </span>
        </div>

        <div className="flex flex-col py-1">
          {state.chain.map((step) => {
            const clickable = step.origin !== "default"
            const isCurrent = step.origin === activeLayer
            const rowContent = (
              <>
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      step.isEffective
                        ? "bg-primary"
                        : step.defined
                          ? "bg-subtle-foreground"
                          : "bg-border",
                    )}
                  />
                  <span
                    className={cn(
                      "truncate text-meta",
                      isCurrent ? "font-medium text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {layerShortTag(step.origin)}
                  </span>
                  {isCurrent && (
                    <span className="rounded-sm bg-muted px-1.5 py-0 font-mono text-badge text-subtle-foreground">
                      editing
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "shrink-0 text-meta tabular-nums",
                    step.isEffective
                      ? "font-medium text-foreground"
                      : step.isSuperseded
                        ? "text-subtle-foreground line-through"
                        : "text-subtle-foreground/60",
                  )}
                >
                  {step.summary}
                </span>
              </>
            )

            if (!clickable) {
              return (
                <div key={step.origin} className="flex items-center justify-between gap-2 px-3 py-1.5">
                  {rowContent}
                </div>
              )
            }

            return (
              <button
                key={step.origin}
                type="button"
                onClick={() => {
                  onSelectLayer(step.origin as ConfigLayer)
                  setOpen(false)
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors hover:bg-accent/70",
                  isCurrent && "bg-accent/40",
                )}
              >
                {rowContent}
              </button>
            )
          })}
        </div>

        {hasActions && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle bg-well/60 px-2.5 py-2">
            {state.shadowedBy && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 gap-1 text-meta"
                onClick={() => {
                  onResetLayerGroup(state.shadowedBy!.layer, state.group.id)
                  setOpen(false)
                }}
              >
                <RotateCcwIcon className="size-3" aria-hidden />
                <span>Clear {layerLabel(state.shadowedBy.layer)}</span>
              </Button>
            )}
            {canMoveToHome && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 gap-1 text-meta"
                onClick={() => {
                  onMoveToLayer("local", "home", state.group.id)
                  setOpen(false)
                }}
              >
                <ArrowDownLeftIcon className="size-3" aria-hidden />
                <span>Move to Home</span>
              </Button>
            )}
            {canMoveToPerson && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 gap-1 text-meta"
                onClick={() => {
                  onMoveToLayer(activeLayer, "person", state.group.id)
                  setOpen(false)
                }}
              >
                <ArrowDownLeftIcon className="size-3" aria-hidden />
                <span>Move to Person</span>
              </Button>
            )}
            {state.isSetInActive && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 gap-1 text-meta text-muted-foreground hover:text-foreground"
                onClick={() => {
                  onResetLayerGroup(activeLayer, state.group.id)
                  setOpen(false)
                }}
              >
                <RotateCcwIcon className="size-3" aria-hidden />
                <span>Reset to {layerLabel(state.parentSource)}</span>
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
