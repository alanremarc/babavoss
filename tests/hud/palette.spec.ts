// Spec for the palette: its four sections, the previous-session toggle, worktrees, search matches, and the arrow keys

import { describe, expect, it } from "bun:test"
import { buildPalette, selectableRows, stepRow } from "../../hud/core/palette.ts"
import type { Palette, PaletteInput, PaletteSectionId } from "../../hud/core/palette.ts"
import { pushRecent } from "../../hud/core/recents.ts"
import { sessionOf, skillOf, workdirOf } from "./fixtures.ts"

const APP = "/work/app"

function paletteOf(fields: Partial<PaletteInput>): Palette {
  return buildPalette({ sessions: [], skills: [], workdirs: [workdirOf(APP)], worktrees: [], workdir: APP, recent: [], query: "", ...fields })
}

const keysIn = (palette: Palette, id: PaletteSectionId): readonly string[] =>
  palette.sections.find((section) => section.id === id)?.rows.map((row) => row.key) ?? []

describe("sections", () => {
  it("lists the four kinds in order and leaves out empty sections", () => {
    const palette = paletteOf({
      sessions: [sessionOf("one"), sessionOf("two", { status: "idle" })],
      skills: [skillOf("canvas")],
      workdirs: [workdirOf(APP, { repoRoot: APP }), workdirOf("/work/notes")],
      worktrees: [workdirOf("/trees/fix", { repoRoot: APP, isWorktree: true, branch: "fix" })],
    })

    expect(palette.sections.map((section) => section.id)).toEqual(["active", "idle", "worktrees", "search"])
    expect(keysIn(palette, "active")).toEqual(["session:id-one"])
    expect(keysIn(palette, "idle")).toEqual(["session:id-two", "skill:canvas"])
    expect(keysIn(palette, "worktrees")).toEqual(["workdir:/trees/fix"])
    expect(keysIn(palette, "search")).toEqual(["workdir:/work/notes"])
    expect(paletteOf({}).sections).toEqual([])
  })

  it("keeps to the workdir, with sessions that have none", () => {
    const sessions = [sessionOf("here"), sessionOf("there", { workdir: "/work/notes" }), sessionOf("nowhere", { workdir: undefined })]

    expect(keysIn(paletteOf({ sessions }), "active")).toEqual(["session:id-here", "session:id-nowhere"])
    expect(keysIn(paletteOf({ sessions, workdir: undefined }), "active")).toHaveLength(3)
  })

  it("orders sessions by the one in view, then recent use, then the last change", () => {
    const sessions = [
      sessionOf("old"),
      sessionOf("new", { updatedAt: "2026-02-01T00:00:00Z" }),
      sessionOf("used"),
      sessionOf("current"),
    ]
    const palette = paletteOf({ sessions, currentId: "id-current", recent: ["id-current", "id-used"] })

    expect(keysIn(palette, "active")).toEqual(["session:id-current", "session:id-used", "session:id-new", "session:id-old"])
  })

  it("lists a failed session among those without a VM", () => {
    expect(keysIn(paletteOf({ sessions: [sessionOf("bad", { status: "error" })] }), "idle")).toEqual(["session:id-bad"])
  })

  it("cuts a long idle list and counts the rest, but not while typing", () => {
    const sessions = Array.from({ length: 10 }, (_, i) => sessionOf(`idle-${i}`, { status: "idle" }))
    const idle = paletteOf({ sessions }).sections[0]

    expect(idle?.rows).toHaveLength(6)
    expect(idle?.more).toBe(4)
    expect(keysIn(paletteOf({ sessions, query: "idle" }), "idle")).toHaveLength(10)
  })

  it("starts a skill in the workdir, and cannot choose a broken one", () => {
    const palette = paletteOf({ skills: [skillOf("broken", { broken: "syntax error" }), skillOf("canvas")] })

    expect(palette.sections[0]?.rows).toHaveLength(2)
    expect(selectableRows(palette.sections)).toEqual([
      { kind: "skill", key: "skill:canvas", skill: skillOf("canvas"), workdir: APP },
    ])
    expect(palette.selectedKey).toBe("skill:canvas")
  })
})

