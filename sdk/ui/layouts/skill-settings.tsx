// Reusable 3-layer Skill Settings sheet and provenance-aware row primitives matching Studio Settings

import { createContext, useContext, useMemo, useState, type ReactNode } from "react"
import { ChevronRightIcon, GitBranchIcon, LaptopIcon, RotateCcwIcon, SlidersHorizontalIcon, UserIcon } from "lucide-react"
import type { ConfigLayer, LayeredSkillSettingsSnapshot } from "../../contracts/index.ts"
import { cn } from "../cn.ts"
import { PropertyRow, type PropertyState } from "../components/property-row.tsx"

const LAYER_ORDER: readonly ConfigLayer[] = ["user", "project", "local"]

const LAYER_LABELS: Readonly<Record<ConfigLayer, string>> = {
  user: "User",
  project: "Workspace",
  local: "Local",
}

const LAYER_NOTES: Readonly<Record<ConfigLayer, string>> = {
  user: "~/.babavoss/config/settings.json · Personal defaults across workspaces",
  project: ".baba/settings.json · Git-tracked · shared with worktrees",
  local: ".baba/settings.local.json · Git-ignored · overrides here",
}

function layerIcon(layer: ConfigLayer): ReactNode {
  if (layer === "user") {
    return <UserIcon className="size-3 shrink-0" aria-hidden />
  }
  if (layer === "project") {
    return <GitBranchIcon className="size-3 shrink-0" aria-hidden />
  }

  return <LaptopIcon className="size-3 shrink-0" aria-hidden />
}

interface SkillSettingsCtxValue {
  readonly activeLayer: ConfigLayer
  readonly isProjectScoped: boolean
  readonly snapshot: LayeredSkillSettingsSnapshot | null
  readonly defaults: Readonly<Record<string, unknown>>
  readonly onlyModified: boolean
  readonly onResetKey: (layer: ConfigLayer, key: string) => void
  readonly onSelectLayer: (layer: ConfigLayer) => void
}

const SkillSettingsContext = createContext<SkillSettingsCtxValue | null>(null)

function layerMapOf(snap: LayeredSkillSettingsSnapshot | null, layer: ConfigLayer): Readonly<Record<string, unknown>> {
  if (!snap) {
    return {}
  }
  if (layer === "user") {
    return snap.layers.user
  }
  if (layer === "project") {
    return snap.layers.project ?? {}
  }

  return snap.layers.local ?? {}
}

function valueAtLayer(
  snap: LayeredSkillSettingsSnapshot | null,
  defaults: Readonly<Record<string, unknown>>,
  key: string,
  layer: ConfigLayer,
): { readonly value: unknown; readonly origin: "default" | ConfigLayer } {
  let value = defaults[key]
  let origin: "default" | ConfigLayer = "default"
  for (const tier of LAYER_ORDER) {
    const raw = layerMapOf(snap, tier)[key]
    if (raw !== undefined && raw !== null) {
      value = raw
      origin = tier
    }
    if (tier === layer) {
      break
    }
  }

  return { value, origin }
}

function shadowedByLayer(
  snap: LayeredSkillSettingsSnapshot | null,
  key: string,
  layer: ConfigLayer,
): ConfigLayer | undefined {
  const start = LAYER_ORDER.indexOf(layer)
  let found: ConfigLayer | undefined
  for (let i = start + 1; i < LAYER_ORDER.length; i += 1) {
    const tier = LAYER_ORDER[i]!
    const raw = layerMapOf(snap, tier)[key]
    if (raw !== undefined && raw !== null) {
      found = tier
    }
  }

  return found
}

export interface SkillSettingsSheetProps {
  readonly title?: string
  readonly description?: string
  readonly snapshot: LayeredSkillSettingsSnapshot | null
  readonly defaults: Readonly<Record<string, unknown>>
  readonly activeLayer: ConfigLayer
  readonly onActiveLayerChange: (layer: ConfigLayer) => void
  readonly onReset: (layer: ConfigLayer, keys?: readonly string[]) => void | Promise<void>
  readonly children: ReactNode
}

