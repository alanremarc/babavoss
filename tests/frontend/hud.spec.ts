// Unit specs for the skills of a folder, the keys of the HUD, and the addresses it leads to

import { describe, expect, test } from "bun:test"
import { isPaletteKey, paletteAskedIn, type Spot, stepOption } from "../../frontend/core/keys.ts"
import { skillEntriesOf, skillPageOf } from "../../frontend/core/skill-entry.ts"
import { babaPlace, folderOf, linkOf, parseRoute, placeFrom, placeIn, placeOfLink, settingsScopeOf, skillPlace } from "../../frontend/core/studio-routes.ts"
import type { ApiBabaSummary, ApiSkillSummary, SkillSummary } from "../../sdk/contracts/index.ts"

const skill = (name: string, more: Partial<ApiSkillSummary> = {}): ApiSkillSummary =>
  ({ name, description: "", version: "1", hasUi: true, path: "", paths: {}, ...more }) as ApiSkillSummary
const promptware = (slug: string, hasBlueprint = false): SkillSummary =>
  ({ at: `/-/skills/${slug}`, slug, title: slug, thesis: `What ${slug} is for`, posture: "", hasBlueprint }) as SkillSummary
const baba = (babaId: string, of: string): ApiBabaSummary =>
  ({ babaId, skill: of, status: "asleep", saved: true, updatedAt: "2026-12-22T10:00:00Z" }) as ApiBabaSummary

describe("the skills of a folder", () => {
  const entries = skillEntriesOf(
    [skill("review"), skill("agent-only", { hasUi: false })],
    [promptware("review", true), promptware("jira")],
    [baba("gone-1", "gone"), baba("review-1", "review")],
  )

  test("those that open babas come first, then by name", () => {
    expect(entries.map((e) => [e.skill, e.opensBabas, e.hasBlueprint])).toEqual([
      ["review", true, true],
      ["agent-only", false, true],
      ["gone", false, false],
      ["jira", false, false],
    ])
  })

  test("each keeps its own babas", () => {
    expect(entries[0]!.babas.map((b) => b.babaId)).toEqual(["review-1"])
    expect(entries.find((e) => e.skill === "gone")!.babas).toHaveLength(1)
  })

  test("a skill leads to its promptware, or to its settings when none was read", () => {
    expect(skillPageOf(entries[0]!)).toBe("/-/skills/review")
    expect(skillPageOf(entries[1]!)).toBe("/-/skills/agent-only/settings")
  })
})

describe("arrow keys", () => {
  // Two rows of the whole width, then three options on one line and two on the next.
  const spots: readonly Spot[] = [
    { x: 0, y: 0 },
    { x: 0, y: 28 },
    { x: 0, y: 90 },
    { x: 100, y: 90 },
    { x: 200, y: 91 },
    { x: 0, y: 118 },
    { x: 100, y: 118 },
  ]

  test("up and down move by line, keep the column, and go around the ends", () => {
    expect(stepOption(spots, 0, "ArrowDown")).toBe(1)
    expect(stepOption(spots, 1, "ArrowDown")).toBe(2)
    expect(stepOption(spots, 3, "ArrowDown")).toBe(6)
    expect(stepOption(spots, 4, "ArrowDown")).toBe(6)
    expect(stepOption(spots, 6, "ArrowDown")).toBe(0)
    expect(stepOption(spots, 0, "ArrowUp")).toBe(5)
  })

  test("left and right stay on the line", () => {
    expect(stepOption(spots, 2, "ArrowRight")).toBe(3)
    expect(stepOption(spots, 4, "ArrowRight")).toBe(4)
    expect(stepOption(spots, 2, "ArrowLeft")).toBe(2)
    expect(stepOption(spots, 0, "ArrowRight")).toBe(0)
  })

  test("nothing chosen starts at the top, and an empty list has nothing", () => {
    expect(stepOption(spots, -1, "ArrowDown")).toBe(0)
    expect(stepOption([], 0, "ArrowDown")).toBe(-1)
  })
})

