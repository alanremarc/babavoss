// The root's places, Skills and Settings, as the baba's / names them: one switch in the header, the same on both, marking where the tab stands.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { TabProvider } from "babavoss/ui"
import { PlaceSwitch } from "../ui/parts.tsx"

const PLACES = [
  { at: "/skills", title: "Skills" },
  { at: "/settings", title: "Settings" },
]

const at = (route: string, places = PLACES) =>
  renderToString(
    <TabProvider address="" baba="babavoss" route={route} active navigate={() => {}}>
      <PlaceSwitch places={places} meta="v1" />
    </TabProvider>
  )
const checked = (html: string) => [...html.matchAll(/aria-checked="true"[^>]*>([^<]+)</g)].map((m) => m[1])

describe("the switch between the root's places", () => {
  it("offers the places / names, in its order, and marks the one the tab stands in", () => {
    expect(checked(at("/skills"))).toEqual(["Skills"])
    expect(checked(at("/skills/review"))).toEqual(["Skills"])
    expect(checked(at("/settings"))).toEqual(["Settings"])
    for (const html of [at("/skills"), at("/settings")]) expect(html.indexOf(">Skills<")).toBeLessThan(html.indexOf(">Settings<"))
  })

  it("offers a place / names beside them, with no change here", () => {
    expect(checked(at("/notes", [...PLACES, { at: "/notes", title: "Notes" }]))).toEqual(["Notes"])
  })

  it("names the place for a reader who cannot see the switch", () => {
    expect(at("/settings")).toContain('<span class="sr-only">Settings</span>')
  })
})
