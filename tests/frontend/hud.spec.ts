// Unit specs for what the HUD's sheets list, their arrow keys, and the addresses they lead to

import { describe, expect, test } from "bun:test"
import { awakeByHome } from "../../frontend/hud/use-voss.ts"
import { stepOption, type Spot } from "../../frontend/list-row.ts"
import { skillEntriesOf, skillPageOf } from "../../frontend/skill-entry.ts"
import type { SkillSummary } from "../../frontend/skills/salience/index.ts"
import { babaPlace, parseRoute, settingsScopeOf, skillPlace } from "../../frontend/studio-routes.ts"
import type { ApiBabaSummary, ApiSkillSummary } from "../../sdk/contracts/index.ts"

const skill = (name: string, more: Partial<ApiSkillSummary> = {}): ApiSkillSummary =>
  ({ name, description: "", version: "1", mode: "bundled", hasUi: true, bundleSha256: "", capabilities: {}, ...more }) as ApiSkillSummary
const promptware = (slug: string, hasBaba = false): SkillSummary =>
  ({ at: `/skills/${slug}`, slug, title: slug, thesis: `What ${slug} is for`, posture: "", hasBaba }) as SkillSummary
const baba = (babaId: string, of: string): ApiBabaSummary =>
  ({ babaId, skill: of, runtime: "closed", hasSave: true, updatedAt: "2026-12-22T10:00:00Z" }) as ApiBabaSummary

describe("the skills of a home", () => {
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
    expect(skillPageOf(entries[0]!)).toBe("/skills/review")
    expect(skillPageOf(entries[1]!)).toBe("/skills/agent-only/settings")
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

describe("addresses", () => {
  test("a place names one page", () => {
    expect(parseRoute("/")).toEqual({ kind: "home" })
    expect(parseRoute("/audit?x=1")).toEqual({ kind: "audit" })
    expect(parseRoute(babaPlace("review-1"))).toEqual({ kind: "baba", babaId: "review-1" })
    expect(parseRoute("/tasks/review-1")).toEqual({ kind: "baba", babaId: "review-1" })
    expect(parseRoute(skillPlace("review"))).toEqual({ kind: "skill", skill: "review" })
    expect(parseRoute(skillPlace("review", "/audit"))).toEqual({ kind: "skill-audit", skill: "review" })
    expect(parseRoute("/nowhere")).toEqual({ kind: "home" })
  })

  test("the audit of the voss is a page inside the home the tab hosts", () => {
    expect(parseRoute("/audit/voss")).toEqual({ kind: "voss-audit" })
    expect(parseRoute("/audit/other")).toEqual({ kind: "home" })
  })

  test("settings belong to the voss, the home, or one skill", () => {
    expect(settingsScopeOf("/settings")).toEqual({ skill: null })
    expect(settingsScopeOf("/settings/voss")).toEqual({ skill: null, voss: true })
    expect(settingsScopeOf("/settings/other")).toBeNull()
    expect(settingsScopeOf(skillPlace("review", "/settings"))).toEqual({ skill: "review" })
    expect(settingsScopeOf("/skills/review")).toBeNull()
  })
})

describe("the babas awake in each home", () => {
  const awake = (babaId: string, home: string, at: string, runtime = "headless"): ApiBabaSummary =>
    ({ babaId, skill: "notes", runtime, updatedAt: at, studioUrl: `http://localhost:7777/${home}/babas/${babaId}` }) as ApiBabaSummary

  test("are grouped by the home their address names, newest change first", () => {
    const byHome = awakeByHome([
      awake("a", "shop", "2026-12-22T10:00:00Z"),
      awake("b", "shop", "2026-12-22T11:00:00Z", "browser"),
      awake("c", "t3-1af1f227", "2026-12-22T09:00:00Z"),
      awake("d", "shop", "2026-12-22T12:00:00Z", "closed"),
    ])

    expect([...byHome.keys()]).toEqual(["shop", "t3-1af1f227"])
    expect(byHome.get("shop")!.map((b) => b.babaId)).toEqual(["b", "a"])
  })
})
