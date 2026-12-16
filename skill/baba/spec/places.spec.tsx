// The root's two places, Skills and Settings: one switch in the header, the same on both, marking where the tab stands.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { TabProvider } from "babavoss/ui"
import { Places } from "../ui/parts.tsx"

const at = (route: string) =>
  renderToString(
    <TabProvider address="" baba="babavoss" route={route} active navigate={() => {}}>
      <Places meta="v1" />
    </TabProvider>
  )
const checked = (html: string) => [...html.matchAll(/aria-checked="true"[^>]*>([^<]+)</g)].map((m) => m[1])

describe("the switch between Skills and Settings", () => {
  it("offers both places, in one order, and marks the one the tab stands at", () => {
    expect(checked(at("/skills"))).toEqual(["Skills"])
    expect(checked(at("/settings"))).toEqual(["Settings"])
    for (const html of [at("/skills"), at("/settings")]) expect(html.indexOf(">Skills<")).toBeLessThan(html.indexOf(">Settings<"))
  })

  it("names the place for a reader who cannot see the switch", () => {
    expect(at("/settings")).toContain('<span class="sr-only">Settings</span>')
  })
})
