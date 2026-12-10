// The person's settings as values, read tolerantly from `~/.baba/settings.json`.
import { describe, expect, it } from "bun:test"
import { appearanceOf, DEFAULTS, nameOf, numbersOf, preferencesOf, resolveMode, settingsOf } from "../../../framework/shell/settings/src/settings.ts"

describe("the settings a file keeps", () => {
  it("are the defaults where it keeps nothing, or nothing that can be read", () => {
    for (const kept of [undefined, null, 3, "x", [], {}]) expect(settingsOf(kept)).toEqual(DEFAULTS)
    expect(DEFAULTS).toEqual({
      appearance: { mode: "system", theme: "neutral" },
      preferences: { motion: "system", scale: 1, side: "right" },
    })
  })

  it("take what they can read, part by part, and leave the rest the default", () => {
    expect(
      settingsOf({
        appearance: { mode: "dark", theme: "ocean" },
        preferences: { motion: "reduced", scale: 3 },
      })
    ).toEqual({
      appearance: { mode: "dark", theme: "ocean" },
      preferences: { motion: "reduced", scale: 1, side: "right" },
    })
  })

  it("reads older files with `appearance.themes.light` gracefully", () => {
    expect(appearanceOf({ mode: "light", themes: { light: "absolutely", dark: "absolutely" } })).toEqual({
      mode: "light",
      theme: "absolutely",
    })
    expect(appearanceOf({ mode: "dark", theme: "sepia" })).toEqual({
      mode: "dark",
      theme: "neutral",
    })
  })

  it("reads each preference as one of its choices, falling back to default", () => {
    expect(preferencesOf({ motion: "full", scale: 1.25, side: "left" })).toEqual({ motion: "full", scale: 1.25, side: "left" })
    expect(preferencesOf({ motion: "slow", scale: "1.25", side: "top" })).toEqual(DEFAULTS.preferences)
    expect(settingsOf({ appearance: { mode: "dark" } }).preferences).toEqual(DEFAULTS.preferences)
  })

  it("reads and bounds dynamic { hue, tint, vivid } themes alongside presets", () => {
    const custom = appearanceOf({ mode: "dark", theme: { hue: 400, tint: 150, vivid: -10 } })

    expect(custom).toEqual({ mode: "dark", theme: { hue: 40, tint: 100, vivid: 0 } })
    expect(nameOf(custom.theme)).toBe("dynamic")
    expect(numbersOf(custom.theme)).toEqual({ hue: 40, tint: 100, vivid: 0 })
    expect(nameOf("ocean")).toBe("ocean")
    expect(appearanceOf({ mode: "light", themes: { light: { hue: 210, tint: 30, vivid: 65 } } })).toEqual({
      mode: "light",
      theme: { hue: 210, tint: 30, vivid: 65 },
    })
  })

  it("resolves system mode against OS preference", () => {
    expect(resolveMode(DEFAULTS.appearance, true)).toBe("dark")
    expect(resolveMode({ ...DEFAULTS.appearance, mode: "light" }, true)).toBe("light")
  })
})
