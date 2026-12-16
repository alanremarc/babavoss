// The microscope's prefs, renamed from `salience.*` to `skills.*`: a person's value kept under the old name is read once.
import { afterAll, beforeAll, describe, expect, it } from "bun:test"
import { readPref, writePref } from "babavoss/ui"
import { skillsPref } from "../ui/prefs.ts"

const stored = new Map<string, string>()
const given = globalThis.sessionStorage

beforeAll(() => {
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) },
  })
})
afterAll(() => {
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: given })
})

describe("a /skills pref", () => {
  it("carries the value kept under its old salience name over to its skills name", () => {
    stored.set("salience.dimMechanics", "0")

    expect(skillsPref("dimMechanics")).toBe("skills.dimMechanics")
    expect(readPref("skills.dimMechanics")).toBe("0")
  })

  it("keeps a value already under its new name, and has none where neither name holds one", () => {
    writePref("skills.framingAxis", "order")
    stored.set("salience.framingAxis", "moments")

    expect(readPref(skillsPref("framingAxis"))).toBe("order")
    expect(readPref(skillsPref("showUnmapped"))).toBeNull()
  })
})
