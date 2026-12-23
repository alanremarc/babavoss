// The layers settings are kept in: the one the person edits, its file, clearing it, and showing only what some layer sets

import type { ReactNode } from "react"
import { ChevronRightIcon, GitBranchIcon, LaptopIcon, RotateCcwIcon, UserIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { ConfigLayer, LayeredSettingsSnapshot } from "../../../sdk/contracts/index.ts"
import { countLayerGroups, LAYER_ORDER, shortenConfigPath } from "../../core/settings-layers.ts"

const LAYER_META: Readonly<
  Record<
    ConfigLayer,
    {
      readonly label: string
      readonly fallbackFile: string
      readonly role: string
      readonly icon: ReactNode
    }
  >
> = {
  person: {
    label: "Person",
    fallbackFile: "~/.babavoss/config/settings.json",
    role: "Global defaults across homes",
    icon: <UserIcon className="size-3 shrink-0" aria-hidden />,
  },
  home: {
    label: "Home",
    fallbackFile: ".baba/settings.json",
    role: "Git-tracked · shared with worktrees",
    icon: <GitBranchIcon className="size-3 shrink-0" aria-hidden />,
  },
  local: {
    label: "Local",
    fallbackFile: ".baba/settings.local.json",
    role: "Git-ignored · overrides on this machine",
    icon: <LaptopIcon className="size-3 shrink-0" aria-hidden />,
  },
}

function fileOf(settings: LayeredSettingsSnapshot | null, layer: ConfigLayer): string {
  return shortenConfigPath(settings?.files[layer], LAYER_META[layer].fallbackFile)
}

export function LayerBar({
  layeredSettings,
  activeLayer,
  anyModified,
  onlyModified,
  onSelectLayer,
  onResetLayer,
  onOnlyModified,
}: {
  readonly layeredSettings: LayeredSettingsSnapshot | null
  readonly activeLayer: ConfigLayer
  /** Some layer sets something. */
  readonly anyModified: boolean
  readonly onlyModified: boolean
  readonly onSelectLayer: (layer: ConfigLayer) => void
  readonly onResetLayer: () => void
  readonly onOnlyModified: (only: boolean) => void
}) {
  return (
    <div
      aria-label="Settings layer cascade"
      className="h-7 shrink-0 border-b border-border-subtle bg-background"
    >
      <div className="mx-auto flex h-full w-full max-w-2xl items-center justify-between gap-4 px-5">
        <div
          role="tablist"
          aria-label="Configuration inheritance layers"
          className="flex h-full items-center gap-1"
        >
          {LAYER_ORDER.map((layer, index) => {
            const meta = LAYER_META[layer]
            const count = countLayerGroups(layeredSettings, layer)
            const selected = activeLayer === layer

            return (
              <div key={layer} className="flex h-full items-center gap-1">
                {index > 0 && (
                  <ChevronRightIcon className="size-2.5 shrink-0 text-subtle-foreground/45" aria-hidden />
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-layer-tab={layer}
                  title={`${fileOf(layeredSettings, layer)} — ${meta.role}`}
                  onClick={() => onSelectLayer(layer)}
                  className={cn(
                    "relative inline-flex h-full cursor-pointer items-center gap-1.5 px-2 text-meta transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {meta.icon}
                  <span className="inline-grid">
                    <span className={cn("col-start-1 row-start-1", selected ? "font-medium" : "font-normal")}>
                      {meta.label}
                    </span>
                    <span aria-hidden className="invisible col-start-1 row-start-1 font-medium">
                      {meta.label}
                    </span>
                  </span>
                  {count > 0 && (
                    <span
                      className={cn(
                        "pointer-events-none absolute top-0.5 right-0 text-badge leading-none tabular-nums",
                        selected ? "text-muted-foreground" : "text-subtle-foreground",
                      )}
                    >
                      {count}
                    </span>
                  )}
                  {selected && (
                    <span
                      aria-hidden
                      className="absolute inset-x-1.5 -bottom-px h-[1.5px] rounded-full bg-foreground"
                    />
                  )}
                </button>
              </div>
            )
          })}
        </div>

        <div className="flex min-w-0 items-center gap-3">
          <span
            title={LAYER_META[activeLayer].role}
            className="hidden truncate font-mono text-badge text-subtle-foreground sm:inline"
          >
            {fileOf(layeredSettings, activeLayer)}
          </span>
          {countLayerGroups(layeredSettings, activeLayer) > 0 && (
            <button
              type="button"
              title={`Clear all overrides in ${LAYER_META[activeLayer].label}`}
              onClick={onResetLayer}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-meta text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcwIcon className="size-3" aria-hidden />
              <span>Reset</span>
            </button>
          )}
          {(anyModified || onlyModified) && (
            <button
              type="button"
              aria-pressed={onlyModified}
              onClick={() => onOnlyModified(!onlyModified)}
              className={cn(
                "inline-flex shrink-0 cursor-pointer items-center rounded-sm px-1.5 py-0.5 text-meta transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                onlyModified
                  ? "bg-primary/12 text-primary"
                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
              )}
            >
              <span className="inline-grid">
                <span className={cn("col-start-1 row-start-1", onlyModified ? "font-medium" : "font-normal")}>
                  Modified
                </span>
                <span aria-hidden className="invisible col-start-1 row-start-1 font-medium">
                  Modified
                </span>
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
