// Spec for places and the launcher: names, order, groups, the way back, search, and the arrow keys

import { describe, expect, it } from "bun:test"
import { buildLauncher, programsAt, selectableRows, stepRow, typedPath } from "../../hud/core/launcher.ts"
import type { Launcher, LauncherGroup, LauncherInput } from "../../hud/core/launcher.ts"
import { ANYWHERE, placesOf, placeText } from "../../hud/core/places.ts"
import type { PlacesInput } from "../../hud/core/places.ts"
import { pushRecent } from "../../hud/core/recents.ts"
import { isUnseen, labelOf, lastUsed, markSeen, pruneSeen, troubleOf } from "../../hud/core/sessions.ts"
import { sessionOf, skillOf, workdirOf } from "./fixtures.ts"

const APP = "/work/app"
const app = workdirOf(APP, { repoRoot: APP, isGit: true, branch: "main" })
const fix = workdirOf("/trees/t1", { repoRoot: APP, isWorktree: true, branch: "fix/login" })
const add = workdirOf("/trees/t2", { repoRoot: APP, isWorktree: true, branch: "add" })
const notes = workdirOf("/work/notes")

const places = (fields: Partial<PlacesInput>) => placesOf({ workdirs: [], worktrees: [], sessions: [], ...fields })

function launcherOf({ at = APP, ...fields }: Partial<LauncherInput> & { readonly at?: string }): Launcher {
  const sessions = fields.sessions ?? []
  const all = placesOf({ workdirs: [app, notes], worktrees: [fix, add], sessions })

  return buildLauncher({
    places: all,
    sessions,
    skillsIn: new Map(),
    place: all.find((place) => place.key === at),
    recent: [],
    query: "",
    ...fields,
  })
}

const keysIn = (launcher: Launcher, id: LauncherGroup["id"]): readonly string[] =>
  launcher.groups.find((group) => group.id === id)?.rows.map((row) => row.key) ?? []

describe("places", () => {
  it("are named by repository, with a branch only when there are several checkouts", () => {
    expect(places({ workdirs: [app] }).map(placeText)).toEqual(["app"])
    expect(places({ workdirs: [notes, app], worktrees: [fix, add] }).map(placeText)).toEqual([
      "app main",
      "app add",
      "app fix/login",
      "notes",
    ])
  })

  it("keep one order and one hue however they are used", () => {
    const one = places({ workdirs: [app, notes], worktrees: [fix, add] })
    const other = places({
      workdirs: [notes, fix, add],
      worktrees: [app],
      sessions: [sessionOf("x", { workdir: fix.path })],
    })

    expect(other.map((place) => [place.key, place.hue])).toEqual(one.map((place) => [place.key, place.hue]))
    expect(one[0]?.hue).toBe(one[1]?.hue as number)
    expect(one[0]?.hue).not.toBe(one[3]?.hue as number)
  })

  it("are listed when they have sessions, are a main checkout, or were chosen", () => {
    const listed = (fields: Partial<PlacesInput>) =>
      places({ workdirs: [app], worktrees: [fix, add], ...fields })
        .filter((place) => place.isListed)
        .map((place) => place.key)

    expect(listed({})).toEqual([APP])
    expect(listed({ sessions: [sessionOf("x", { workdir: fix.path })], chosen: add.path })).toEqual([
      APP,
      add.path,
      fix.path,
    ])
  })

  it("say where a deeper directory lies, and tell two repositories of one name apart", () => {
    const deep = workdirOf(`${APP}/api`, { repoRoot: APP, branch: "main" })
    const twin = workdirOf("/client/app", { repoRoot: "/client/app", branch: "main" })

    expect(places({ workdirs: [app, deep] }).map(placeText)).toEqual(["app", "app/api"])
    expect(places({ workdirs: [app, twin] }).map(placeText)).toEqual(["client/app", "work/app"])
  })

  it("stay while a session needs them: a directory that is gone, and none at all", () => {
    const gone = { ...notes, missing: true }

    expect(places({ workdirs: [app, gone] }).map((place) => place.key)).toEqual([APP])
    const kept = places({
      workdirs: [app, gone],
      sessions: [sessionOf("x", { workdir: notes.path }), sessionOf("y", { workdir: undefined })],
    })
    expect(kept.map((place) => [place.key, place.isMissing])).toEqual([
      [APP, false],
      [notes.path, true],
      [ANYWHERE, false],
    ])
    expect(places({}).map((place) => place.name)).toEqual(["Anywhere"])
  })
})

