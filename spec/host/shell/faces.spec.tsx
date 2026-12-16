// Actor faces and the rail: a pinned baba stands first and marked so, and no gear at the rail's foot; no two faces in one
// palette share a colour, and a face drawn outside a palette takes its own deterministic hue.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { Face, Faces, hues, hueOf } from "../../../ui/face.tsx"
import { TooltipProvider } from "../../../ui/kit/components/tooltip.tsx"
import { Rail } from "../../../host/shell/ui/rail/rail.tsx"

describe("the rail", () => {
  it("draws a pinned baba as one never dragged, and nothing at its foot", () => {
    const tabs = [
      { id: "root", label: "Babavoss", icon: null, pinned: true },
      { id: "/notes", label: "Notes", icon: null, unopened: true },
    ]
    const html = renderToString(
      <TooltipProvider>
        <Rail tabs={tabs} active="root" select={() => {}} reorder={() => {}} side="right" />
      </TooltipProvider>
    )

    expect(html).toContain('data-rail-pill="root" data-rail-pinned="true"')
    expect(html).not.toContain('data-rail-pill="/notes" data-rail-pinned')
    expect(html.indexOf('data-rail-pill="root"')).toBeLessThan(html.indexOf('data-rail-pill="/notes"'))
    expect(html).not.toContain("rail-foot")
    expect(html).not.toContain('aria-label="Settings"')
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
