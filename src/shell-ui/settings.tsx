// Main-parity Settings page with Neutral/Absolutely/Ocean/Dynamic swatches, 2D OKLCH DynamicPad, Wash, Surprise, Scale, Side, Motion

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import {
  CircleSlashIcon,
  DicesIcon,
  GitBranchIcon,
  LaptopIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightIcon,
  RotateCcwIcon,
  SparklesIcon,
  SunIcon,
} from "lucide-react"
import {
  bounded,
  Button,
  cn,
  Frame,
  PRESETS,
  Slider,
  ToggleGroup,
  ToggleGroupItem,
  varsOf,
  VIVID_CHROMA,
  type PresetId,
  type Theme,
} from "babavoss/ui"
import type { AppearanceMode, ConfigLayer, MotionPref, RailSide, SettingsLayerOrigin, ShellSettingsPatch } from "../contracts/index.ts"
import { useShell } from "./context.tsx"
import { Places, ProjectPlaces } from "./skills/parts.tsx"

const MODE_OPTIONS: readonly { readonly value: AppearanceMode; readonly label: string; readonly icon: ReactNode }[] = [
  { value: "light", label: "Light", icon: <SunIcon aria-hidden /> },
  { value: "dark", label: "Dark", icon: <MoonIcon aria-hidden /> },
  { value: "system", label: "System", icon: <MonitorIcon aria-hidden /> },
]

const SIDE_OPTIONS: readonly { readonly value: RailSide; readonly label: string; readonly icon: ReactNode }[] = [
  { value: "left", label: "Left", icon: <PanelLeftIcon aria-hidden /> },
  { value: "right", label: "Right", icon: <PanelRightIcon aria-hidden /> },
]

const MOTION_OPTIONS: readonly { readonly value: MotionPref; readonly label: string; readonly icon: ReactNode }[] = [
  { value: "full", label: "Full", icon: <SparklesIcon aria-hidden /> },
  { value: "reduced", label: "Reduced", icon: <CircleSlashIcon aria-hidden /> },
]

const WASH_OPTIONS = [
  { id: "crisp", label: "Crisp", tint: 10 },
  { id: "soft", label: "Soft", tint: 38 },
  { id: "rich", label: "Rich", tint: 74 },
] as const

const SCALES = [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2] as const
const HUE_STOPS = Array.from({ length: 13 }, (_, i) => `oklch(0.66 ${VIVID_CHROMA} ${i * 30})`).join(", ")

const washOf = (tint: number): (typeof WASH_OPTIONS)[number]["id"] =>
  WASH_OPTIONS.reduce((best, cur) => (Math.abs(cur.tint - tint) < Math.abs(best.tint - tint) ? cur : best)).id

function surpriseTheme(currentHue: number): Theme {
  const hue = Math.round((currentHue + 55 + Math.random() * 250) % 360)
  const wash = WASH_OPTIONS[Math.floor(Math.random() * WASH_OPTIONS.length)]!
  const vivid = Math.round(48 + Math.random() * 44)

  return bounded({ hue, tint: wash.tint, vivid })
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col" aria-label={title}>
      <h2 className="pb-1 text-badge font-medium tracking-wide text-muted-foreground uppercase">{title}</h2>
      <div className="flex flex-col divide-y divide-border/60">{children}</div>
    </section>
  )
}

