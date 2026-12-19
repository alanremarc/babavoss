// Layered Studio Settings page with User -> Workspace (git) -> Local inheritance cascade, per-row provenance, and override management

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import {
  ActivityIcon,
  ArrowDownLeftIcon,
  ChevronRightIcon,
  CircleSlashIcon,
  DicesIcon,
  GitBranchIcon,
  LaptopIcon,
  LockIcon,
  MinusIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PlusIcon,
  RotateCcwIcon,
  ShieldIcon,
  SparklesIcon,
  SunIcon,
  UserIcon,
} from "lucide-react"
import {
  bounded,
  Button,
  cn,
  CURATED_THEMES,
  derive,
  matchCuratedTheme,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PropertyRow,
  Segmented,
  VIVID_CHROMA,
  type CuratedTheme,
  type SegmentedOption,
  type Theme,
} from "babavoss/ui"
import type {
  AppearanceMode,
  ConfigLayer,
  GuardrailsMode,
  MotionPref,
  RailSide,
  StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { HostStatusWidget } from "./host-widget.tsx"
import { StudioHeaderPortal } from "./studio-header.tsx"
import {
  countLayerGroups,
  extractGroupPatch,
  inspectSettingGroup,
  layerLabel,
  layerShortTag,
  resolveSettingsAtLayer,
  shortenConfigPath,
  type SettingGroupId,
  type SettingGroupState,
} from "./settings-layers.ts"
import { Places } from "./skills/parts.tsx"
import { WorkspaceIconPicker } from "./workspace-icon.tsx"

const MODE_OPTIONS: readonly SegmentedOption<AppearanceMode>[] = [
  { value: "light", label: "Light", icon: <SunIcon aria-hidden /> },
  { value: "dark", label: "Dark", icon: <MoonIcon aria-hidden /> },
  { value: "system", label: "System", icon: <MonitorIcon aria-hidden /> },
]

const SIDE_OPTIONS: readonly SegmentedOption<RailSide>[] = [
  { value: "left", label: "Left", icon: <PanelLeftIcon aria-hidden /> },
  { value: "right", label: "Right", icon: <PanelRightIcon aria-hidden /> },
]

const MOTION_OPTIONS: readonly SegmentedOption<MotionPref>[] = [
  { value: "full", label: "Full", icon: <SparklesIcon aria-hidden /> },
  { value: "reduced", label: "Reduced", icon: <CircleSlashIcon aria-hidden /> },
]

const GUARDRAILS_OPTIONS: readonly SegmentedOption<GuardrailsMode>[] = [
  { value: "audit", label: "Audit", icon: <ActivityIcon aria-hidden /> },
  { value: "exec_net", label: "Exec & Net", icon: <ShieldIcon aria-hidden /> },
  { value: "strict", label: "Strict", icon: <LockIcon aria-hidden /> },
]

const WASH_OPTIONS = [
  { id: "crisp", label: "Crisp", tint: 10 },
  { id: "soft", label: "Soft", tint: 38 },
  { id: "rich", label: "Rich", tint: 74 },
] as const

const HUE_STOPS = Array.from({ length: 13 }, (_, i) => `oklch(0.66 ${VIVID_CHROMA} ${i * 30})`).join(", ")

const washOf = (tint: number): (typeof WASH_OPTIONS)[number]["id"] =>
  WASH_OPTIONS.reduce((best, cur) => (Math.abs(cur.tint - tint) < Math.abs(best.tint - tint) ? cur : best)).id

function surpriseTheme(currentHue: number): Theme {
  const hue = Math.round((currentHue + 55 + Math.random() * 250) % 360)
  const wash = WASH_OPTIONS[Math.floor(Math.random() * WASH_OPTIONS.length)]!
  const vivid = Math.round(48 + Math.random() * 44)

  return bounded({ hue, tint: wash.tint, vivid })
}

function swatchBackground(preset: CuratedTheme, dark: boolean): string {
  if (preset.id === "neutral") {
    return "linear-gradient(135deg, oklch(0.92 0 0) 50%, oklch(0.26 0 0) 50%)"
  }
  if (preset.id === "slate") {
    return "linear-gradient(135deg, oklch(0.68 0.032 230) 50%, oklch(0.28 0.024 230) 50%)"
  }
  const p = derive(preset.storageTheme === "absolutely" ? "absolutely" : preset.theme, dark ? "dark" : "light").primary

  return `oklch(${p.l.toFixed(4)} ${p.c.toFixed(4)} ${p.h.toFixed(2)})`
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1" aria-label={title}>
      <h2 className="pb-1 text-meta font-semibold text-muted-foreground">{title}</h2>
      <div className="flex flex-col gap-1">{children}</div>
    </section>
  )
}

