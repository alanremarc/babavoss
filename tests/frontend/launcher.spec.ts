// Unit tests for the launcher: what needs a workspace, what a click continues, tile slots, and search order

import { describe, expect, it } from "bun:test"
import type { ApiProjectSummary, ApiTaskSummary } from "../../sdk/contracts/index.ts"
import {
  buildCatalog,
  keyOf,
  latestTasks,
  pinnedTargets,
  placeLabel,
  searchTargets,
  suggestTargets,
  targetKey,
  togglePin,
} from "../../frontend/launcher.ts"

function project(name: string, own: Readonly<Record<string, number>>, more: Partial<ApiProjectSummary> = {}): ApiProjectSummary {
  return {
    slug: name,
    name,
    path: `/work/${name}`,
    addedAt: "",
    lastSeenAt: "",
    exists: true,
    skillCount: Object.keys(own).length + 1,
    programs: [
      ...Object.entries(own).map(([skill, uses]) => ({ name: skill, source: "project" as const, uses })),
      ...(own.explorer === undefined ? [{ name: "explorer", source: "global" as const, uses: name === "money" ? 3 : 0 }] : []),
    ],
    openTasks: 0,
    savedTasks: 0,
    ...more,
  }
}

function task(taskId: string, skill: string, dir: string, updatedAt: string): ApiTaskSummary {
  return {
    taskId,
    skill,
    projectDir: `/work/${dir}`,
    runtime: "closed",
    gen: 0,
    route: "/",
    url: "",
    studioUrl: "",
    updatedAt,
    hasSave: true,
  }
}

const PROJECTS = [
  project("shop", { "mr-review": 9, deploys: 0 }),
  project("money", { taxes: 0 }),
  project("wt", { "mr-review": 0, deploys: 0 }, { isWorktree: true, repoRoot: "/work/shop", branch: "fix-cart" }),
  project("vlad", {}, { displayPath: "~" }),
]
const CATALOG = buildCatalog(PROJECTS)
const TASKS = [
  task("a", "mr-review", "shop", "2026-12-20"),
  task("b", "mr-review", "shop", "2026-12-21"),
]
const names = (targets: ReturnType<typeof searchTargets>) => targets.map((t) => `${t.skill}@${placeLabel(t.project)}`)

describe("launcher catalog", () => {
  it("lists a program once under its repository, and asks where only for shared ones", () => {
    expect(CATALOG.rows.map((r) => [r.project.name, r.programs.map((p) => p.skill)])).toEqual([
      ["money", ["taxes"]],
      ["shop", ["deploys", "mr-review"]],
    ])
    expect(CATALOG.shared.map((s) => [s.skill, s.places.map((p) => placeLabel(p.project))])).toEqual([
      ["explorer", ["home", "money", "shop", "shop / fix-cart"]],
    ])
    expect(CATALOG.rest.map(placeLabel)).toEqual(["home", "shop / fix-cart"])
  })

  it("keeps a shared program shared when one workspace carries its own copy", () => {
    const catalog = buildCatalog([...PROJECTS, project("source", { explorer: 1 })])
    expect(catalog.rows.map((r) => r.project.name)).not.toContain("source")
    expect(catalog.shared[0]?.places.map((p) => p.project.name)).toContain("source")
  })
})

describe("launcher tiles", () => {
  it("continues the task that changed last", () => {
    expect(latestTasks(TASKS).get(targetKey("mr-review", "/work/shop"))?.taskId).toBe("b")
  })

  it("puts pins first, in pin order, and skips a pin whose workspace is gone", () => {
    const pins = [
      { skill: "taxes", projectDir: "/work/money" },
      { skill: "lost", projectDir: "/work/gone" },
      { skill: "deploys", projectDir: "/work/shop" },
    ]
    expect(names(pinnedTargets(CATALOG.targets, pins))).toEqual(["taxes@money", "deploys@shop"])
  })

  it("suggests used programs by use, without moving the ones already shown", () => {
    const fresh = suggestTargets(CATALOG.targets, [], [])
    expect(names(fresh)).toEqual(["mr-review@shop", "explorer@money"])

    const shown = [...fresh].reverse().map(keyOf)
    expect(names(suggestTargets(CATALOG.targets, [], shown))).toEqual(["explorer@money", "mr-review@shop"])
    expect(names(suggestTargets(CATALOG.targets, [fresh[0]!], shown))).toEqual(["explorer@money"])
  })

  it("pins and unpins one program of one workspace", () => {
    const target = CATALOG.targets.find((t) => t.skill === "taxes")!
    const pins = togglePin([], target)
    expect(pins).toEqual([{ skill: "taxes", projectDir: "/work/money" }])
    expect(togglePin(pins, target)).toEqual([])
  })
})

describe("launcher search", () => {
  it("matches words across program and workspace", () => {
    expect(names(searchTargets(CATALOG.targets, "exp mon", []))).toEqual(["explorer@money"])
    expect(names(searchTargets(CATALOG.targets, "dep fix", []))).toEqual(["deploys@shop / fix-cart"])
    expect(searchTargets(CATALOG.targets, "  ", [])).toEqual([])
  })

  it("ranks a program's name over its workspace, then pins, then use", () => {
    expect(names(searchTargets(CATALOG.targets, "mr", []))[0]).toBe("mr-review@shop")
    const pins = [{ skill: "explorer", projectDir: "/work/vlad" }]
    expect(names(searchTargets(CATALOG.targets, "explorer", pins)).slice(0, 2)).toEqual([
      "explorer@home",
      "explorer@money",
    ])
  })
})
