// The choices the appearance settings offer: washes, hues, swatches, a surprise, and the steps of the text size

import { bounded, derive, VIVID_CHROMA, type CuratedTheme, type Theme } from "../../sdk/ui/theme.ts"

export const WASH_OPTIONS = [
  { id: "crisp", label: "Crisp", tint: 10 },
  { id: "soft", label: "Soft", tint: 38 },
  { id: "rich", label: "Rich", tint: 74 },
] as const

export const HUE_STOPS = Array.from({ length: 13 }, (_, i) => `oklch(0.66 ${VIVID_CHROMA} ${i * 30})`).join(", ")

export const washOf = (tint: number): (typeof WASH_OPTIONS)[number]["id"] =>
  WASH_OPTIONS.reduce((best, cur) => (Math.abs(cur.tint - tint) < Math.abs(best.tint - tint) ? cur : best)).id

export function surpriseTheme(currentHue: number): Theme {
  const hue = Math.round((currentHue + 55 + Math.random() * 250) % 360)
  const wash = WASH_OPTIONS[Math.floor(Math.random() * WASH_OPTIONS.length)]!
  const vivid = Math.round(48 + Math.random() * 44)

  return bounded({ hue, tint: wash.tint, vivid })
}

export function swatchBackground(preset: CuratedTheme, dark: boolean): string {
  if (preset.id === "neutral") {
    return "linear-gradient(135deg, oklch(0.92 0 0) 50%, oklch(0.26 0 0) 50%)"
  }
  if (preset.id === "slate") {
    return "linear-gradient(135deg, oklch(0.68 0.032 230) 50%, oklch(0.28 0.024 230) 50%)"
  }
  const p = derive(preset.storageTheme === "absolutely" ? "absolutely" : preset.theme, dark ? "dark" : "light").primary

  return `oklch(${p.l.toFixed(4)} ${p.c.toFixed(4)} ${p.h.toFixed(2)})`
}

export const SCALE_MIN = 0.85
export const SCALE_MAX = 1.25
export const SCALE_STEP = 0.05
export const SCALE_FINE_STEP = 0.01

export function clampScale(v: number): number {
  const clamped = Math.min(SCALE_MAX, Math.max(SCALE_MIN, v))

  return Math.round(clamped * 100) / 100
}
