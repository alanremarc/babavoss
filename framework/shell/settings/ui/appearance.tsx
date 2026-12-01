// Appearance settings and their live preview.
import { useEffect, useState } from "react"
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import type { Handle } from "../../../core/index.ts"
import { ToggleGroup, ToggleGroupItem } from "../../../kit/components/toggle-group"
import { ThemePicker } from "../../../kit/components/theme-picker"
import { PRESETS, varsOf, type Theme } from "../../../kit/theme.ts"
import { announce, paintTheme, useSystemDark } from "../../ui/appearance.ts"
import { Logo } from "../../ui/mark.tsx"
import { useConventions, useLive } from "../../ui/tab.tsx"
import {
  appearanceFromView, choiceIn, nameOf, numbersOf, PREFERENCE_NAMES, PREFERENCES, resolveMode,
  type Choice, type Preference, type Rail, type Settings, type ToldAppearance,
} from "../src/settings.ts"
import { Choose, Line, Section, useSettingAction } from "./parts.tsx"

type View = Pick<Settings, "preferences" | "logo"> & { appearance: ToldAppearance } & Partial<Record<Preference | "mode" | "theme" | "dynamic" | "same" | "rail" | "animate", Handle>>

export function Appearance() {
  const { view: root } = useLive<View>("/appearance")
  const systemDark = useSystemDark()
  const { motion } = useConventions()
  const { run, refused } = useSettingAction("/appearance")

  useEffect(() => {
    if (root) announce({ appearance: appearanceFromView(root.appearance), preferences: root.preferences, logo: root.logo })
  }, [root])

  if (!root) return null

  const appearance = appearanceFromView(root.appearance)
  const mode = resolveMode(appearance, systemDark)
  const placed = appearance.rail
  const place = (change: Partial<Rail>) => void run("rail", root.rail, { ...placed, ...change })
  const atSide = placed.side === "left" || placed.side === "right"

  return (
    <>
      <Section title="Color and theme">
        <Line label="Mode">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={root.appearance.mode}
            aria-label="Colour mode"
            onValueChange={(value) => value && void run("mode", root.mode, { mode: value })}
          >
            <ToggleGroupItem value="light">
              <SunIcon data-icon="inline-start" />
              Light
            </ToggleGroupItem>
            <ToggleGroupItem value="dark">
              <MoonIcon data-icon="inline-start" />
              Dark
            </ToggleGroupItem>
            <ToggleGroupItem value="system">
              <MonitorIcon data-icon="inline-start" />
              System
            </ToggleGroupItem>
          </ToggleGroup>
        </Line>
        <Line label="Both modes in one theme" note={appearance.same ? "one theme, light and dark" : "a theme for each mode"}>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={appearance.same ? "on" : "off"}
            aria-label="Both modes in one theme"
            onValueChange={(value) => value && void run("same", root.same, { on: value === "on" })}
          >
            <ToggleGroupItem value="on">Same</ToggleGroupItem>
            <ToggleGroupItem value="off">Distinct</ToggleGroupItem>
          </ToggleGroup>
        </Line>
        {(appearance.same ? (["both"] as const) : (["light", "dark"] as const)).map((m) => (
          <ThemeChoice
            key={m}
            label={m === "both" ? "Theme" : m === "light" ? "Light theme" : "Dark theme"}
            note={m === mode ? "shown now" : undefined}
            choice={choiceIn(appearance, m === "both" ? mode : m)}
            dark={m === "both" ? mode === "dark" : m === "dark"}
            shown={m === "both" || m === mode}
            choose={(theme) => void run(`theme ${m}`, root.theme, { mode: m, theme })}
            keep={(t) => void run(`theme ${m}`, root.dynamic, { mode: m, ...t })}
          />
        ))}
      </Section>
      <Section title="Layout">
        <Line label="Tabs" note="the side of the page the rail of tabs stands at">
          <Choose label="Where the tabs stand" value={placed.side} options={SIDE_OPTIONS} set={(side) => place({ side })} />
        </Line>
        {atSide ? (
          <Line label="Tabs start from" note="the end the mark is at; the newest tab is next to it">
            <Choose label="Where the tabs start" value={placed.from} options={END_OPTIONS} set={(from) => place({ from })} />
          </Line>
        ) : (
          <Line label="Drawer opens" note="the side a tab's drawer comes in from">
            <Choose label="Where a drawer opens" value={placed.drawer} options={DRAWER_OPTIONS} set={(drawer) => place({ drawer })} />
          </Line>
        )}
        <Line label={PREFERENCES.side.label} note={PREFERENCES.side.does}>
          <Choose
            label={PREFERENCES.side.label}
            value={root.preferences.side}
            options={DRAWER_OPTIONS}
            set={(side) => void run("side", root.side, { side })}
          />
        </Line>
      </Section>
      <Section title="Accessibility and motion">
        {PREFERENCE_NAMES.filter((name) => name !== "side").map((name) => {
          const { label, does, choices, default: usual } = PREFERENCES[name]

          return (
            <Line key={name} label={label} note={does}>
              <Choose
                label={label}
                value={String(root.preferences[name])}
                options={choices.map((value) => ({ value: String(value), label: choiceLabel(value) }))}
                set={(value) => void run(name, root[name], { [name]: typeof usual === "number" ? Number(value) : value })}
              />
            </Line>
          )
        })}
        <Line
          label="Animate while the agent works"
          note={motion === "reduced" ? "still while motion is reduced, tinted" : root.logo.animate ? "the mark looks about" : "the mark stays still, tinted"}
        >
          <span className="flex items-center gap-3">
            <span
              className="grid size-(--mark-diameter) place-items-center rounded-full bg-foreground/3 text-muted-foreground [--mark-diameter:--spacing(7)]"
              aria-label="The mark while the agent works"
              role="img"
            >
              <Logo standing={{ state: "working", waiting: 0, said: "" }} animate={root.logo.animate} />
            </span>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={root.logo.animate ? "on" : "off"}
              aria-label="Animate the mark"
              onValueChange={(value) => value && void run("animate", root.animate, { on: value === "on" })}
            >
              <ToggleGroupItem value="on">On</ToggleGroupItem>
              <ToggleGroupItem value="off">Off</ToggleGroupItem>
            </ToggleGroup>
          </span>
        </Line>
      </Section>
      {refused && <p role="alert" className="text-destructive">{refused.reason}</p>}
    </>
  )
}

