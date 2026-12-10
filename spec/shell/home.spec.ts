// Home launcher helpers: path routing to HOME, kebab-case display names, tab grouping, filtering, and keyboard stepping.
import { describe, expect, it } from "bun:test"
import { agentNameOf } from "../../framework/core/session.ts"
import { filterIcons, iconsOf, named, openOf, stepEnabled } from "../../framework/shell/ui/home.ts"
import { HOME, placeOf } from "../../framework/shell/ui/pointing.ts"

describe("home", () => {
  it("is the page at /, and where no tab is", () => {
    expect(placeOf("/")).toEqual({ key: HOME, route: "/" })
    expect(placeOf("/tabs")).toEqual({ key: HOME, route: "/" })
  })

  it("formats kebab-case surface names into display labels", () => {
    expect([named("design-guide"), named("notes"), named("canvas")]).toEqual(["Design Guide", "Notes", "Canvas"])
  })

  it("groups open tabs by surface, formats open/unacknowledged status, filters, and steps across enabled rows", () => {
    const surfaces = [
      { name: "canvas", label: "Canvas", description: "Spatial boards" },
      { name: "files", label: "Files", description: "Project explorer" },
    ]
    const tabs = [{ surface: "files", unacknowledged: true }]
    const icons = iconsOf(surfaces, tabs)

    expect(openOf([])).toBeUndefined()
    expect(openOf([{}])).toBe("Open")
    expect(openOf([{ unacknowledged: true }])).toBe("Not acked")
    expect(filterIcons(icons, "spatial").map((i) => i.surface.name)).toEqual(["canvas"])
    expect(stepEnabled([false, true, false, true], 1, 1)).toBe(3)
    expect(stepEnabled([false, true, false, true], 1, -1)).toBe(3)
  })

  it("derives a deterministic two-word Northern agent name from a session id", () => {
    const a = agentNameOf("146da6cf-4410-4450-902b-be0d949ca051")
    const b = agentNameOf("146da6cf-4410-4450-902b-be0d949ca051")
    const c = agentNameOf("9f8e7d6c-0000-4000-8000-111111111111")

    expect(a).toBe(b)
    expect(a).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
    expect(c).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
    expect(a).not.toBe(c)
  })
})
