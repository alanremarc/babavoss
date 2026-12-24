// Spec for the appearance: the chosen mode against the system's color scheme

import { expect, it } from "bun:test"
import { resolveAppearance } from "../../hud/core/appearance.ts"

it("follows the system only in system mode", () => {
  expect(resolveAppearance("system", true)).toBe("dark")
  expect(resolveAppearance("system", false)).toBe("light")
  for (const prefersDark of [true, false]) {
    expect(resolveAppearance("light", prefersDark)).toBe("light")
    expect(resolveAppearance("dark", prefersDark)).toBe("dark")
  }
})
