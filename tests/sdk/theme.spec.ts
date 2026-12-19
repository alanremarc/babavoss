// Contrast & parity gate for sdk/ui/theme.ts: verifies theme.css byte equality, stage achromaticity, and APCA-W3 Lc across hue x tint x vivid

import { describe, expect, it } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { css, CURATED_THEMES, derive, PRESETS, type Mode, type Oklch, type Theme } from "../../sdk/ui/theme.ts"

// Exact OKLCH -> OKLab -> linear sRGB (clamped to display sRGB gamut)
function oklchToLinearRgb({ l, c, h }: Oklch): [number, number, number] {
  const rad = (h * Math.PI) / 180
  const a = c * Math.cos(rad)
  const b = c * Math.sin(rad)

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.291485548 * b

  const L = l_ * l_ * l_
  const M = m_ * m_ * m_
  const S = s_ * s_ * s_

  const r = +4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S
  const g = -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S
  const bl = -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S

  const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

  return [clamp01(r), clamp01(g), clamp01(bl)]
}

function linearToSrgb(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

// APCA-W3 0.0.98G-4g luminance contrast (returns signed Lc; magnitude >= 60 readable body/label, >= 45 secondary/subtle, >= 75+ strong)
function apcaLc(textColor: Oklch, bgColor: Oklch): number {
  const srgbY = (col: Oklch) => {
    const [lr, lg, lb] = oklchToLinearRgb(col)
    const r = linearToSrgb(lr)
    const g = linearToSrgb(lg)
    const b = linearToSrgb(lb)
    const y = 0.2126729 * Math.pow(r, 2.4) + 0.7151522 * Math.pow(g, 2.4) + 0.072175 * Math.pow(b, 2.4)

    return y > 0.022 ? y : y + Math.pow(0.022 - y, 1.414)
  }

  const txtY = srgbY(textColor)
  const bgY = srgbY(bgColor)
  if (Math.abs(bgY - txtY) < 0.0005) {
    return 0
  }

  let sapc = 0
  if (bgY > txtY) {
    sapc = (Math.pow(bgY, 0.56) - Math.pow(txtY, 0.57)) * 1.14
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100
  }
  sapc = (Math.pow(bgY, 0.65) - Math.pow(txtY, 0.62)) * 1.14

  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100
}

describe("sdk/ui theme engine", () => {
  it("keeps sdk/ui/theme.css equal to css() output", () => {
    const disk = readFileSync(resolve(import.meta.dir, "../../sdk/ui/theme.css"), "utf8")
    expect(disk).toBe(css())
  })

  it("keeps stage surround strictly achromatic across all themes", () => {
    for (const mode of ["light", "dark"] as const) {
      for (const hue of [0, 90, 180, 270]) {
        const tokens = derive({ hue, tint: 100, vivid: 100 }, mode)
        expect(tokens.stage.c).toBe(0)
      }
    }
  })

  it("preserves APCA-W3 contrast targets across full hue x tint x vivid sweep and presets", () => {
    const modes: readonly Mode[] = ["light", "dark"]
    const hues = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]
    const tints = [0, 40, 100]
    const vivids = [0, 50, 100]

    const check = (label: string, mode: Mode, tokens: ReturnType<typeof derive>) => {
      const fgBg = Math.abs(apcaLc(tokens.foreground, tokens.background))
      const fgCard = Math.abs(apcaLc(tokens.foreground, tokens.card))
      const fgWell = Math.abs(apcaLc(tokens.foreground, tokens.well))
      const mutedBg = Math.abs(apcaLc(tokens["muted-foreground"], tokens.background))
      const subtleBg = Math.abs(apcaLc(tokens["subtle-foreground"], tokens.background))
      const priContrast = Math.abs(apcaLc(tokens["primary-foreground"], tokens.primary))
      const selContrast = Math.abs(apcaLc(tokens["selection-foreground"], tokens.selection))

      expect(fgBg, `${label} foreground/background`).toBeGreaterThanOrEqual(80)
      expect(fgCard, `${label} foreground/card`).toBeGreaterThanOrEqual(75)
      expect(fgWell, `${label} foreground/well`).toBeGreaterThanOrEqual(82)
      expect(mutedBg, `${label} muted-foreground/background`).toBeGreaterThanOrEqual(mode === "dark" ? 58 : 70)
      expect(subtleBg, `${label} subtle-foreground/background`).toBeGreaterThanOrEqual(mode === "dark" ? 44 : 55)
      expect(priContrast, `${label} primary-foreground/primary`).toBeGreaterThanOrEqual(60)
      expect(selContrast, `${label} selection-foreground/selection`).toBeGreaterThanOrEqual(60)
    }

    for (const mode of modes) {
      for (const preset of PRESETS) {
        check(`preset:${preset.id}:${mode}`, mode, derive(preset.id, mode))
      }
      for (const curated of CURATED_THEMES) {
        const choice = curated.storageTheme === "absolutely" ? "absolutely" : curated.theme
        check(`curated:${curated.id}:${mode}`, mode, derive(choice, mode))
      }
      for (const hue of hues) {
        for (const tint of tints) {
          for (const vivid of vivids) {
            const theme: Theme = { hue, tint, vivid }
            check(`h${hue}-t${tint}-v${vivid}:${mode}`, mode, derive(theme, mode))
          }
        }
      }
    }
  })
})