const SIDE_OPTIONS = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
] as const
const END_OPTIONS = [
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
] as const
const DRAWER_OPTIONS = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
] as const

/** A preference's choice as its row says it: a word as it is, capitalised, a share as a percentage. */
const choiceLabel = (value: string | number): string => (typeof value === "number" ? `${Math.round(value * 100)}%` : value.charAt(0).toUpperCase() + value.slice(1))

/**
 * A mode's theme: a swatch for each preset and Dynamic, each painted in its own theme in that mode, and under Dynamic the
 * picker. While it is dragged the page is painted in it, where this choice is what is shown; it is kept once let go.
 */
function ThemeChoice({
  label,
  note,
  choice,
  dark,
  shown,
  choose,
  keep,
}: {
  label: string
  note?: string
  choice: Choice
  dark: boolean
  shown: boolean
  choose: (theme: string) => void
  keep: (theme: Theme) => void
}) {
  const [draft, setDraft] = useState<Theme>()
  const name = nameOf(choice)
  const numbers = numbersOf(choice)
  const options = [...PRESETS, { id: "dynamic", label: "Dynamic", theme: draft ?? numbers }]

  return (
    <div className="flex flex-col gap-2 py-1">
      <span className="flex min-w-0 flex-col">
        <span className="text-foreground">{label}</span>
        {note && <span className="text-meta text-muted-foreground">{note}</span>}
      </span>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={o.id === name}
            onClick={() => o.id !== name && choose(o.id)}
            data-theme={o.id}
            style={varsOf(o.theme)}
            className={`${dark ? "dark" : "light"} flex items-center gap-2 rounded-md border bg-background px-2 py-1.5 text-left text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring aria-checked:border-primary aria-checked:ring-1 aria-checked:ring-primary data-[theme=dynamic]:aria-checked:bg-accent`}
          >
            <span className="flex shrink-0 -space-x-1" aria-hidden>
              <span className="size-3 rounded-full border border-background bg-muted" />
              <span className={`size-3 rounded-full border border-background ${o.id === "absolutely" ? "bg-ring" : "bg-primary"}`} />
            </span>
            <span className="truncate text-meta">{o.label}</span>
          </button>
        ))}
      </div>
      {name === "dynamic" && (
        <ThemePicker
          value={numbers}
          onChange={(theme) => {
            setDraft(theme)
            if (shown) paintTheme(theme)
          }}
          onCommit={(theme) => {
            setDraft(undefined)
            keep(theme)
          }}
          className="pt-1"
        />
      )}
    </div>
  )
}
