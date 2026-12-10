// The conventions every page is handed: derived from the person's settings and browser preferences by one pure
// function, read via useConventions(), and applied on :root as attributes and CSS variables.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { DEFAULTS, PREFERENCE_NAMES, type Settings } from "../../framework/shell/settings/src/settings.ts"
import { attributesOf, conventionsOf, type Conventions } from "../../framework/shell/src/conventions.ts"
import { ConventionsContext, useConventions } from "../../framework/shell/ui/tab.tsx"

const light = { dark: false, reduced: false }
const prefer = (preferences: Partial<Settings["preferences"]>, appearance: Partial<Settings["appearance"]> = {}): Settings => ({
  ...DEFAULTS,
  appearance: { ...DEFAULTS.appearance, ...appearance },
  preferences: { ...DEFAULTS.preferences, ...preferences },
})

describe("the conventions", () => {
  it("derive motion, scale, side, and mode from settings and OS preferences", () => {
    expect(conventionsOf(DEFAULTS, light)).toEqual({ motion: "full", scale: 1, side: "right", mode: "light" })
    expect(conventionsOf(DEFAULTS, { dark: true, reduced: true })).toEqual({ motion: "reduced", scale: 1, side: "right", mode: "dark" })
    expect(conventionsOf(prefer({ motion: "full", scale: 1.25, side: "left" }, { mode: "light" }), { dark: true, reduced: true })).toEqual({
      motion: "full",
      scale: 1.25,
      side: "left",
      mode: "light",
    })
    expect(conventionsOf(prefer({ motion: "reduced" }), light).motion).toBe("reduced")
  })

  it("hold a convention for every preference", () => {
    for (const name of PREFERENCE_NAMES) expect(conventionsOf(DEFAULTS, light)).toHaveProperty(name)
  })

  it("map to root attributes and CSS variables for numbers", () => {
    expect(attributesOf({ motion: "reduced", scale: 1.1, side: "left", mode: "dark" })).toEqual({
      data: { motion: "reduced", scale: "1.1", side: "left", mode: "dark" },
      vars: { "--scale": "1.1" },
    })
  })

  it("are read via useConventions() with defaults when unshelled", () => {
    const told: Conventions[] = []
    const Page = () => (told.push(useConventions()), null)
    const given: Conventions = { motion: "reduced", scale: 1.5, side: "left", mode: "dark" }

    renderToString(<Page />)
    renderToString(
      <ConventionsContext.Provider value={given}>
        <Page />
      </ConventionsContext.Provider>
    )
    expect(told).toEqual([conventionsOf(DEFAULTS, light), given])
  })
})
