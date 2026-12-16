// The shell's Settings page at /settings, shown in the content area and reached from the gear, the last item on the rail: Appearance & Interface, with curated presets plus a playful 2D OKLCH dynamic theme pad with
// surface-wash moods and one-click randomize, backed by `~/.baba/settings.json`.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import {
  CircleSlashIcon,
  DicesIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  PanelLeftIcon,
  PanelRightIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  SunIcon,
  TypeIcon,
} from "lucide-react"
import { cn } from "../../../../ui/kit/cn.ts"
import { HeaderBar, HeaderTitle } from "../../../../ui/kit/layouts/bars.tsx"
import { bounded, PRESETS, varsOf, VIVID_CHROMA, type PresetId, type Theme } from "../../../../ui/kit/theme.ts"
import { Alert, AlertDescription } from "../../../../ui/kit/components/alert.tsx"
import { Badge } from "../../../../ui/kit/components/badge.tsx"
import { Button } from "../../../../ui/kit/components/button.tsx"
import { Slider } from "../../../../ui/kit/components/slider.tsx"
import { ToggleGroup, ToggleGroupItem } from "../../../../ui/kit/components/toggle-group.tsx"
import { announce, paintTheme } from "../../../../ui/appearance.ts"
import { nameOf, numbersOf, PREFERENCES, resolveMode, settingsOf, type Appearance, type Choice, type Settings } from "../src/settings.ts"

const SCALES = PREFERENCES.scale.choices

const MODE_OPTIONS: readonly { value: Appearance["mode"]; label: string; icon: ReactNode }[] = [
  { value: "light", label: "Light", icon: <SunIcon aria-hidden /> },
  { value: "dark", label: "Dark", icon: <MoonIcon aria-hidden /> },
  { value: "system", label: "System", icon: <MonitorIcon aria-hidden /> },
]

const SIDE_OPTIONS: readonly { value: Settings["preferences"]["side"]; label: string; icon: ReactNode }[] = [
  { value: "left", label: "Left", icon: <PanelLeftIcon aria-hidden /> },
  { value: "right", label: "Right", icon: <PanelRightIcon aria-hidden /> },
]

const MOTION_OPTIONS: readonly { value: Settings["preferences"]["motion"]; label: string; icon: ReactNode }[] = [
  { value: "system", label: "Auto", icon: <MonitorIcon aria-hidden /> },
  { value: "full", label: "Full", icon: <SparklesIcon aria-hidden /> },
  { value: "reduced", label: "Reduced", icon: <CircleSlashIcon aria-hidden /> },
]

const WASH_OPTIONS = [
  { id: "crisp", label: "Crisp", tint: 10 },
  { id: "soft", label: "Soft", tint: 38 },
  { id: "rich", label: "Rich", tint: 74 },
] as const

const HUE_STOPS = Array.from({ length: 13 }, (_, i) => `oklch(0.66 ${VIVID_CHROMA} ${i * 30})`).join(", ")
const DEFAULT_DYNAMIC: Theme = { hue: 268, tint: 38, vivid: 74 }

const washOf = (tint: number): (typeof WASH_OPTIONS)[number]["id"] =>
  WASH_OPTIONS.reduce((best, cur) => (Math.abs(cur.tint - tint) < Math.abs(best.tint - tint) ? cur : best)).id

const surpriseTheme = (currentHue: number): Theme => {
  const hue = Math.round((currentHue + 55 + Math.random() * 250) % 360)
  const wash = WASH_OPTIONS[Math.floor(Math.random() * WASH_OPTIONS.length)]!
  const vivid = Math.round(48 + Math.random() * 44)

  return bounded({ hue, tint: wash.tint, vivid })
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5" aria-label={title}>
      <div className="flex items-center gap-1.5 text-meta font-medium text-muted-foreground [&_svg]:size-3.5">
        {icon}
        <span>{title}</span>
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  )
}

