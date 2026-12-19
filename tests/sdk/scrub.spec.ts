// Unit tests for ScrubInput numeric expression evaluation and clamping

import { describe, expect, it } from "bun:test"
import { clampScrubValue, evaluateNumericExpression } from "../../sdk/ui/components/scrub-input.tsx"

describe("ScrubInput math helpers", () => {
  it("parses direct numbers including negatives and decimals", () => {
    expect(evaluateNumericExpression("120", 10)).toBe(120)
    expect(evaluateNumericExpression("-4.5", 10)).toBe(-4.5)
    expect(evaluateNumericExpression("  0.25 ", 10)).toBe(0.25)
  })

  it("evaluates relative prefix operators against base value", () => {
    expect(evaluateNumericExpression("+16", 100)).toBe(116)
    expect(evaluateNumericExpression("*2", 64)).toBe(128)
    expect(evaluateNumericExpression("/4", 100)).toBe(25)
    expect(evaluateNumericExpression("/0", 100)).toBeNull()
  })

  it("evaluates simple binary arithmetic expressions", () => {
    expect(evaluateNumericExpression("100 + 24", 0)).toBe(124)
    expect(evaluateNumericExpression("360 / 3", 0)).toBe(120)
    expect(evaluateNumericExpression("12 * 1.5", 0)).toBe(18)
    expect(evaluateNumericExpression("50 - 80", 0)).toBe(-30)
    expect(evaluateNumericExpression("not-a-number", 10)).toBeNull()
  })

  it("clamps bounds, rounds precision, and normalizes -0", () => {
    expect(clampScrubValue(150, 0, 100, 0)).toBe(100)
    expect(clampScrubValue(-10, 0, 100, 0)).toBe(0)
    expect(clampScrubValue(1.23456, undefined, undefined, 2)).toBe(1.23)
    expect(Object.is(clampScrubValue(-0, -10, 10, 2), 0)).toBe(true)
  })
})
