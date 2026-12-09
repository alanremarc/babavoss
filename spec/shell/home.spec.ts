// Home, the shell's command-palette page at / and where no tab is open: surface rows, open tabs, broken marks,
// description summaries, search filtering, and keyboard stepping across openable entries.
import { describe, expect, it } from "bun:test"
import { filterIcons, iconsOf, named, openOf, stepEnabled, summaryOf } from "../../framework/shell/ui/home.ts"
import { HOME, placeOf } from "../../framework/shell/ui/pointing.ts"

describe("home", () => {
  it("is the page at /, and where no tab is", () => {
    expect(placeOf("/")).toEqual({ key: HOME, route: "/" })
    expect(placeOf("/tabs")).toEqual({ key: HOME, route: "/" })
  })

  it("lists each surface in order with its open tabs and broken mark", () => {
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

  it("strips the agent-routing Use when clause for palette summaries and filters across name, label, and description", () => {
    expect(summaryOf("Track the session's work as issues. Use when work is asked for.")).toBe("Track the session's work as issues.")
    expect(summaryOf("Plain summary.")).toBe("Plain summary.")

    const items = iconsOf(
      [
        { name: "queue", label: "Queue", description: "Track issues. Use when work is asked for." },
        { name: "design", label: "Design", description: "Inspect transcripts. Use when words change." },
        { name: "settings", label: "Settings", description: "Shell preferences." },
      ],
      []
    )

    expect(filterIcons(items, "").map((i) => i.surface.name)).toEqual(["queue", "design", "settings"])
    expect(filterIcons(items, "  PREF ").map((i) => i.surface.name)).toEqual(["settings"])
    expect(filterIcons(items, "des").map((i) => i.surface.name)).toEqual(["design"])
    expect(filterIcons(items, "nope")).toEqual([])
  })

  it("steps keyboard selection across enabled rows, skipping disabled ones and wrapping cleanly", () => {
    expect(stepEnabled([true, false, true], 0, 1)).toBe(2)
    expect(stepEnabled([true, false, true], 2, 1)).toBe(0)
    expect(stepEnabled([true, false, true], 0, -1)).toBe(2)
    expect(stepEnabled([false, false], 0, 1)).toBe(-1)
    expect(stepEnabled([], 0, 1)).toBe(-1)
  })
})