function SettingRow({
  icon,
  label,
  note,
  children,
}: {
  icon?: ReactNode
  label: string
  note?: string
  children: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-2">
        {icon && <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted/60 text-muted-foreground [&_svg]:size-3.5">{icon}</span>}
        <span className="flex min-w-0 flex-col">
          <span className="text-body font-medium text-foreground">{label}</span>
          {note && <span className="text-meta text-muted-foreground">{note}</span>}
        </span>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string; icon?: ReactNode }[]
  onChange: (next: T) => void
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
        if (next && next !== value) onChange(next as T)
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

/** Playful 2D OKLCH color field (hue horizontally × vividness vertically) with wash mood pills and Surprise dice. */
function DynamicPad({
  value,
  dark,
  onPreview,
  onCommit,
}: {
  value: Theme
  dark: boolean
  onPreview: (theme: Theme) => void
  onCommit: (theme: Theme) => void
}) {
  const padRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const latest = useRef(value)

  latest.current = value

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
    event.currentTarget.setPointerCapture(event.pointerId)
    dragging.current = true
    const next = pickAt(event.clientX, event.clientY)

    latest.current = next
    onPreview(next)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    const next = pickAt(event.clientX, event.clientY)

    latest.current = next
    onPreview(next)
  }

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    dragging.current = false
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    onCommit(latest.current)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 5
    let next: Theme | undefined

    if (event.key === "ArrowRight") next = bounded({ ...value, hue: (value.hue + step) % 360 })
    else if (event.key === "ArrowLeft") next = bounded({ ...value, hue: (value.hue - step + 360) % 360 })
    else if (event.key === "ArrowUp") next = bounded({ ...value, vivid: value.vivid + step })
    else if (event.key === "ArrowDown") next = bounded({ ...value, vivid: value.vivid - step })

    if (!next) return
    event.preventDefault()
    onCommit(next)
  }

  const puckLeft = `${(value.hue / 360) * 100}%`
  const puckTop = `${100 - value.vivid}%`
  const wash = washOf(value.tint)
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
        aria-valuenow={Math.round(value.hue)}
        aria-valuetext={`Hue ${Math.round(value.hue)} degrees, vividness ${Math.round(value.vivid)}%`}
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
            backgroundColor: `oklch(${dark ? 0.72 : 0.56} ${(value.vivid / 100) * VIVID_CHROMA} ${value.hue})`,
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

              if (target) onCommit(bounded({ ...value, tint: target.tint }))
            }}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 text-meta"
          onClick={() => onCommit(surpriseTheme(value.hue))}
        >
          <DicesIcon className="size-3.5" aria-hidden />
          <span>Surprise</span>
        </Button>
      </div>
    </div>
  )
}