function SettingRow({
  label,
  note,
  origin,
  below,
  children,
}: {
  readonly label: string
  readonly note?: ReactNode
  readonly origin?: SettingsLayerOrigin
  readonly below?: ReactNode
  readonly children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 py-3.5">
      <div className="flex flex-col gap-2 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-6">
        <div className="flex min-w-0 flex-col">
          <span className="inline-flex items-baseline gap-2 text-body font-medium text-foreground">
            <span>{label}</span>
            {origin && origin !== "default" && (
              <span className="font-mono text-badge font-normal text-muted-foreground">
                {origin === "project" ? "project · git" : origin}
              </span>
            )}
          </span>
          {note && <span className="text-meta text-muted-foreground">{note}</span>}
        </div>
        <div className="min-w-0 shrink-0">{children}</div>
      </div>
      {below}
    </div>
  )
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string
  readonly value: T
  readonly options: readonly { readonly value: T; readonly label: string; readonly icon?: ReactNode }[]
  readonly onChange: (next: T) => void
}) {
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      spacing={0}
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        if (next && next !== value) {
          onChange(next as T)
        }
      }}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="gap-1.5 px-2.5 text-meta text-muted-foreground data-[state=on]:bg-accent data-[state=on]:text-accent-foreground [&_svg]:size-3"
        >
          {option.icon}
          <span>{option.label}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function DynamicPad({
  value,
  dark,
  onPreview,
  onCommit,
}: {
  readonly value: Theme
  readonly dark: boolean
  readonly onPreview: (theme: Theme) => void
  readonly onCommit: (theme: Theme) => void
}) {
  const padRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const [draft, setDraft] = useState<Theme | null>(null)
  const displayed = draft ?? value
  const latest = useRef(displayed)
  latest.current = displayed

  const pickAt = (clientX: number, clientY: number): Theme => {
    const rect = padRef.current!.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)))
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)))

    return bounded({
      hue: Math.round(x * 360),
      tint: latest.current.tint,
      vivid: Math.round((1 - y) * 100),
    })
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    dragging.current = true
    const next = pickAt(event.clientX, event.clientY)
    latest.current = next
    setDraft(next)
    onPreview(next)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) {
      return
    }
    const next = pickAt(event.clientX, event.clientY)
    latest.current = next
    setDraft(next)
    onPreview(next)
  }

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) {
      return
    }
    dragging.current = false
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const committed = latest.current
    setDraft(null)
    onCommit(committed)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 5
    let next: Theme | undefined

    if (event.key === "ArrowRight") {
      next = bounded({ ...displayed, hue: (displayed.hue + step) % 360 })
    } else if (event.key === "ArrowLeft") {
      next = bounded({ ...displayed, hue: (displayed.hue - step + 360) % 360 })
    } else if (event.key === "ArrowUp") {
      next = bounded({ ...displayed, vivid: displayed.vivid + step })
    } else if (event.key === "ArrowDown") {
      next = bounded({ ...displayed, vivid: displayed.vivid - step })
    }

    if (!next) {
      return
    }
    event.preventDefault()
    onCommit(next)
  }

  const puckLeft = `${(displayed.hue / 360) * 100}%`
  const puckTop = `${100 - displayed.vivid}%`
  const wash = washOf(displayed.tint)
  const neutralFloor = dark ? "oklch(0.24 0 0)" : "oklch(0.92 0 0)"

  return (
    <div data-slot="dynamic-theme-pad" className="flex flex-col gap-2.5 pt-0.5">
      <div
        ref={padRef}
        role="slider"
        tabIndex={0}
        aria-label="Color field: drag horizontally for hue and vertically for vividness"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(displayed.hue)}
        aria-valuetext={`Hue ${Math.round(displayed.hue)} degrees, vividness ${Math.round(displayed.vivid)}%`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={onKeyDown}
        style={{
          backgroundImage: `linear-gradient(to bottom, transparent 0%, ${neutralFloor} 100%), linear-gradient(to right, ${HUE_STOPS})`,
        }}
        className="relative h-24 w-full cursor-crosshair touch-none overflow-hidden rounded-lg ring-1 ring-foreground/12 ring-inset select-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          aria-hidden
          style={{
            left: puckLeft,
            top: puckTop,
            backgroundColor: `oklch(${dark ? 0.72 : 0.56} ${(displayed.vivid / 100) * VIVID_CHROMA} ${displayed.hue})`,
          }}
          className="pointer-events-none absolute size-4.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background shadow-md ring-1 ring-foreground/25 transition-transform duration-75"
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-meta text-muted-foreground">Wash</span>
          <Segmented
            label="Surface wash"
            value={wash}
            options={WASH_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
            onChange={(id) => {
              const target = WASH_OPTIONS.find((o) => o.id === id)

              if (target) {
                onCommit(bounded({ ...displayed, tint: target.tint }))
              }
            }}
          />
        </div>
        <Button type="button" variant="outline" size="sm" className="gap-1.5 text-meta" onClick={() => onCommit(surpriseTheme(displayed.hue))}>
          <DicesIcon className="size-3.5" aria-hidden />
          <span>Surprise</span>
        </Button>
      </div>
    </div>
  )
}

