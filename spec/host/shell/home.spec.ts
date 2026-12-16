// Home: path routing to HOME, kebab-case display names.
import { describe, expect, it } from "bun:test"
import { named } from "../../../host/shell/ui/pages/home.ts"
import { HOME, placeOf } from "../../../host/shell/ui/shell/pointing.ts"

describe("home", () => {
  it("is the page at /, and where no tab is", () => {
    expect(placeOf("/")).toEqual({ key: HOME, route: "/" })
    expect(placeOf("/Files")).toEqual({ key: HOME, route: "/" })
  })

  it("formats kebab-case baba names into display labels", () => {
    expect([named("design-guide"), named("notes"), named("canvas")]).toEqual(["Design Guide", "Notes", "Canvas"])
  })
})
