// Home, the shell's own desktop page at / and where no tab is open: an icon per surface with its open tabs and broken mark.
import { describe, expect, it } from "bun:test"
import { iconsOf, named, openOf } from "../../framework/shell/ui/home.ts"
import { HOME, placeOf } from "../../framework/shell/ui/pointing.ts"

describe("home", () => {
  it("is the page at /, and where no tab is", () => {
    expect(placeOf("/")).toEqual({ key: HOME, route: "/" })
    expect(placeOf("/tabs")).toEqual({ key: HOME, route: "/" })
  })

  it("is a desktop of a surface each, in the order given, with its open tabs and broken mark", () => {
    const icons = iconsOf(
      [{ name: "queue" }, { name: "lab" }, { name: "notes" }],
      [
        { at: "/tabs/4", surface: "lab" },
        { at: "/queue", surface: "queue" },
        { at: "/lab", surface: "lab", mark: "broken" as const },
      ]
    )

    expect(icons.map((i) => [i.surface.name, i.tabs.map((t) => t.at), i.mark])).toEqual([
      ["queue", ["/queue"], undefined],
      ["lab", ["/tabs/4", "/lab"], "broken"],
      ["notes", [], undefined],
    ])
    expect([openOf(0), openOf(1), openOf(2)]).toEqual([undefined, "Open", "2 tabs"])
    expect([named("design-guide"), named("notes")]).toEqual(["Design Guide", "Notes"])
  })
})