describe("a place", () => {
  const skillsIn = new Map([
    [
      APP,
      [skillOf("canvas"), skillOf("jira"), skillOf("mail", { local: false }), skillOf("bad", { broken: "syntax" })],
    ],
  ])

  it("lists its sessions by program and age, then its programs: its own before the shared ones", () => {
    const sessions = [
      sessionOf("new", { createdAt: "2026-02-01T00:00:00Z", updatedAt: "2026-03-01T00:00:00Z" }),
      sessionOf("away", { workdir: notes.path }),
      sessionOf("old"),
    ]
    const launcher = launcherOf({ sessions, skillsIn, currentId: "id-new", recent: ["id-new"] })

    expect(keysIn(launcher, "sessions")).toEqual(["session:id-old", "session:id-new"])
    expect(keysIn(launcher, "start")).toEqual([`start:${APP}:canvas`, `start:${APP}:jira`, `start:${APP}:bad`])
    expect(keysIn(launcher, "others")).toEqual([`start:${APP}:mail`])
    expect(selectableRows(launcher.groups).map((row) => row.key)).not.toContain(`start:${APP}:bad`)
  })

  it("has every program to start, those in use and its own first", () => {
    const [main] = placesOf({ workdirs: [app], worktrees: [], sessions: [] })
    if (!main) throw new Error("no place")
    const names = (sessions: Parameters<typeof programsAt>[1]) => {
      const { near, others } = programsAt(main, sessions, skillsIn)

      return [near.map((skill) => skill.name), others.map((skill) => skill.name)]
    }

    expect(names([sessionOf("a")])).toEqual([["canvas", "jira", "bad"], ["mail"]])
    expect(names([sessionOf("b", { skill: "mail" })])).toEqual([["canvas", "jira", "mail", "bad"], []])
  })

  it("keeps closed sessions apart, until they are asked for", () => {
    const sessions = [
      sessionOf("a"),
      sessionOf("b", { closed: true, updatedAt: "2026-02-01T00:00:00Z" }),
      sessionOf("c", { closed: true, updatedAt: "2026-03-01T00:00:00Z" }),
    ]
    const folded = launcherOf({ sessions, recent: ["id-b", "id-a"] })

    expect(keysIn(folded, "sessions")).toEqual(["session:id-a"])
    expect(keysIn(folded, "closed")).toEqual([])
    expect(folded.selectedKey).toBe("session:id-a")
    expect(keysIn(launcherOf({ sessions, showsClosed: true }), "closed")).toEqual(["session:id-c", "session:id-b"])

    const found = launcherOf({ sessions, query: "canvas" })
    expect(keysIn(found, "sessions")).toEqual(["session:id-a"])
    expect(keysIn(found, "closed")).toEqual(["session:id-b", "session:id-c"])
  })

  it("is not listed for its closed sessions alone, and search still finds it", () => {
    const [, tree] = placesOf({
      workdirs: [app],
      worktrees: [fix],
      sessions: [sessionOf("a", { workdir: fix.path, closed: true })],
    })

    expect([tree?.key, tree?.isListed]).toEqual([fix.path, false])
    const kept = placesOf({
      workdirs: [{ ...notes, missing: true }],
      worktrees: [],
      sessions: [sessionOf("a", { workdir: notes.path, closed: true })],
    })
    expect(kept.map((place) => place.key)).toEqual([notes.path])
  })

  it("keeps a session whose program is gone, and starts nothing where the directory is", () => {
    const sessions = [sessionOf("x", { skill: "lost", workdir: notes.path })]
    const [gone] = placesOf({ workdirs: [{ ...notes, missing: true }], worktrees: [], sessions })
    if (!gone) throw new Error("no place")
    const launcher = buildLauncher({
      places: [gone],
      sessions,
      skillsIn: new Map([[notes.path, [skillOf("canvas")]]]),
      place: gone,
      recent: [],
      query: "",
    })

    expect(launcher.groups.flatMap((group) => group.rows.map((row) => row.key))).toEqual(["session:id-x"])
    expect(programsAt(gone, sessions, new Map([[notes.path, [skillOf("canvas")]]]))).toEqual({ near: [], others: [] })
  })
})

