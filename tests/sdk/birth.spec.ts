// Unit specs for the helpers of a birth rule, and for firmware that brings one

import { expect, test } from "bun:test"
import { defineFirmware, drawsFrom, squareSvg } from "babavoss/core"

test("numbers follow from the seed, the same as the voss draws them", () => {
  const draw = drawsFrom("explorer-07a18b05")
  // backend/internal/core/birth_test.go expects the same numbers of the voss.
  expect([draw(), draw(), draw()].map((n) => n.toFixed(6)).join(" ")).toBe("0.232523 0.788285 0.623284")
})

test("firmware can bring its own birth rule", () => {
  const spec = { form: "born/1", about: { name: "born", description: "A test" }, boot: () => 0, view: (_: unknown, route: string) => ({ route, title: "", facts: {}, actions: [] }), act: () => ({ ok: true }) as const }
  const firmware = defineFirmware({ ...spec, birth: ({ seed, taken }) => ({ name: `${seed} ${taken.length}`, avatar: squareSvg("<g/>") }) })
  expect(firmware.birth?.({ seed: "a", taken: ["b"] })).toEqual({
    name: "a 1",
    avatar: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g/></svg>',
  })
  expect("birth" in defineFirmware(spec)).toBe(false)
})