/** Minimal sticky 3-layer cascade sheet (`User > Workspace > Local`) for a skill's registered Settings view. */
export function SkillSettingsSheet({
  title,
  description,
  snapshot,
  defaults,
  activeLayer,
  onActiveLayerChange,
  onReset,
  children,
}: SkillSettingsSheetProps) {
  const [onlyModified, setOnlyModified] = useState(false)
  const isProjectScoped = Boolean(snapshot?.files.project)
  const visibleLayers: readonly ConfigLayer[] = isProjectScoped ? LAYER_ORDER : ["user"]
  const resolvedLayer: ConfigLayer = isProjectScoped ? activeLayer : "user"

  const counts = useMemo(() => {
    const result: Record<ConfigLayer, number> = { user: 0, project: 0, local: 0 }
    for (const tier of LAYER_ORDER) {
      const m = layerMapOf(snapshot, tier)
      result[tier] = Object.keys(m).filter((k) => k in defaults && m[k] !== undefined && m[k] !== null).length
    }

    return result
  }, [snapshot, defaults])

  const activeCount = counts[resolvedLayer]

  const ctxValue = useMemo<SkillSettingsCtxValue>(
    () => ({
      activeLayer: resolvedLayer,
      isProjectScoped,
      snapshot,
      defaults,
      onlyModified,
      onResetKey: (layer, key) => {
        void onReset(layer, [key])
      },
      onSelectLayer: onActiveLayerChange,
    }),
    [resolvedLayer, isProjectScoped, snapshot, defaults, onlyModified, onReset, onActiveLayerChange],
  )

  return (
    <SkillSettingsContext.Provider value={ctxValue}>
      <div style={{ scrollbarGutter: "stable" }} className="flex h-dvh min-h-0 flex-1 flex-col overflow-y-auto bg-background">
        <div
          aria-label="Skill settings layer cascade"
          className="sticky top-0 z-10 border-b border-border-subtle bg-background/95 backdrop-blur-sm"
        >
          <div className="mx-auto flex h-10 w-full max-w-2xl items-center justify-between gap-3 px-6">
            <div role="tablist" aria-label="Configuration layer" className="flex items-center gap-1">
              {visibleLayers.map((tier, idx) => {
                const selected = tier === resolvedLayer
                const count = counts[tier]

                return (
                  <div key={tier} className="flex items-center gap-1">
                    {idx > 0 && <ChevronRightIcon className="size-3 text-subtle-foreground/60" aria-hidden />}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => onActiveLayerChange(tier)}
                      className={cn(
                        "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-body transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected ? "bg-foreground/[0.08] font-medium text-foreground" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                      )}
                    >
                      {layerIcon(tier)}
                      <span>{LAYER_LABELS[tier]}</span>
                      {count > 0 && (
                        <span className="font-mono text-badge text-primary tabular-nums">{count}</span>
                      )}
                    </button>
                  </div>
                )
              })}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {activeCount > 0 && (
                <button
                  type="button"
                  onClick={() => void onReset(resolvedLayer)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcwIcon className="size-3" aria-hidden />
                  <span>Reset {LAYER_LABELS[resolvedLayer]}</span>
                </button>
              )}
              <button
                type="button"
                aria-pressed={onlyModified}
                onClick={() => setOnlyModified((v) => !v)}
                className={cn(
                  "inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-meta transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  onlyModified
                    ? "bg-foreground/[0.09] text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                <SlidersHorizontalIcon className="size-3" aria-hidden />
                <span>Modified</span>
              </button>
            </div>
          </div>
          <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2 px-6 pb-2 text-badge text-muted-foreground">
            <span className="truncate font-mono">
              {resolvedLayer === "user" && snapshot?.files.user
                ? `${snapshot.files.user} · Personal defaults across workspaces`
                : LAYER_NOTES[resolvedLayer]}
            </span>
          </div>
        </div>

        <div className="@container mx-auto flex w-full max-w-2xl flex-col gap-5 px-6 py-6">
          {(title || description) && (
            <header className="flex flex-col gap-1">
              {title && <h1 className="text-heading font-semibold text-foreground">{title}</h1>}
              {description && <p className="text-meta text-muted-foreground">{description}</p>}
            </header>
          )}
          <div className="flex flex-col divide-y divide-border-subtle">{children}</div>
        </div>
      </div>
    </SkillSettingsContext.Provider>
  )
}

export interface SkillSettingRowProps {
  readonly settingKey: string
  readonly label: string
  readonly description?: string
  readonly children: (value: unknown, activeLayer: ConfigLayer) => ReactNode
}

/** Single provenance-aware row inside `SkillSettingsSheet` showing layer origin, shadowing, and inline reset. */
export function SkillSettingRow({
  settingKey,
  label,
  description,
  children,
}: SkillSettingRowProps) {
  const ctx = useContext(SkillSettingsContext)
  if (!ctx) {
    throw new Error("SkillSettingRow must be rendered inside SkillSettingsSheet")
  }

  const { value, origin } = valueAtLayer(ctx.snapshot, ctx.defaults, settingKey, ctx.activeLayer)
  const isSetHere = origin === ctx.activeLayer
  const shadowedBy = shadowedByLayer(ctx.snapshot, settingKey, ctx.activeLayer)

  if (ctx.onlyModified && !isSetHere) {
    return null
  }

  const state: PropertyState = isSetHere ? "overridden" : origin === "default" ? "default" : "inherited"

  const badge = isSetHere ? (
    <span className="inline-flex h-4.5 items-center rounded-full bg-primary/12 px-1.5 text-badge leading-none font-medium text-primary">
      Set here
    </span>
  ) : origin !== "default" ? (
    <button
      type="button"
      onClick={() => ctx.onSelectLayer(origin)}
      className="inline-flex h-4.5 cursor-pointer items-center rounded-full bg-foreground/[0.06] px-1.5 text-badge leading-none text-muted-foreground transition-colors hover:bg-foreground/[0.1] hover:text-foreground"
    >
      from {LAYER_LABELS[origin]}
    </button>
  ) : null

  const shadowPill = shadowedBy ? (
    <button
      type="button"
      onClick={() => ctx.onSelectLayer(shadowedBy)}
      className="inline-flex h-4.5 cursor-pointer items-center rounded-full border border-info/25 bg-info/10 px-1.5 text-badge leading-none text-info transition-colors hover:bg-info/18"
    >
      → {LAYER_LABELS[shadowedBy]}
    </button>
  ) : null

  return (
    <PropertyRow
      layout="sheet"
      label={label}
      note={description}
      state={state}
      badge={
        badge || shadowPill ? (
          <span className="inline-flex items-center gap-1">
            {badge}
            {shadowPill}
          </span>
        ) : undefined
      }
      onReset={isSetHere ? () => ctx.onResetKey(ctx.activeLayer, settingKey) : undefined}
      resetLabel={`Reset ${label} in ${LAYER_LABELS[ctx.activeLayer]}`}
      dimmed={Boolean(shadowedBy)}
    >
      {children(value, ctx.activeLayer)}
    </PropertyRow>
  )
}