describe("the way back", () => {
  const sessions = [sessionOf("a"), sessionOf("b"), sessionOf("c", { workdir: notes.path })]

  it("toggles between two sessions with Enter alone, also across places", () => {
    for (const [one, two] of [
      ["id-a", "id-b"],
      ["id-a", "id-c"],
    ] as const) {
      let recent = pushRecent(pushRecent([], one), two)
      let currentId: string = two
      const visited: string[] = []
      for (let i = 0; i < 4; i++) {
        const at = sessions.find((session) => session.sessionId === currentId)?.workdir ?? ""
        currentId = (launcherOf({ sessions, recent, currentId, at }).selectedKey ?? "").replace("session:", "")
        recent = pushRecent(recent, currentId)
        visited.push(currentId)
      }
      expect(visited).toEqual([one, two, one, two])
    }
  })

  it("stands above only when it leads to another place, and only where the person came from", () => {
    const from = { sessions, currentId: "id-a", recent: ["id-a", "id-c"] }

    expect(keysIn(launcherOf(from), "back")).toEqual(["session:id-c"])
    expect(keysIn(launcherOf({ ...from, at: fix.path }), "back")).toEqual([])
    expect(keysIn(launcherOf({ ...from, recent: ["id-a", "id-b"] }), "back")).toEqual([])
  })

  it("skips a session that is gone, and starts nothing by accident", () => {
    expect(launcherOf({ sessions, currentId: "id-a", recent: ["id-a", "id-gone", "id-b"] }).selectedKey).toBe(
      "session:id-b"
    )
    const alone = {
      sessions: [sessionOf("a")],
      skillsIn: new Map([[APP, [skillOf("jira")]]]),
      currentId: "id-a",
      recent: ["id-a"],
    }
    expect(launcherOf(alone).selectedKey).toBe("session:id-a")
  })
})