function InheritancePopover({
  state,
  activeLayer,
  isProject,
  onSelectLayer,
  onResetLayerGroup,
  onMoveToLayer,
  trigger,
}: {
  readonly state: SettingGroupState
  readonly activeLayer: ConfigLayer
  readonly isProject: boolean
  readonly onSelectLayer: (layer: ConfigLayer) => void
  readonly onResetLayerGroup: (layer: ConfigLayer, groupId: SettingGroupId) => void
  readonly onMoveToLayer: (from: ConfigLayer, to: ConfigLayer, groupId: SettingGroupId) => void
  readonly trigger: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const canMoveToProject = isProject && state.isSetInActive && activeLayer === "local"
  const canMoveToUser =
    !state.group.workspaceOnly && state.isSetInActive && (activeLayer === "local" || activeLayer === "project")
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
            const clickable = step.origin !== "default" && (step.origin === "user" || isProject)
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
            {canMoveToProject && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 gap-1 text-meta"
                onClick={() => {
                  onMoveToLayer("local", "project", state.group.id)
                  setOpen(false)
                }}
              >
                <ArrowDownLeftIcon className="size-3" aria-hidden />
                <span>Move to Workspace</span>
              </Button>
            )}
            {canMoveToUser && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 gap-1 text-meta"
                onClick={() => {
                  onMoveToLayer(activeLayer, "user", state.group.id)
                  setOpen(false)
                }}
              >
                <ArrowDownLeftIcon className="size-3" aria-hidden />
                <span>Move to User</span>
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

function SettingRow({
  label,
  note,
  state,
  activeLayer,
  isProject,
  onSelectLayer,
  onResetLayerGroup,
  onMoveToLayer,
  below,
  children,
}: {
  readonly label: string
  readonly note?: ReactNode
  readonly state?: SettingGroupState
  readonly activeLayer: ConfigLayer
  readonly isProject: boolean
  readonly onSelectLayer: (layer: ConfigLayer) => void
  readonly onResetLayerGroup: (layer: ConfigLayer, groupId: SettingGroupId) => void
  readonly onMoveToLayer: (from: ConfigLayer, to: ConfigLayer, groupId: SettingGroupId) => void
  readonly below?: ReactNode
  readonly children: ReactNode
}) {
  const isSetHere = Boolean(state?.isSetInActive)
  const isShadowed = Boolean(state?.shadowedBy)
  const inheritedFromNonDefault = Boolean(state && !state.isSetInActive && state.sourceAtActive !== "default")

  const badges = state ? (
    state.shadowedBy ? (
      <InheritancePopover
        state={state}
        activeLayer={activeLayer}
        isProject={isProject}
        onSelectLayer={onSelectLayer}
        onResetLayerGroup={onResetLayerGroup}
        onMoveToLayer={onMoveToLayer}
        trigger={
          <button
            type="button"
            title={`Overridden in ${layerLabel(state.shadowedBy.layer)} (${state.shadowedBy.summary})`}
            className="inline-flex h-5 shrink-0 cursor-pointer items-center rounded-sm px-1 text-badge leading-none font-medium text-info transition-colors hover:bg-info/10 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            → {layerLabel(state.shadowedBy.layer)}
          </button>
        }
      />
    ) : isSetHere ? (
      <InheritancePopover
        state={state}
        activeLayer={activeLayer}
        isProject={isProject}
        onSelectLayer={onSelectLayer}
        onResetLayerGroup={onResetLayerGroup}
        onMoveToLayer={onMoveToLayer}
        trigger={
          <button
            type="button"
            title="Inspect inheritance or move to another layer"
            className="inline-flex h-5 shrink-0 cursor-pointer items-center rounded-sm px-1 text-badge leading-none font-medium text-primary/85 transition-colors hover:bg-primary/10 hover:text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            override
          </button>
        }
      />
    ) : inheritedFromNonDefault ? (
      <InheritancePopover
        state={state}
        activeLayer={activeLayer}
        isProject={isProject}
        onSelectLayer={onSelectLayer}
        onResetLayerGroup={onResetLayerGroup}
        onMoveToLayer={onMoveToLayer}
        trigger={
          <button
            type="button"
            title={`Inherited from ${layerLabel(state.sourceAtActive)} — click to inspect`}
            className="inline-flex h-5 shrink-0 cursor-pointer items-center rounded-sm px-1 text-badge leading-none text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            from {layerLabel(state.sourceAtActive)}
          </button>
        }
      />
    ) : undefined
  ) : undefined

  return (
    <PropertyRow
      layout="sheet"
      label={label}
      note={note}
      badge={badges}
      state={isSetHere ? "overridden" : inheritedFromNonDefault ? "inherited" : "default"}
      dimmed={isShadowed}
      onReset={state && isSetHere ? () => onResetLayerGroup(activeLayer, state.group.id) : undefined}
      resetLabel={
        state
          ? `Reset ${label} to ${layerLabel(state.parentSource)} (${state.parentSummary})`
          : undefined
      }
      below={below}
    >
      {children}
    </PropertyRow>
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

const SCALE_MIN = 0.85
const SCALE_MAX = 1.25
const SCALE_STEP = 0.05
const SCALE_FINE_STEP = 0.01

function clampScale(v: number): number {
  const clamped = Math.min(SCALE_MAX, Math.max(SCALE_MIN, v))

  return Math.round(clamped * 100) / 100
}

function ScaleStepper({
  value,
  onPreview,
  onCommit,
}: {
  readonly value: number
  readonly onPreview: (next: number) => void
  readonly onCommit: (next: number) => void
}) {
  const [draft, setDraft] = useState<number | null>(null)
  const [scrubbing, setScrubbing] = useState(false)
  const dragRef = useRef<{
    startX: number
    startVal: number
    currentVal: number
    moved: boolean
    cancelled: boolean
  } | null>(null)

  const displayed = draft ?? value
  const pct = Math.round(displayed * 100)

  useEffect(() => {
    if (!scrubbing) {
      return
    }
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape" || !dragRef.current) {
        return
      }
      ev.preventDefault()
      const original = dragRef.current.startVal
      dragRef.current.cancelled = true
      dragRef.current = null
      setDraft(null)
      setScrubbing(false)
      onPreview(original)
    }
    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [scrubbing, onPreview])

  const onReadoutPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      startX: event.clientX,
      startVal: value,
      currentVal: value,
      moved: false,
      cancelled: false,
    }
  }

  const onReadoutPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.cancelled) {
      return
    }
    const dx = event.clientX - drag.startX
    if (!drag.moved && Math.abs(dx) < 3) {
      return
    }
    if (!drag.moved) {
      drag.moved = true
      setScrubbing(true)
    }
    const step = event.altKey ? SCALE_FINE_STEP : SCALE_STEP
    const pxPerStep = event.altKey ? 6 : 12
    const steps = Math.trunc(dx / pxPerStep)
    const next = clampScale(drag.startVal + steps * step)
    if (next !== drag.currentVal) {
      drag.currentVal = next
      setDraft(next)
      onPreview(next)
    }
  }

  const finishReadoutDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag) {
      return
    }
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setDraft(null)
    setScrubbing(false)
    if (drag.cancelled) {
      return
    }
    if (!drag.moved) {
      if (Math.round(drag.startVal * 100) !== 100) {
        onCommit(1)
      }
      return
    }
    if (drag.currentVal !== drag.startVal) {
      onCommit(drag.currentVal)
    }
  }

  const onReadoutKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.altKey ? SCALE_FINE_STEP : SCALE_STEP
    if (event.key === "ArrowUp" || event.key === "ArrowRight") {
      event.preventDefault()
      onCommit(clampScale(displayed + step))
    } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
      event.preventDefault()
      onCommit(clampScale(displayed - step))
    } else if (event.key === "Home") {
      event.preventDefault()
      onCommit(SCALE_MIN)
    } else if (event.key === "End") {
      event.preventDefault()
      onCommit(SCALE_MAX)
    } else if (event.key === "0" || event.key === "Backspace") {
      event.preventDefault()
      onCommit(1)
    }
  }

  return (
    <div data-slot="scale-stepper" className="inline-flex w-fit items-center gap-0.5 rounded-md bg-well p-0.5">
      <button
        type="button"
        aria-label="Decrease text size"
        title="Decrease text size (−5%)"
        disabled={pct <= 85}
        onClick={() => onCommit(clampScale(displayed - SCALE_STEP))}
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 outline-none"
      >
        <MinusIcon className="size-3" aria-hidden />
      </button>
      <button
        type="button"
        role="spinbutton"
        data-slot="scale-stepper-readout"
        aria-label="Text size"
        aria-valuemin={85}
        aria-valuemax={125}
        aria-valuenow={pct}
        aria-valuetext={`${pct}%`}
        title={pct === 100 ? "Drag horizontally to scrub (Alt = 1% steps)" : "Click to reset to 100%, or drag to scrub"}
        onPointerDown={onReadoutPointerDown}
        onPointerMove={onReadoutPointerMove}
        onPointerUp={finishReadoutDrag}
        onPointerCancel={finishReadoutDrag}
        onKeyDown={onReadoutKeyDown}
        className={cn(
          "inline-flex h-6 min-w-13 cursor-ew-resize touch-none items-center justify-center rounded-sm bg-card px-2 text-meta font-medium text-foreground shadow-2xs tabular-nums select-none outline-none focus-visible:ring-2 focus-visible:ring-ring",
          scrubbing && "ring-2 ring-ring/40",
        )}
      >
        {pct}%
      </button>
      <button
        type="button"
        aria-label="Increase text size"
        title="Increase text size (+5%)"
        disabled={pct >= 125}
        onClick={() => onCommit(clampScale(displayed + SCALE_STEP))}
        className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 outline-none"
      >
        <PlusIcon className="size-3" aria-hidden />
      </button>
    </div>
  )
}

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
  user: {
    label: "User",
    fallbackFile: "~/.surface/settings.json",
    role: "Global defaults across workspaces",
    icon: <UserIcon className="size-3 shrink-0" aria-hidden />,
  },
  project: {
    label: "Workspace",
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

export function SettingsPage() {
  const { settings, layeredSettings, activeProject, resolvedDark, previewSettings, updateSettings, bootstrap, navigate, notify } = useStudio()
  const [editLayer, setEditLayer] = useState<ConfigLayer>("local")
  const [onlyModified, setOnlyModified] = useState(false)

  const projectSlug = activeProject?.slug
  const isProject = Boolean(projectSlug)
  const activeLayer: ConfigLayer = isProject ? editLayer : "user"

  // Layer-resolved values so selecting User or Workspace displays & edits that layer's values directly
  const layerSettings = useMemo(
    () => resolveSettingsAtLayer(layeredSettings, activeLayer, settings),
    [layeredSettings, activeLayer, settings],
  )

  const counts = useMemo(
    () => ({
      user: countLayerGroups(layeredSettings, "user"),
      project: isProject ? countLayerGroups(layeredSettings, "project") : 0,
      local: isProject ? countLayerGroups(layeredSettings, "local") : 0,
    }),
    [layeredSettings, isProject],
  )

  const states = useMemo(
    () => ({
      workspaceIcon: inspectSettingGroup(layeredSettings, "workspaceIcon", activeLayer, isProject),
      mode: inspectSettingGroup(layeredSettings, "mode", activeLayer, isProject),
      theme: inspectSettingGroup(layeredSettings, "theme", activeLayer, isProject),
      scale: inspectSettingGroup(layeredSettings, "scale", activeLayer, isProject),
      side: inspectSettingGroup(layeredSettings, "side", activeLayer, isProject),
      motion: inspectSettingGroup(layeredSettings, "motion", activeLayer, isProject),
      guardrails: inspectSettingGroup(layeredSettings, "guardrails", activeLayer, isProject),
    }),
    [layeredSettings, activeLayer, isProject],
  )

  const activeLayerCount = counts[activeLayer]
  const totalModifiedGroups = useMemo(() => {
    const visible = isProject && activeLayer !== "user"
      ? [states.workspaceIcon, states.mode, states.theme, states.scale, states.side, states.motion, states.guardrails]
      : [states.mode, states.theme, states.scale, states.side, states.motion, states.guardrails]

    return visible.filter((s) => s.hasAnyOverride).length
  }, [states, isProject, activeLayer])

  const commit = (patch: StudioSettingsPatch) => {
    void updateSettings(patch, { layer: activeLayer, ...(projectSlug ? { projectSlug } : {}) })
  }

  const previewIfLive = (groupState: SettingGroupState, patch: StudioSettingsPatch) => {
    if (!groupState.shadowedBy) {
      previewSettings(patch, projectSlug)
    }
  }

  const resetGroupInLayer = (layer: ConfigLayer, groupId: SettingGroupId) => {
    const keys = states[groupId].group.keys
    void updateSettings({}, { layer, ...(projectSlug ? { projectSlug } : {}), resetKeys: keys })
  }

  const moveGroupBetweenLayers = async (from: ConfigLayer, to: ConfigLayer, groupId: SettingGroupId) => {
    const patch = extractGroupPatch(layeredSettings, from, groupId)
    if (Object.keys(patch).length === 0) {
      return
    }
    const keys = states[groupId].group.keys
    await updateSettings(patch, { layer: to, ...(projectSlug ? { projectSlug } : {}) })
    await updateSettings({}, { layer: from, ...(projectSlug ? { projectSlug } : {}), resetKeys: keys })
    notify(`Moved ${states[groupId].group.label} to ${layerShortTag(to)}`)
  }

  const activeNumbers: Theme = { hue: layerSettings.hue, tint: layerSettings.tint, vivid: layerSettings.vivid }
  const matchedTheme = matchCuratedTheme(layerSettings.theme, layerSettings.hue, layerSettings.tint, layerSettings.vivid)
  const isCustomTheme = layerSettings.theme === "dynamic" && !matchedTheme
  const customPadValue: Theme =
    layerSettings.theme === "dynamic"
      ? activeNumbers
      : { hue: layerSettings.hue || 265, tint: layerSettings.tint || 24, vivid: layerSettings.vivid || 68 }

  const activeFile = shortenConfigPath(
    activeLayer === "user"
      ? layeredSettings?.files.user
      : activeLayer === "project"
        ? layeredSettings?.files.project
        : layeredSettings?.files.local,
    LAYER_META[activeLayer].fallbackFile,
  )

  const visible = (groupState: SettingGroupState) => !onlyModified || groupState.hasAnyOverride
  const showWorkspaceSection = isProject && activeLayer !== "user" && visible(states.workspaceIcon)
  const showAppearanceSection = visible(states.mode) || visible(states.theme)
  const showInterfaceSection = visible(states.scale) || visible(states.side) || visible(states.motion)
  const showGuardrailsSection = visible(states.guardrails) || !onlyModified
  const anyVisible = showWorkspaceSection || showAppearanceSection || showInterfaceSection || (onlyModified && visible(states.guardrails))

  const rowProps = {
    activeLayer,
    isProject,
    onSelectLayer: setEditLayer,
    onResetLayerGroup: resetGroupInLayer,
    onMoveToLayer: (from: ConfigLayer, to: ConfigLayer, groupId: SettingGroupId) => {
      void moveGroupBetweenLayers(from, to, groupId)
    },
  }

  const visibleLayers: readonly ConfigLayer[] = isProject ? ["user", "project", "local"] : ["user"]

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <StudioHeaderPortal nav={<Places />} />
      <div data-page="settings" className="stable-gutter min-h-0 flex-1 overflow-y-auto">
        <div
          aria-label="Settings layer cascade"
          className="sticky top-0 z-10 bg-background/95 backdrop-blur-sm"
        >
          <div className="mx-auto max-w-2xl px-5">
            <div className="flex items-center justify-between gap-4 border-b border-border-subtle">
              <div
                role="tablist"
                aria-label="Configuration inheritance layers"
                className="flex items-center gap-1.5"
              >
                {visibleLayers.map((layer, index) => {
                  const meta = LAYER_META[layer]
                  const count = counts[layer]
                  const selected = activeLayer === layer
                  const fileForLayer = shortenConfigPath(
                    layer === "user"
                      ? layeredSettings?.files.user
                      : layer === "project"
                        ? layeredSettings?.files.project
                        : layeredSettings?.files.local,
                    meta.fallbackFile,
                  )

                  return (
                    <div key={layer} className="flex items-center gap-1.5">
                      {index > 0 && (
                        <ChevronRightIcon className="size-2.5 shrink-0 text-subtle-foreground/45" aria-hidden />
                      )}
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        data-layer-tab={layer}
                        title={`${fileForLayer} — ${meta.role}`}
                        onClick={() => setEditLayer(layer)}
                        className={cn(
                          "relative inline-flex cursor-pointer items-center gap-1.5 px-2 py-2.5 text-body transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                              "pointer-events-none absolute top-1.5 right-0 text-badge leading-none tabular-nums",
                              selected ? "text-muted-foreground" : "text-subtle-foreground",
                            )}
                          >
                            {count}
                          </span>
                        )}
                        {selected && (
                          <span
                            aria-hidden
                            className="absolute inset-x-2 -bottom-px h-[1.5px] rounded-full bg-foreground"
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
                  {activeFile}
                </span>
                {(totalModifiedGroups > 0 || onlyModified) && (
                  <button
                    type="button"
                    aria-pressed={onlyModified}
                    onClick={() => setOnlyModified((cur) => !cur)}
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
                {activeLayerCount > 0 && (
                  <button
                    type="button"
                    title={`Clear all overrides in ${LAYER_META[activeLayer].label}`}
                    onClick={() =>
                      void updateSettings({}, { layer: activeLayer, ...(projectSlug ? { projectSlug } : {}), resetKeys: [] })
                    }
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-meta text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <RotateCcwIcon className="size-3" aria-hidden />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="@container mx-auto flex max-w-2xl flex-col gap-8 px-5 py-6 text-body">
          {onlyModified && !anyVisible ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-border/80 px-4 py-5 text-meta text-muted-foreground">
              <span>
                {activeLayer === "user"
                  ? "No overrides on user-scoped settings yet."
                  : "No overrides in any layer yet — every setting is using built-in defaults."}
              </span>
              <Button type="button" size="xs" variant="outline" onClick={() => setOnlyModified(false)}>
                Show all settings
              </Button>
            </div>
          ) : (
            <>
              {showAppearanceSection && (
                <Section title="Appearance">
                  {visible(states.mode) && (
                    <SettingRow
                      label="Mode"
                      note="Light, dark, or as the system is"
                      state={states.mode}
                      {...rowProps}
                    >
                      <Segmented
                        label="Mode"
                        value={layerSettings.mode}
                        options={MODE_OPTIONS}
                        onChange={(mode) => commit({ mode })}
                      />
                    </SettingRow>
                  )}

                  {visible(states.theme) && (
                    <SettingRow
                      label="Theme"
                      note={
                        <span className="tabular-nums">
                          {matchedTheme ? matchedTheme.label : `Custom · ${Math.round(layerSettings.hue)}°`}
                        </span>
                      }
                      state={states.theme}
                      {...rowProps}
                    >
                      <div role="radiogroup" aria-label="Theme" className="flex flex-wrap items-center gap-1.5">
                        {CURATED_THEMES.map((preset) => {
                          const selected = matchedTheme?.id === preset.id
                          const bg = swatchBackground(preset, resolvedDark)

                          return (
                            <button
                              key={preset.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              aria-label={preset.label}
                              title={preset.label}
                              data-theme-swatch={preset.id}
                              style={{ background: bg }}
                              onClick={() =>
                                commit({
                                  theme: preset.storageTheme,
                                  hue: preset.theme.hue,
                                  tint: preset.theme.tint,
                                  vivid: preset.theme.vivid,
                                })
                              }
                              className={cn(
                                "size-4.5 cursor-pointer rounded-full transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                selected
                                  ? "scale-105 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                                  : "ring-1 ring-foreground/15 ring-inset hover:scale-110",
                              )}
                            />
                          )
                        })}

                        <span aria-hidden className="mx-0.5 h-3.5 w-px bg-border" />

                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label="Custom theme"
                              title="Custom hue, vividness & wash"
                              data-theme-swatch="custom"
                              style={{ backgroundImage: `conic-gradient(${HUE_STOPS})` }}
                              className={cn(
                                "size-4.5 cursor-pointer rounded-full transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                isCustomTheme
                                  ? "scale-105 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                                  : "ring-1 ring-foreground/15 ring-inset hover:scale-110",
                              )}
                            />
                          </PopoverTrigger>
                          <PopoverContent align="end" sideOffset={8} className="w-72 gap-2.5 p-3">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-meta font-medium text-foreground">Custom theme</span>
                              <span className="text-badge text-subtle-foreground tabular-nums">
                                Hue {Math.round(customPadValue.hue)}° · Vivid {Math.round(customPadValue.vivid)}%
                              </span>
                            </div>
                            <DynamicPad
                              value={customPadValue}
                              dark={resolvedDark}
                              onPreview={(theme) => previewIfLive(states.theme, { theme: "dynamic", ...theme })}
                              onCommit={(theme) => commit({ theme: "dynamic", ...theme })}
                            />
                          </PopoverContent>
                        </Popover>
                      </div>
                    </SettingRow>
                  )}
                </Section>
              )}

              {showInterfaceSection && (
                <Section title="Interface">
                  {visible(states.scale) && (
                    <SettingRow
                      label="Text size"
                      note="Scale studio and pages"
                      state={states.scale}
                      {...rowProps}
                    >
                      <ScaleStepper
                        value={layerSettings.scale}
                        onPreview={(next) => previewIfLive(states.scale, { scale: next })}
                        onCommit={(next) => commit({ scale: next })}
                      />
                    </SettingRow>
                  )}

                  {visible(states.side) && (
                    <SettingRow
                      label="Side"
                      note="Where the rail and the sidebars dock"
                      state={states.side}
                      {...rowProps}
                    >
                      <Segmented
                        label="Side"
                        value={layerSettings.side}
                        options={SIDE_OPTIONS}
                        onChange={(side) => commit({ side })}
                      />
                    </SettingRow>
                  )}

                  {visible(states.motion) && (
                    <SettingRow
                      label="Motion"
                      note="Animations and transitions"
                      state={states.motion}
                      {...rowProps}
                    >
                      <Segmented
                        label="Motion"
                        value={layerSettings.motion}
                        options={MOTION_OPTIONS}
                        onChange={(motion) => commit({ motion })}
                      />
                    </SettingRow>
                  )}
                </Section>
              )}

              {showGuardrailsSection && (
                <Section title="Guardrails">
                  {visible(states.guardrails) && (
                    <SettingRow
                      label="Capability policy"
                      note="Audit runs declared capabilities and logs traces; Exec & Net gates shell/network; Strict requires explicit grants for all."
                      state={states.guardrails}
                      {...rowProps}
                    >
                      <Segmented
                        label="Capability policy"
                        value={layerSettings.guardrails ?? "audit"}
                        options={GUARDRAILS_OPTIONS}
                        onChange={(guardrails) => commit({ guardrails })}
                      />
                    </SettingRow>
                  )}

                  {!onlyModified && (
                    <SettingRow
                      label="Grants & revocations"
                      note="Inspect pinned skill grants or revoke a skill locally"
                      {...rowProps}
                    >
                      <Button type="button" size="xs" variant="outline" onClick={() => navigate("/permissions")}>
                        Manage permissions
                      </Button>
                    </SettingRow>
                  )}
                </Section>
              )}

              {showWorkspaceSection && (
                <Section title="Workspace">
                  <SettingRow
                    label="Icon"
                    note="Monogram, icon, emoji, and background/icon colors"
                    state={states.workspaceIcon}
                    {...rowProps}
                  >
                    <WorkspaceIconPicker
                      name={activeProject?.name ?? bootstrap.projectName}
                      icon={layerSettings.workspaceIcon}
                      color={layerSettings.workspaceColor}
                      iconColor={layerSettings.workspaceIconColor}
                      onChange={(patch) => commit(patch)}
                    />
                  </SettingRow>
                </Section>
              )}

              {!onlyModified && (
                <Section title="Host">
                  <SettingRow
                    label="Daemon"
                    note="Local host server, auto-start service, and live metrics"
                    {...rowProps}
                  >
                    <HostStatusWidget popoverSide="top" />
                  </SettingRow>
                </Section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