/** The Settings page; `live` while it is shown, when it reads the saved settings and the version again. */
export function SettingsPage({ live, settings }: { live: boolean; settings: Settings }) {
  const [unsaved, setUnsaved] = useState<string>()
  const [version, setVersion] = useState<string>()
  const [scaleDraft, setScaleDraft] = useState<number>()
  const [themeDraft, setThemeDraft] = useState<Theme>()
  const previewRaf = useRef<number | undefined>(undefined)
  const pendingTheme = useRef<Theme | undefined>(undefined)
  const appearanceRef = useRef(settings.appearance)

  appearanceRef.current = settings.appearance

  useEffect(
    () => () => {
      if (previewRaf.current !== undefined) cancelAnimationFrame(previewRaf.current)
    },
    []
  )

  const [systemDark, setSystemDark] = useState(() => (typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)").matches : false))

  useEffect(() => {
    if (typeof window === "undefined") return
    const query = window.matchMedia("(prefers-color-scheme: dark)")
    const sync = () => setSystemDark(query.matches)

    sync()
    query.addEventListener("change", sync)

    return () => query.removeEventListener("change", sync)
  }, [])

  useEffect(() => {
    if (!live) {
      setScaleDraft(undefined)
      setThemeDraft(undefined)

      return
    }
    void fetch("/_/settings.json", { headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : undefined))
      .then((data: Record<string, unknown> | undefined) => {
        if (!data) return
        announce(settingsOf(data))
        if (typeof data.version === "string") setVersion(data.version)
      })
      .catch(() => {})
  }, [live])

  const save = async (patch: Partial<Settings>) => {
    setUnsaved(undefined)
    announce(patch)
    try {
      const res = await fetch("/_/settings.json", {
        method: "PATCH",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify(patch),
      })
      const data = (await res.json()) as Record<string, unknown>

      if (!res.ok) setUnsaved(typeof data.error === "string" ? data.error : `HTTP ${res.status}`)
      else announce(settingsOf(data))
    } catch (e) {
      setUnsaved(e instanceof Error ? e.message : String(e))
    }
  }

  const dark = resolveMode(settings.appearance, systemDark) === "dark"
  const activeScale = scaleDraft ?? settings.preferences.scale
  const scaleIndex = Math.max(0, SCALES.indexOf(activeScale as (typeof SCALES)[number]))
  const activeName = nameOf(settings.appearance.theme)
  const activeNumbers = themeDraft ?? numbersOf(settings.appearance.theme)

  const selectTheme = (choice: Choice) => {
    setThemeDraft(undefined)
    void save({ appearance: { ...settings.appearance, theme: choice } })
  }

  const enterDynamic = () => {
    if (activeName === "dynamic") return
    const seed = activeName === "neutral" ? DEFAULT_DYNAMIC : numbersOf(settings.appearance.theme)

    selectTheme(seed)
  }

  const themeOptions: { id: PresetId | "dynamic"; label: string; theme: Theme; onClick: () => void }[] = [
    ...PRESETS.map((preset) => ({
      id: preset.id as PresetId,
      label: preset.label,
      theme: preset.theme,
      onClick: () => activeName !== preset.id && selectTheme(preset.id),
    })),
    {
      id: "dynamic",
      label: "Dynamic",
      theme: activeName === "dynamic" ? activeNumbers : DEFAULT_DYNAMIC,
      onClick: enterDynamic,
    },
  ]

  return (
    <div data-page="settings" className="flex h-full min-h-0 flex-col">
      <HeaderBar label="Settings">
        <HeaderTitle meta={version && `v${version}`} note="shared by every session and project">
          Settings
        </HeaderTitle>
      </HeaderBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-xl flex-col gap-3 p-5">
          <div className="flex flex-col gap-5 rounded-xl border border-border/60 px-5 py-4 text-body">
            {unsaved && (
              <Alert variant="destructive">
                <AlertDescription>{unsaved}</AlertDescription>
              </Alert>
            )}

            <Section icon={<PaletteIcon aria-hidden />} title="Appearance">
              <SettingRow label="Mode">
                <Segmented
                  label="Mode"
                  value={settings.appearance.mode}
                  options={MODE_OPTIONS}
                  onChange={(mode) => void save({ appearance: { ...settings.appearance, mode } })}
                />
              </SettingRow>

              <div className="@container flex flex-col gap-2">
                <span className="text-body font-medium text-foreground">Theme</span>
                <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-1.5 @md:grid-cols-4">
                  {themeOptions.map((option) => {
                    const selected = activeName === option.id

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
                          dark ? "dark" : "light",
                          "flex cursor-pointer items-center gap-2 rounded-md border bg-background px-2.5 py-2 text-left text-foreground transition-[border-color,box-shadow] outline-none hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring",
                          selected && "border-primary ring-1 ring-primary"
                        )}
                      >
                        <span className="flex shrink-0 -space-x-1" aria-hidden>
                          <span className="size-3 rounded-full border border-background bg-muted" />
                          <span
                            className={cn(
                              "size-3 rounded-full border border-background",
                              option.id === "absolutely" ? "bg-ring" : "bg-primary"
                            )}
                            style={
                              option.id === "dynamic" && !selected
                                ? { backgroundImage: `conic-gradient(${HUE_STOPS})` }
                                : undefined
                            }
                          />
                        </span>
                        <span className="min-w-0 text-meta leading-tight font-medium break-words">{option.label}</span>
                      </button>
                    )
                  })}
                </div>

                {activeName === "dynamic" && (
                  <DynamicPad
                    value={activeNumbers}
                    dark={dark}
                    onPreview={(theme) => {
                      pendingTheme.current = theme
                      paintTheme(theme)
                      if (previewRaf.current !== undefined) return
                      previewRaf.current = requestAnimationFrame(() => {
                        previewRaf.current = undefined
                        const next = pendingTheme.current

                        pendingTheme.current = undefined
                        if (!next) return
                        setThemeDraft(next)
                        announce({ appearance: { ...appearanceRef.current, theme: next } })
                      })
                    }}
                    onCommit={(theme) => {
                      if (previewRaf.current !== undefined) {
                        cancelAnimationFrame(previewRaf.current)
                        previewRaf.current = undefined
                      }
                      pendingTheme.current = undefined
                      setThemeDraft(undefined)
                      void save({ appearance: { ...settings.appearance, theme } })
                    }}
                  />
                )}
              </div>
            </Section>

            <div className="h-px bg-border/60" role="separator" />

            <Section icon={<SlidersHorizontalIcon aria-hidden />} title="Interface">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted/60 text-muted-foreground">
                      <TypeIcon className="size-3.5" aria-hidden />
                    </span>
                    <span className="text-body font-medium text-foreground">{PREFERENCES.scale.label}</span>
                  </div>
                  <Badge variant="secondary" className="font-mono tabular-nums">
                    {Math.round(activeScale * 100)}%
                  </Badge>
                </div>
                <div className="flex items-center gap-3 pl-8">
                  <span className="text-meta text-muted-foreground select-none" aria-hidden>
                    A
                  </span>
                  <Slider
                    aria-label={PREFERENCES.scale.label}
                    min={0}
                    max={SCALES.length - 1}
                    step={1}
                    value={[scaleIndex]}
                    onValueChange={([idx]) => {
                      const next = SCALES[idx ?? 1] ?? 1

                      setScaleDraft(next)
                      announce({ preferences: { ...settings.preferences, scale: next } })
                    }}
                    onValueCommit={([idx]) => {
                      const next = SCALES[idx ?? 1] ?? 1

                      setScaleDraft(undefined)
                      void save({ preferences: { ...settings.preferences, scale: next } })
                    }}
                  />
                  <span className="text-title leading-none text-muted-foreground select-none" aria-hidden>
                    A
                  </span>
                </div>
              </div>

              <SettingRow icon={<PanelRightIcon aria-hidden />} label={PREFERENCES.side.label}>
                <Segmented
                  label={PREFERENCES.side.label}
                  value={settings.preferences.side}
                  options={SIDE_OPTIONS}
                  onChange={(side) => void save({ preferences: { ...settings.preferences, side } })}
                />
              </SettingRow>

              <SettingRow icon={<SparklesIcon aria-hidden />} label={PREFERENCES.motion.label}>
                <Segmented
                  label={PREFERENCES.motion.label}
                  value={settings.preferences.motion}
                  options={MOTION_OPTIONS}
                  onChange={(motion) => void save({ preferences: { ...settings.preferences, motion } })}
                />
              </SettingRow>
            </Section>
          </div>
        </div>
      </div>
    </div>
  )
}
