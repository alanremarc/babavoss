// Unit specs for the palette's rules: what it lists and in which order, the selected row, typing, going in and up, and paths

import { describe, expect, test } from "bun:test"
import {
  firstLevel,
  firstSelected,
  folderForFile,
  type Level,
  pageLevel,
  paletteGroups,
  type PaletteWorld,
  rowsOf,
  stepRow,
} from "../../frontend/core/palette.ts"
import type { SkillEntry } from "../../frontend/core/skill-entry.ts"
import type { ApiBabaSummary, ApiFolder, ApiPlaceResponse } from "../../sdk/contracts/index.ts"

const AROUND: Level = { kind: "around" }
const VOSS: Level = { kind: "voss" }
const inside = (path: string): Level => ({ kind: "folder", path })
const at = (minute: number): string => new Date(Date.UTC(2026, 11, 23, 10, minute)).toISOString()

const folder = (name: string, more: Partial<ApiFolder> = {}): ApiFolder => ({ name, path: `/work/${name}`, displayPath: `~/${name}`, ...more })
const baba = (babaId: string, homeDir: string, changed: number, more: Partial<ApiBabaSummary> = {}): ApiBabaSummary =>
  ({
    babaId,
    skill: "canvas",
    name: babaId,
    title: `About ${babaId}`,
    homeDir,
    status: "awake",
    saved: true,
    updatedAt: at(changed),
    address: `rocinante/${babaId}`,
    studioUrl: `http://localhost:7777/${babaId}`,
    ...more,
  }) as ApiBabaSummary
const firmware = (skill: string, opensBabas = true): SkillEntry => ({ skill, description: "", opensBabas }) as SkillEntry

const SHOP = "/work/shop"
const MONEY = "/work/money"
const GARDEN = "/work/garden"
const TREE = "/trees/t3-1"
const EMPTY_TREE = "/trees/t3-2"
const REPO = { repoRoot: SHOP }

const WORLD: PaletteWorld = {
  folders: [
    folder("shop", { branch: "main", ...REPO }),
    folder("t3-1", { path: TREE, isWorktree: true, branch: "fix-cart", ...REPO }),
    folder("money"),
    folder("garden"),
  ],
  worktrees: [folder("t3-2", { path: EMPTY_TREE, displayPath: "~/trees/t3-2", isWorktree: true, branch: "try-paypal", ...REPO })],
  babas: [
    baba("bolu", SHOP, 1),
    baba("kiri", SHOP, 2),
    baba("mako", SHOP, 3),
    baba("sleepy", SHOP, 4, { status: "asleep" }),
    baba("lark", TREE, 0, { status: "asleep" }),
    baba("tomo", MONEY, 5),
    baba("rust", GARDEN, 6, { status: "asleep" }),
  ],
  firmware: new Map([
    [SHOP, [firmware("canvas"), firmware("jira", false)]],
    [MONEY, [firmware("ledger")]],
  ]),
  here: SHOP,
  inViewId: "bolu",
  previousId: "kiri",
  usedAt: (id) => (({ bolu: 300, kiri: 200, mako: 100 }) as Record<string, number>)[id] ?? 0,
  openingIds: new Set(),
  vossName: "rocinante",
}

const keys = (world: PaletteWorld, level: Level, query = "", place: ApiPlaceResponse | null = null): readonly string[] =>
  rowsOf(paletteGroups(world, level, query, place)).map((row) => row.key)
const selected = (world: PaletteWorld, level: Level, query = ""): string | null => firstSelected(world, level, query, paletteGroups(world, level, query))

describe("with a baba in view", () => {
  test("its folder comes first, then the worktrees, then the other folders", () => {
    expect(paletteGroups(WORLD, AROUND, "").map((group) => [group.key, group.rows.map((row) => row.key)])).toEqual([
      ["running", ["baba:bolu", "baba:kiri", "baba:mako"]],
      ["asleep", ["baba:sleepy"]],
      ["new", [`new:${SHOP}:canvas`]],
      ["worktrees", [`folder:${TREE}`, `folder:${EMPTY_TREE}`]],
      ["folders", [`folder:${GARDEN}`, `folder:${MONEY}`]],
      ["voss", ["voss"]],
    ])
  })

  test("the key and Enter lead back and forth between two babas", () => {
    expect(selected(WORLD, AROUND)).toBe("baba:kiri")
    expect(selected({ ...WORLD, inViewId: "kiri", previousId: "bolu" }, AROUND)).toBe("baba:bolu")
  })

  test("a previous baba that went to sleep gives way to the next running one, never to a new baba", () => {
    const babas = WORLD.babas.map((b) => (b.babaId === "kiri" ? { ...b, status: "asleep" as const } : b))
    expect(selected({ ...WORLD, babas }, AROUND)).toBe("baba:mako")
    expect(selected({ ...WORLD, babas: [WORLD.babas[0]!] }, AROUND)).toBe("baba:bolu")
  })

  test("many sleeping babas are cut, and typing finds the rest", () => {
    const asleep = Array.from({ length: 9 }, (_, i) => baba(`old-${i}`, SHOP, i, { status: "asleep" }))
    const world = { ...WORLD, babas: asleep }
    const group = paletteGroups(world, AROUND, "").find((g) => g.key === "asleep")!
    expect([group.rows.length, group.more]).toEqual([5, 4])
    expect(keys(world, AROUND, "old-0")).toEqual(["baba:old-0"])
  })
})