describe("the first selected row", () => {
  const sessions = [sessionOf("a"), sessionOf("b"), sessionOf("c")]

  it("toggles between two sessions with Enter alone", () => {
    let recent = pushRecent(pushRecent([], "id-a"), "id-b")
    let currentId = "id-b"
    const visited: string[] = []

    for (let i = 0; i < 4; i++) {
      const key = paletteOf({ sessions, recent, currentId }).selectedKey ?? ""
      currentId = key.replace("session:", "")
      recent = pushRecent(recent, currentId)
      visited.push(currentId)
    }

    expect(visited).toEqual(["id-a", "id-b", "id-a", "id-b"])
  })

  it("toggles to an idle session and to one in another workdir", () => {
    const idle = [sessionOf("a", { status: "idle" }), sessionOf("b"), sessionOf("c")]
    const away = [sessionOf("a", { workdir: "/work/notes" }), sessionOf("b")]
    const input = { recent: ["id-b", "id-a"], currentId: "id-b" }

    expect(paletteOf({ ...input, sessions: idle }).selectedKey).toBe("session:id-a")
    const palette = paletteOf({ ...input, sessions: away })
    expect(palette.selectedKey).toBe("session:id-a")
    expect(palette.sections[0]?.rows[1]).toMatchObject({ key: "session:id-a", from: "notes" })
  })

  it("leaves a session of another workdir out once the person moved", () => {
    const palette = paletteOf({
      sessions: [sessionOf("a", { workdir: "/work/notes" }), sessionOf("b")],
      recent: ["id-a"],
      moved: true,
    })

    expect(palette.selectedKey).toBe("session:id-b")
  })

  it("skips a previous session that was removed", () => {
    expect(paletteOf({ sessions, recent: ["id-b", "id-gone", "id-c"], currentId: "id-b" }).selectedKey).toBe("session:id-c")
  })

  it("is the last session when none is in view", () => {
    expect(paletteOf({ sessions, recent: ["id-c", "id-b"] }).selectedKey).toBe("session:id-c")
  })

  it("stays on the session in view when it is alone, so that Enter creates nothing", () => {
    const palette = paletteOf({ sessions: [sessionOf("a")], skills: [skillOf("canvas")], currentId: "id-a", recent: ["id-a"] })

    expect(palette.selectedKey).toBe("session:id-a")
  })

  it("is the best match while typing, where a name counts before a title or a skill", () => {
    const palette = paletteOf({ sessions, recent: ["id-b", "id-a"], currentId: "id-b", query: "c" })
    expect(keysIn(palette, "active")).toEqual(["session:id-c", "session:id-b", "session:id-a"])
    expect(palette.selectedKey).toBe("session:id-c")
    const away = [sessionOf("a"), sessionOf("canva", { workdir: "/work/notes" })]
    expect(paletteOf({ sessions: away, query: "can" }).selectedKey).toBe("session:id-canva")
    expect(paletteOf({ sessions: [sessionOf("kizi"), sessionOf("lomo")], currentId: "id-lomo", query: "kiz" }).selectedKey).toBe("session:id-kizi")
    expect(paletteOf({ sessions, query: "nothing" }).selectedKey).toBeNull()
  })
})