describe("a search", () => {
  const sessions = [
    sessionOf("kizi", { title: "Auth flow" }),
    sessionOf("lomo", { title: "Auth page", workdir: fix.path }),
    sessionOf("deploys", { skill: "deploys", workdir: notes.path }),
  ]
  const programs = [skillOf("canvas"), skillOf("jira")]
  const skillsIn = new Map([
    [APP, programs],
    [fix.path, programs],
    [notes.path, [skillOf("canvas", { local: false })]],
  ])

  it("needs every word, in any part of the address and in any order", () => {
    expect(keysIn(launcherOf({ sessions, query: "auth fix" }), "sessions")).toEqual(["session:id-lomo"])
    expect(keysIn(launcherOf({ sessions, query: "flow APP" }), "sessions")).toEqual(["session:id-kizi"])
    expect(launcherOf({ sessions, query: "nothing" }).selectedKey).toBeNull()
  })

  it("puts names that begin like the words first", () => {
    const named = [sessionOf("a", { title: "Undeployed" }), ...sessions]

    expect(keysIn(launcherOf({ sessions: named, query: "dep" }), "sessions")).toEqual([
      "session:id-deploys",
      "session:id-a",
    ])
  })

  it("offers programs here and where the words say, and a repository means its main checkout", () => {
    expect(keysIn(launcherOf({ sessions, skillsIn, query: "jira" }), "start")).toEqual([`start:${APP}:jira`])
    expect(keysIn(launcherOf({ sessions, skillsIn, query: "fix jira" }), "start")).toEqual([`start:${fix.path}:jira`])
    expect(keysIn(launcherOf({ sessions, skillsIn, at: notes.path, query: "app jira" }), "start")).toEqual([
      `start:${APP}:jira`,
    ])
  })

  it("adds what the full-text search found, once", () => {
    const [kizi, , deploys] = sessions
    const launcher = launcherOf({
      sessions,
      query: "auth",
      matches: [kizi, deploys, deploys].flatMap((match) => match ?? []),
    })

    expect(keysIn(launcher, "sessions")).toEqual(["session:id-kizi", "session:id-lomo", "session:id-deploys"])
  })

  it("finds places, also the ones that are not listed, and takes the path of a new one", () => {
    expect(keysIn(launcherOf({ query: "add" }), "places")).toEqual([`place:${add.path}`])
    const all = placesOf({ workdirs: [app], worktrees: [], sessions: [] })
    expect([typedPath("/work/new/", all), typedPath(APP, all), typedPath("new", all)]).toEqual([
      "/work/new",
      null,
      null,
    ])
  })
})

describe("a session in a list", () => {
  it("is told apart by its title without the program, or by its name", () => {
    const label = (title: string, skill = "orderscan", name = "kizi") => labelOf(sessionOf(name, { title, skill }))

    expect(label("Order Scan: Acme GmbH")).toBe("Acme GmbH")
    expect(label("Orders: March")).toBe("Orders: March")
    expect(label("Order Scan")).toBe("kizi")
    expect(label("Deploys", "deploys", "deploys")).toBe("")
    expect(label("")).toBe("kizi")
  })

  it("says what is wrong only when it cannot be used", () => {
    const idle = sessionOf("a", { status: "idle" })

    expect(troubleOf(idle, undefined)).toBeNull()
    expect(troubleOf(idle, [skillOf("canvas")])).toBeNull()
    expect(troubleOf(idle, [])).toBe("Program missing")
    expect(troubleOf(idle, [skillOf("canvas", { broken: "x" })])).toBe("Program broken")
    expect(troubleOf(sessionOf("a", { status: "error" }), [skillOf("canvas")])).toBe("Cannot run")
  })

  it("is unseen when it is new or has moved on", () => {
    const [a, b] = [sessionOf("a", { gen: 2 }), sessionOf("b", { gen: 0 })]
    const seen = markSeen({}, [a])

    expect([isUnseen(a, seen), isUnseen({ ...a, gen: 3 }, seen), isUnseen(b, seen)]).toEqual([false, true, true])
    expect(markSeen(seen, [a])).toBe(seen)
    expect(pruneSeen(markSeen(seen, [b]), [b])).toEqual({ "id-b": 0 })
  })

  it("is the last used one that a move to another place opens", () => {
    const [a, b] = [sessionOf("a"), sessionOf("b", { updatedAt: "2026-02-01T00:00:00Z" })]

    expect(lastUsed([a, b], [])).toBe(b)
    expect(lastUsed([a, b], ["id-a"])).toBe(a)
    expect(lastUsed([], [])).toBeUndefined()
  })
})

it("steps around the ends of the list", () => {
  const rows = selectableRows(launcherOf({ sessions: [sessionOf("a"), sessionOf("b")] }).groups)

  expect(stepRow(rows, "session:id-a", 1)).toBe("session:id-b")
  expect(stepRow(rows, "session:id-b", 1)).toBe("session:id-a")
  expect(stepRow(rows, "session:id-a", -1)).toBe("session:id-b")
  expect(stepRow(rows, null, 1)).toBe("session:id-a")
  expect(stepRow([], null, 1)).toBeNull()
})