describe("places", () => {
  const SHOP = "/work/my shop"

  test("a place names one page", () => {
    expect(parseRoute("/")).toEqual({ kind: "palette" })
    expect(parseRoute(placeIn("/", SHOP))).toEqual({ kind: "palette" })
    expect(parseRoute("/-/audit?x=1")).toEqual({ kind: "audit" })
    expect(parseRoute(babaPlace("review-1"))).toEqual({ kind: "baba", babaId: "review-1" })
    expect(parseRoute(skillPlace("review"))).toEqual({ kind: "skill", skill: "review" })
    expect(parseRoute(placeIn(skillPlace("review", "/audit"), SHOP))).toEqual({ kind: "skill-audit", skill: "review" })
    expect(parseRoute("/-/nowhere")).toEqual({ kind: "palette" })
  })

  test("a baba can have the name of a page", () => {
    expect(parseRoute("/audit")).toEqual({ kind: "baba", babaId: "audit" })
    expect(settingsScopeOf("/settings")).toBeNull()
  })

  test("settings belong to Studio or to one skill", () => {
    expect(settingsScopeOf("/-/settings")).toEqual({ skill: null })
    expect(settingsScopeOf("/-/settings/other")).toBeNull()
    expect(settingsScopeOf(placeIn(skillPlace("review", "/settings"), SHOP))).toEqual({ skill: "review" })
    expect(settingsScopeOf(skillPlace("review"))).toBeNull()
  })

  test("a place says which folder it is about", () => {
    expect(placeIn("/-/audit", SHOP)).toBe("/-/audit?folder=/work/my%20shop")
    expect(folderOf(placeIn("/-/audit", SHOP))).toBe(SHOP)
    expect(folderOf("/-/audit")).toBeNull()
    expect(placeIn(placeIn("/", SHOP), null)).toBe("/")
  })

  test("the pages of a skill, and the way up from them, stay with its folder", () => {
    const from = placeIn(skillPlace("review"), SHOP)
    expect(placeFrom(from, skillPlace("review", "/audit"))).toBe(placeIn(skillPlace("review", "/audit"), SHOP))
    expect(placeFrom(from, "/")).toBe(placeIn("/", SHOP))
    expect(placeFrom(from, placeIn("/", "/other"))).toBe(placeIn("/", "/other"))
    expect(placeFrom(from, "/-/audit")).toBe("/-/audit")
    expect(placeFrom(placeIn("/", SHOP), "/")).toBe("/")
  })
})

describe("links by name", () => {
  const at = (babaId: string, path: string) => ({ babaId, studioUrl: `http://localhost:7777${path}` })
  const babas = [at("canvas-1a2b", "/bolu"), at("canvas-3c4d", "/canvas-3c4d"), at("notes-5e6f", "/audit")]

  test("a baba is linked as the voss wrote it", () => {
    expect(babas.map(linkOf)).toEqual(["/bolu", "/canvas-3c4d", "/audit"])
    expect(linkOf({ babaId: "canvas-1a2b", studioUrl: "" })).toBe("/canvas-1a2b")
  })

  test("a name leads to its baba, however it is written, and an id goes on working", () => {
    expect(placeOfLink("/bolu", babas)).toBe("/canvas-1a2b")
    expect(placeOfLink("/Bolu?x=1", babas)).toBe("/canvas-1a2b")
    expect(placeOfLink("/canvas-1a2b", babas)).toBe("/canvas-1a2b")
    expect(placeOfLink("/audit", babas)).toBe("/notes-5e6f")
  })

  test("the pages of Studio stay what they are, and an unknown name leads nowhere", () => {
    for (const page of ["/", "/?folder=/work", "/-/audit?folder=/work", "/-/settings", "/-/skills/review"]) {
      expect(placeOfLink(page, babas)).toBe(page)
    }
    expect(placeOfLink("/nobody", babas)).toBeNull()
    expect(placeOfLink("/shop/bolu", babas)).toBeNull()
  })
})

describe("the key of the palette", () => {
  const press = (key: string, more: object = {}) => isPaletteKey({ key, code: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...more })

  test("is Ctrl K or ⌘ K and nothing near it", () => {
    expect(press("k", { ctrlKey: true })).toBe(true)
    expect(press("K", { metaKey: true })).toBe(true)
    expect(press("k")).toBe(false)
    expect(press("k", { ctrlKey: true, metaKey: true })).toBe(false)
    expect(press("K", { ctrlKey: true, shiftKey: true })).toBe(false)
    expect(press("k", { ctrlKey: true, altKey: true })).toBe(false)
    expect(press("j", { ctrlKey: true })).toBe(false)
  })

  test("is known by its place on a layout without Latin letters, and by its letter on one that moves them", () => {
    expect(press("л", { ctrlKey: true, code: "KeyK" })).toBe(true)
    expect(press("t", { ctrlKey: true, code: "KeyK" })).toBe(false)
  })

  test("comes out of a baba's frame as one message of one shape", () => {
    expect(paletteAskedIn({ type: "baba:palette", babaId: "canvas-1" })).toBe("canvas-1")
    for (const other of [null, "baba:palette", {}, { type: "baba:palette" }, { type: "baba:palette", babaId: 1 }, { type: "other", babaId: "canvas-1" }]) {
      expect(paletteAskedIn(other)).toBeNull()
    }
  })
})