export function SettingsPage({ projectSlug }: { readonly projectSlug?: string }) {
  const { settings, layeredSettings, projects, resolvedDark, previewSettings, updateSettings, bootstrap } = useShell()
  const [editLayer, setEditLayer] = useState<"project" | "local">("local")
  const [scaleDraft, setScaleDraft] = useState<number>()

  const isProject = Boolean(projectSlug)
  const project = projectSlug ? projects.find((p) => p.slug === projectSlug) : undefined
  const projectName = project?.name ?? projectSlug ?? "project"
  const activeLayer: ConfigLayer = isProject ? editLayer : "user"
  const origins = layeredSettings?.origins
  const layerPatch =
    activeLayer === "user"
      ? layeredSettings?.layers.user
      : activeLayer === "project"
        ? layeredSettings?.layers.project
        : layeredSettings?.layers.local
  const hasLayerOverrides = Boolean(layerPatch && Object.keys(layerPatch).length > 0)

  const commit = (patch: ShellSettingsPatch) => {
    void updateSettings(patch, { layer: activeLayer, ...(projectSlug ? { projectSlug } : {}) })
  }

  const preview = (patch: ShellSettingsPatch) => {
    previewSettings(patch, projectSlug)
  }

  const activeScale = scaleDraft ?? settings.scale
  const scaleIndex = Math.max(
    0,
    SCALES.reduce((best, s, i) => (Math.abs(s - activeScale) < Math.abs(SCALES[best]! - activeScale) ? i : best), 0),
  )
  const activeNumbers: Theme = { hue: settings.hue, tint: settings.tint, vivid: settings.vivid }

  const themeOptions: { id: PresetId | "dynamic"; label: string; theme: Theme; onClick: () => void }[] = [
    ...PRESETS.map((preset) => ({
      id: preset.id as PresetId,
      label: preset.label,
      theme: preset.theme,
      onClick: () =>
        commit({
          theme: preset.id,
          hue: preset.theme.hue,
          tint: preset.theme.tint,
          vivid: preset.theme.vivid,
        }),
    })),
    {
      id: "dynamic",
      label: "Dynamic",
      theme: settings.theme === "dynamic" ? activeNumbers : { hue: 265, tint: 24, vivid: 68 },
      onClick: () =>
        commit(
          settings.theme === "dynamic"
            ? { theme: "dynamic" }
            : { theme: "dynamic", hue: settings.hue || 265, tint: settings.tint || 24, vivid: settings.vivid || 68 },
        ),
    },
  ]

  return (
    <Frame.Sheet
      headerLabel="Settings"
      headerNav={
        isProject && projectSlug ? (
          <ProjectPlaces projectSlug={projectSlug} projectName={projectName} />
        ) : (
          <Places meta={`user · v${bootstrap.version}`} />
        )
      }
    >
      <div data-page="settings" className="min-h-0 flex-1 overflow-y-auto">
        <div className="@container mx-auto flex max-w-2xl flex-col gap-8 px-5 py-6 text-body">
          {isProject && projectSlug && (
            <section aria-label="Settings layer" className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-badge font-semibold tracking-wider text-muted-foreground uppercase">
                  Editing layer
                </span>
                <span className="font-mono text-badge text-muted-foreground">
                  {activeLayer === "project"
                    ? ".baba/settings.json (git-tracked, travels to worktrees)"
                    : ".baba/settings.local.json (git-ignored local override)"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <ToggleGroup
                  type="single"
                  size="sm"
                  variant="outline"
                  spacing={0}
                  aria-label="Settings layer"
                  value={editLayer}
                  onValueChange={(next) => {
                    if (next === "project" || next === "local") {
                      setEditLayer(next)
                    }
                  }}
                >
                  <ToggleGroupItem value="local" className="h-6 gap-1 px-2 font-mono text-badge">
                    <LaptopIcon className="size-3" aria-hidden />
                    <span>Local</span>
                  </ToggleGroupItem>
                  <ToggleGroupItem value="project" className="h-6 gap-1 px-2 font-mono text-badge">
                    <GitBranchIcon className="size-3" aria-hidden />
                    <span>Project (git)</span>
                  </ToggleGroupItem>
                </ToggleGroup>
                {hasLayerOverrides && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void updateSettings({}, { layer: activeLayer, projectSlug, resetKeys: [] })}
                  >
                    <RotateCcwIcon className="size-3" aria-hidden />
                    <span>Reset {activeLayer}</span>
                  </Button>
                )}
              </div>
            </section>
          )}

          <Section title="Appearance">
            <SettingRow label="Mode" note="Light, dark, or as the system is" origin={isProject ? origins?.mode : undefined}>
              <Segmented
                label="Mode"
                value={settings.mode}
                options={MODE_OPTIONS}
                onChange={(mode) => commit({ mode })}
              />
            </SettingRow>

            <SettingRow
              label="Theme"
              note="The colours of the shell and every page"
              origin={isProject ? origins?.theme : undefined}
              below={
                settings.theme === "dynamic" && (
                  <DynamicPad
                    value={activeNumbers}
                    dark={resolvedDark}
                    onPreview={(theme) => preview({ theme: "dynamic", ...theme })}
                    onCommit={(theme) => commit({ theme: "dynamic", ...theme })}
                  />
                )
              }
            >
              <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-1.5 @lg:flex @lg:flex-wrap @lg:justify-end">
                {themeOptions.map((option) => {
                  const selected = settings.theme === option.id

                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-theme={option.id}
                      style={varsOf(option.theme)}
                      onClick={option.onClick}
                      className={cn(
                        resolvedDark ? "dark" : "light",
                        "flex cursor-pointer items-center gap-2 rounded-md border bg-background px-2.5 py-2 text-left text-foreground transition-[border-color,box-shadow] outline-none hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring",
                        selected && "border-primary ring-1 ring-primary",
                      )}
                    >
                      <span className="flex shrink-0 -space-x-1" aria-hidden>
                        <span className="size-3 rounded-full border border-background bg-muted" />
                        <span
                          className={cn("size-3 rounded-full border border-background", option.id === "absolutely" ? "bg-ring" : "bg-primary")}
                          style={option.id === "dynamic" && !selected ? { backgroundImage: `conic-gradient(${HUE_STOPS})` } : undefined}
                        />
                      </span>
                      <span className="min-w-0 text-meta leading-tight font-medium break-words">{option.label}</span>
                    </button>
                  )
                })}
              </div>
            </SettingRow>
          </Section>

          <Section title="Interface">
            <SettingRow
              label="Text size"
              note={<span className="tabular-nums">{Math.round(activeScale * 100)}%</span>}
              origin={isProject ? origins?.scale : undefined}
            >
              <div className="flex w-full items-center gap-3 @lg:w-56">
                <span className="text-meta text-muted-foreground select-none" aria-hidden>
                  A
                </span>
                <Slider
                  aria-label="Text size"
                  min={0}
                  max={SCALES.length - 1}
                  step={1}
                  value={[scaleIndex]}
                  onValueChange={([index]) => {
                    const next = SCALES[index ?? 3] ?? 1
                    setScaleDraft(next)
                    preview({ scale: next })
                  }}
                  onValueCommit={([index]) => {
                    const next = SCALES[index ?? 3] ?? 1
                    setScaleDraft(undefined)
                    commit({ scale: next })
                  }}
                />
                <span className="text-title leading-none text-muted-foreground select-none" aria-hidden>
                  A
                </span>
              </div>
            </SettingRow>

            <SettingRow label="Side" note="Where the rail and the sidebars dock" origin={isProject ? origins?.side : undefined}>
              <Segmented
                label="Side"
                value={settings.side}
                options={SIDE_OPTIONS}
                onChange={(side) => commit({ side })}
              />
            </SettingRow>

            <SettingRow label="Motion" note="Animations and transitions" origin={isProject ? origins?.motion : undefined}>
              <Segmented
                label="Motion"
                value={settings.motion}
                options={MOTION_OPTIONS}
                onChange={(motion) => commit({ motion })}
              />
            </SettingRow>
          </Section>
        </div>
      </div>
    </Frame.Sheet>
  )
}
