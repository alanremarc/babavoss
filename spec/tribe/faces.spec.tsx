// Actor faces and the rail's foot: Settings stands at the rail's foot; no two faces in one palette share a colour, and a
// face drawn outside a palette takes its own deterministic hue.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { Face, Faces, hues, hueOf } from "../../framework/ui/face.tsx"
import { TooltipProvider } from "../../framework/kit/components/tooltip.tsx"
import { Rail } from "../../framework/tribe/ui/rail/rail.tsx"

describe("the rail's foot", () => {
  it("places the Settings gear at the rail's foot", () => {
    const html = renderToString(
      <TooltipProvider>
        <Rail tabs={[]} active="" select={() => {}} side="right" onOpenSettings={() => {}} />
      </TooltipProvider>
    )

    expect(html).toContain('data-slot="rail-foot"')
    expect(html).toContain('data-slot="rail-settings"')
  })
})

describe("faces", () => {
  it("never share a colour in one palette, root included, and keep theirs when another appears", () => {
    const names = ["root", ...Array.from({ length: 11 }, (_, i) => `actor-${i}`)]
    const twelve = hues(names)
    const thirteen = hues([...names, "late-comer"])

    expect(new Set(twelve.values()).size).toBe(12)
    expect(new Set(thirteen.values()).size).toBe(13)
    expect(hues(names.slice(0, 5))).toEqual(new Map(names.slice(0, 5).map((name) => [name, hues(names).get(name)!])))
  })

  it("are drawn from a name alone, in the palette's colour where there is one", () => {
    const palette = new Map([["attacker", 120]])
    const alone = renderToString(<Face name="attacker" size={14} />)
    const placed = renderToString(
      <Faces.Provider value={palette}>
        <Face name="attacker" size={14} />
      </Faces.Provider>
    )

    expect(alone).toContain(`data-hue="${hueOf("attacker")}"`)
    expect(placed).toContain('data-hue="120"')
    expect(alone.replace(/data-hue="[^"]*"|oklch\([^)]*\)/g, "")).toBe(placed.replace(/data-hue="[^"]*"|oklch\([^)]*\)/g, ""))
  })
})