describe("worktrees", () => {
  const app = workdirOf(APP, { repoRoot: APP, isGit: true, branch: "main" })
  const fix = workdirOf("/trees/fix", { repoRoot: APP, isWorktree: true, branch: "fix" })
  const add = workdirOf("/trees/add", { repoRoot: APP, isWorktree: true, branch: "add" })
  const lib = workdirOf("/work/lib", { repoRoot: "/work/lib", isGit: true, branch: "main" })
  const libTree = workdirOf("/trees/lib", { repoRoot: "/work/lib", isWorktree: true, branch: "next" })
  const repos = { workdirs: [lib, fix, app], worktrees: [libTree, add] }

  it("offers the siblings of the workdir, its main checkout first", () => {
    const palette = paletteOf({ ...repos, workdir: fix.path })

    expect(keysIn(palette, "worktrees")).toEqual([`workdir:${APP}`, "workdir:/trees/add"])
    expect(keysIn(palette, "search")).toEqual(["workdir:/work/lib"])
  })

  it("groups every repository when there is no workdir or something is typed", () => {
    expect(keysIn(paletteOf({ ...repos, workdir: undefined }), "worktrees")).toEqual([
      `workdir:${APP}`,
      "workdir:/trees/add",
      "workdir:/trees/fix",
      "workdir:/work/lib",
      "workdir:/trees/lib",
    ])
    expect(keysIn(paletteOf({ ...repos, query: "next" }), "worktrees")).toEqual(["workdir:/trees/lib"])
  })

  it("counts the active sessions of a worktree and drops a missing one", () => {
    const palette = paletteOf({
      workdirs: [app, fix],
      worktrees: [{ ...add, missing: true }],
      sessions: [sessionOf("x", { workdir: fix.path }), sessionOf("y", { workdir: fix.path, status: "idle" })],
    })

    expect(palette.sections.find((section) => section.id === "worktrees")?.rows).toEqual([
      { kind: "workdir", key: "workdir:/trees/fix", workdir: fix, activeSessions: 1 },
    ])
  })
})

describe("matches", () => {
  it("adds what the full-text search found, without repeating a listed session", () => {
    const here = sessionOf("kizi", { title: "Auth flow" })
    const away = sessionOf("lomo", { workdir: "/work/notes" })
    const palette = paletteOf({ sessions: [here, away], query: "auth", matches: [here, away, away] })

    expect(keysIn(palette, "active")).toEqual(["session:id-kizi"])
    expect(keysIn(palette, "search")).toEqual(["session:id-lomo"])
  })

  it("finds a session of another workdir by name before the daemon answers", () => {
    const sessions = [sessionOf("lomo", { workdir: "/work/notes" })]

    expect(keysIn(paletteOf({ sessions, query: "LOM" }), "search")).toEqual(["session:id-lomo"])
  })

  it("ignores matches without a query", () => {
    expect(paletteOf({ matches: [sessionOf("kizi")] }).sections).toEqual([])
  })

  it("needs every typed word, in any order", () => {
    const sessions = [sessionOf("kizi", { title: "Auth flow" }), sessionOf("lomo", { title: "Auth page" })]

    expect(keysIn(paletteOf({ sessions, query: "flow auth" }), "active")).toEqual(["session:id-kizi"])
  })

  it("finds workdirs by path, and offers a full path that is not known yet", () => {
    const workdirs = [workdirOf(APP), workdirOf("/work/notes")]

    expect(keysIn(paletteOf({ workdirs, query: "work/no" }), "search")).toEqual(["workdir:/work/notes"])
    expect(keysIn(paletteOf({ workdirs, query: "/work/notes/" }), "search")).toEqual([])
    expect(keysIn(paletteOf({ workdirs, query: "/work/new" }), "search")).toEqual(["workdir:/work/new"])
  })
})

it("steps around the ends of the list", () => {
  const rows = selectableRows(paletteOf({ sessions: [sessionOf("a"), sessionOf("b")] }).sections)

  expect(stepRow(rows, "session:id-a", 1)).toBe("session:id-b")
  expect(stepRow(rows, "session:id-b", 1)).toBe("session:id-a")
  expect(stepRow(rows, "session:id-a", -1)).toBe("session:id-b")
  expect(stepRow(rows, null, 1)).toBe("session:id-a")
  expect(stepRow([], null, 1)).toBeNull()
})