describe("with nothing in view", () => {
  const world: PaletteWorld = { ...WORLD, inViewId: null, previousId: null, usedAt: () => 0 }

  test("every folder is listed with what runs for it, the one used last on top, and a worktree under its repository", () => {
    expect(keys(world, VOSS)).toEqual([
      `folder:${GARDEN}`,
      `folder:${MONEY}`,
      "baba:tomo",
      `folder:${SHOP}`,
      "baba:mako",
      "baba:kiri",
      "baba:bolu",
      `folder:${TREE}`,
      "voss",
    ])
    expect(selected(world, VOSS)).toBe(`folder:${GARDEN}`)
  })

  test("a folder is as fresh as the baba used last in it", () => {
    expect(keys({ ...world, usedAt: (id) => (id === "tomo" ? Date.UTC(2027, 0) : 0) }, VOSS)[0]).toBe(`folder:${MONEY}`)
  })
})

describe("typing", () => {
  test("finds a baba by its name, its subject and its firmware, in every folder", () => {
    expect(keys(WORLD, AROUND, "TOMO")).toEqual(["baba:tomo"])
    expect(keys(WORLD, AROUND, "about ki")).toEqual(["baba:kiri"])
    expect(keys(WORLD, AROUND, "canvas")).toEqual(["baba:bolu", "baba:kiri", "baba:mako", "baba:sleepy", `new:${SHOP}:canvas`, "baba:lark", "baba:rust", "baba:tomo"])
  })

  test("finds folders by name, path and branch, and firmware by name", () => {
    expect(keys(WORLD, AROUND, "money")).toContain(`folder:${MONEY}`)
    expect(keys(WORLD, AROUND, "fix cart")).toEqual([`folder:${TREE}`])
    expect(keys(WORLD, AROUND, "paypal")).toEqual([`folder:${EMPTY_TREE}`])
    expect(keys(WORLD, AROUND, "ledg")).toEqual([`new:${MONEY}:ledger`])
  })

  test("keeps the order of the words, and selects the first match", () => {
    expect(keys(WORLD, AROUND, "kiri canvas")).toEqual(["baba:kiri"])
    expect(keys(WORLD, AROUND, "canvas kiri")).toEqual([])
    expect(keys(WORLD, AROUND, "nothing like it")).toEqual([])
    expect(selected(WORLD, AROUND, "canvas")).toBe("baba:bolu")
  })

  test("inside a folder stays in it", () => {
    expect(keys(WORLD, inside(MONEY), "canvas")).toEqual(["baba:tomo"])
  })
})

describe("going in and up", () => {
  test("a folder shows its babas, firmware and worktrees, also one that no baba points at", () => {
    expect(keys(WORLD, inside(MONEY))).toEqual(["baba:tomo", `new:${MONEY}:ledger`])
    expect(keys(WORLD, inside(TREE))).toEqual(["baba:lark", `folder:${SHOP}`, `folder:${EMPTY_TREE}`])
    expect(keys(WORLD, inside(EMPTY_TREE))).toEqual([`folder:${SHOP}`, `folder:${TREE}`])
    expect(keys(WORLD, inside("/work/unheard-of"))).toEqual([])
  })

  test("it opens around the baba, and as a page where its address says", () => {
    expect(firstLevel(SHOP)).toEqual(AROUND)
    expect(firstLevel(null)).toEqual(VOSS)
    expect(pageLevel(MONEY)).toEqual(inside(MONEY))
    expect(pageLevel(null)).toEqual(VOSS)
  })

  test("the arrow keys go around the ends", () => {
    const rows = rowsOf(paletteGroups(WORLD, inside(MONEY), ""))
    expect(stepRow(rows, "baba:tomo", 1)).toBe(`new:${MONEY}:ledger`)
    expect(stepRow(rows, "baba:tomo", -1)).toBe(`new:${MONEY}:ledger`)
    expect(stepRow(rows, null, 1)).toBe("baba:tomo")
    expect(stepRow([], null, 1)).toBeNull()
  })
})

describe("a typed path", () => {
  const place: ApiPlaceResponse = { kind: "folder", path: "/work/new", displayPath: "~/new", name: "new" }
  const file: ApiPlaceResponse = { kind: "firmware", path: "/tmp/dice.js", displayPath: "/tmp/dice.js", name: "dice", description: "Throws dice" }

  test("of a folder offers it with what points there and what can start there", () => {
    const world = { ...WORLD, firmware: new Map([...WORLD.firmware, ["/work/new", [firmware("canvas")]]]) }
    expect(keys(world, AROUND, "~/new", place)).toEqual(["folder:/work/new", "new:/work/new:canvas"])
    expect(keys(world, AROUND, "~/money", { ...place, path: MONEY })).toEqual([`folder:${MONEY}`, "baba:tomo", `new:${MONEY}:ledger`])
  })

  test("of a firmware file offers a baba for the folder gone into, else for the tab's own", () => {
    expect(rowsOf(paletteGroups(WORLD, AROUND, "/tmp/dice.js", file))).toMatchObject([{ kind: "file", into: SHOP, from: "shop" }])
    expect(rowsOf(paletteGroups(WORLD, inside(MONEY), "/tmp/dice.js", file))).toMatchObject([{ kind: "file", into: MONEY, from: "money" }])
    expect(folderForFile({ here: null }, VOSS)).toBeNull()
    expect(keys({ ...WORLD, here: null }, VOSS, "/tmp/dice.js", file)).toEqual([])
  })

  test("offers known folders that begin like it before the voss has answered", () => {
    expect(keys(WORLD, AROUND, "~/mo")).toEqual([`folder:${MONEY}`])
    expect(keys(WORLD, AROUND, "/nowhere")).toEqual([])
  })
})
