// The same picker resolves named views, personal pins and recent visits.
import { expect, test } from "bun:test"
import { choices, library, rank } from "../../hud/core/library.ts"
import { viewFrame } from "../../hud/core/view-path.ts"
import { atPlace, directory, navigationChoices, placeFor, selection, withWorktrees } from "../../hud/core/directory.ts"
import type { LibraryRecord } from "../../hud/contracts/library.ts"
const app = {
  id: "project/repository/deployment",
  path: "/babavoss/deployment",
  title: "Deployment",
  views: [
    { title: "Latest release", query: "" },
    { title: "Failed releases", query: "result=failure" },
  ],
}
const url = app.path + "?result=failure"
const rows: LibraryRecord[] = [
  { kind: "bookmark", stamp: 1, key: url, value: { title: "Check releases" } },
  { kind: "visit", stamp: 2, key: url, value: { title: "Old title" } },
  { kind: "visit", stamp: 3, key: app.path + "?run=12", value: { title: "Build 12" } },
]
test("a pin replaces the same recent result and survives a missing baba", () => {
  const model = library([app], rows)
  expect(model.view(url).app).toBe(app)
  expect(model.pinned[0]?.title).toBe("Check releases")
  expect(model.recent.map((v) => v.title)).toEqual(["Build 12"])
  expect(library([app], []).view(url).title).toBe("Failed releases")
  expect(library([], rows).pinned[0]?.title).toBe("Check releases")
  expect(choices(model, "").map((g) => g.title)).toEqual(["Pinned", "Recent", "Babas"])
  expect(choices(model, "", app).map((g) => g.items.length)).toEqual([1, 1, 1])
})
test("the HUD can find dynamic and static babas independently of where they are installed", () => {
  const face = { id: "project/expressions/face", path: "/babavoss/face", title: "Face", dynamic: true }
  const model = library([app, face], [])
  expect(choices(model, "dynamic")[0]?.items).toMatchObject([{ type: "baba", app: face }])
  expect(choices(model, "static")[0]?.items).toMatchObject([{ type: "baba", app }])
})
test("search reaches unvisited named views and older visits", () => {
  const model = library(
    [app],
    Array.from({ length: 9 }, (_, i) => ({
      kind: "visit",
      stamp: 20 - i,
      key: app.path + "?run=" + i,
      value: { title: "Build " + i },
    }))
  )
  expect(choices(model, "", app).find((g) => g.title === "Recent")?.items.length).toBe(6)
  expect(choices(model, "build 8")[0]?.title).toBe("Recent")
  expect(choices(model, "deployment failed")[0]?.items[0]).toMatchObject({ type: "view", view: { url } })
})

test("Home and Settings come from the registered application and remain searchable when pinned", () => {
  const home = {
    id: "voss/home",
    path: "/",
    title: "Baba Voss",
    views: [
      { title: "Home", query: "" },
      { title: "Settings", query: "view=settings" },
    ],
  }
  const settings = "/settings"
  const empty = library([home], [])
  expect(choices(empty, "")).toEqual([])
  expect(choices(empty, "voss home")).toEqual([])
  expect(library([], []).view(settings).app).toBeUndefined()
  const model = library([home, app], [{ kind: "bookmark", key: settings, stamp: 1, value: { title: "My version" } }])
  expect(model.pinned[0]).toMatchObject({ title: "My version", app: home })
  expect(choices(model, "settings").flatMap((g) => g.items)).toHaveLength(1)
  expect(choices(model, "home", app)).toEqual([])
})

test("project framing narrows all lists and never falls back to all work", () => {
  const personal = { id: "personal/notes/books", path: "/personal/books", title: "Books" }
  const env = { apps: [personal, app], projects: { babavoss: "project", empty: "empty" }, records: rows }
  expect(selection({ project: "babavoss" }, env).model?.apps).toEqual([app])
  expect(selection({ project: "empty" }, env).model?.apps).toEqual([])
  const own = selection({ scope: "personal" }, env).model
  expect(own?.apps).toEqual([personal])
  expect(own?.pinned).toEqual([])
  expect(own?.recent).toEqual([])
  for (const frame of [
    { project: "missing" },
    { project: "constructor" },
    { scope: "other" },
    { project: ["a", "b"] },
    { project: "babavoss", scope: "personal" },
    { view: "bad" },
  ]) {
    expect(selection(frame, env).model).toBeUndefined()
  }
})

test("the selected location lists each baba once and search reaches all locations", () => {
  const personal = { id: "personal/notes/books", path: "/personal/books", title: "Books" }
  const home = { id: "voss/home", path: "/", title: "Baba Voss" }
  const apps = [home, app, personal]
  const model = library(apps, rows)
  const places = directory({ apps, projects: { babavoss: "project" } })
  const place = placeFor(url, places)
  const picker = { model, place, places, query: "" }
  const { groups } = navigationChoices(picker)
  expect(groups.map((g) => g.title)).toEqual(["Pinned", "Recent", "Babas"])
  expect(groups.at(-1)?.items).toEqual([{ type: "baba", app, more: true }])
  expect(navigationChoices({ ...picker, query: "books" }).groups.length).toBeGreaterThan(0)
  expect(navigationChoices({ ...picker, query: "failed" }).groups.flatMap((g) => g.items)).toHaveLength(1)
  expect(navigationChoices({ ...picker, scope: app }).groups.map((g) => g.title)).toEqual(["Pinned", "Views", "Recent"])
})

test("Home counts babas by registered scope and builds stable links including empty projects", () => {
  const env = {
    projects: { "studio-10": "project", "studio-2": "studio-2", empty: "empty" },
    apps: [
      { id: "voss/home", path: "/", title: "Home" },
      { id: "personal/notes/books", path: "/personal/books", title: "Books" },
      { id: "studio-2/notes/books", path: "/studio-2/books", title: "Books" },
      app,
    ],
    records: rows,
  }
  expect(directory(env).map((p) => [p.name, p.count, p.path])).toEqual([
    ["All babas", 3, "/"],
    ["Personal", 1, "/personal"],
    ["empty", 0, "/empty"],
    ["studio-2", 1, "/studio-2"],
    ["studio-10", 1, "/studio-10"],
  ])
  for (const place of directory(env)) {
    const selected = selection(viewFrame(place.path, new URLSearchParams()), env)
    expect(selected.filter).toBe(place.filter)
    expect(selected.model?.apps.filter((b) => b.id !== "voss/home")).toHaveLength(place.count)
  }
})

test("Home paths select a project while baba queries keep their own meaning", () => {
  const home = { id: "voss/home", path: "/", title: "Baba Voss" }
  const model = library([home, app], [])
  expect(model.view("/babavoss").app).toBe(home)
  expect(model.view("/personal").app).toBe(home)
  expect(model.view("/settings").app).toBe(home)
  expect(model.view("/babavoss/deployment").app).toBe(app)
  expect(model.view("/unknown/deployment").app).toBeUndefined()
  expect(viewFrame("/settings", new URLSearchParams("project=babavoss"))).toEqual({
    view: "settings",
    project: "babavoss",
  })
  expect(viewFrame("/babavoss/deployment", new URLSearchParams("view=build&project=one&project=two"))).toEqual({
    view: "build",
    project: ["one", "two"],
  })
})

test("switching checkouts keeps pins separate and leaves shared babas at their own URLs", () => {
  const prompt = {
    id: "project/repository/promptware",
    path: "/atlas/promptware",
    project: "atlas",
    title: "Promptware",
    checkout: true,
  }
  const shared = { ...app, project: "atlas", path: "/atlas/deployment" }
  const tree = { project: "atlas", key: "picker", name: "redesign", branch: "feature/nav" }
  const env = {
    apps: [prompt, shared],
    projects: { atlas: "project", studio: "studio" },
    checkouts: [tree],
    records: [],
  }
  const places = directory(env)
  const source = "/atlas/promptware?file=skills%2Freader%2FSKILL.md&line=45"
  const dest = source.replace("atlas", "atlas@picker")
  const model = library(withWorktrees(env.apps, env.checkouts), [
    { kind: "bookmark", key: dest, stamp: 1, value: { title: "Draft" } },
  ])
  const primary = placeFor(source, places)
  const nested = placeFor(dest, places)
  expect(nested.name).toBe("redesign")
  expect(placeFor("/settings?project=atlas%40picker", places)).toBe(nested)
  expect(atPlace(model, primary).pinned).toHaveLength(0)
  expect(atPlace(model, nested).pinned[0]?.url).toBe(dest)
  expect(atPlace(model, nested).apps.map((a) => a.path)).toEqual([shared.path, "/atlas@picker/promptware"])
  expect(choices(model, "feature/nav").length).toBeGreaterThan(0)
  const picker = { model, place: nested, places, query: "" }
  const { groups } = navigationChoices(picker)
  expect(groups.map((g) => g.title)).toEqual(["Pinned", "In this worktree", "Across atlas"])
  expect(navigationChoices({ ...picker, place: places[0]!, query: "feature/nav" }).groups[0]?.title).toBe(
    "Projects and worktrees"
  )
  expect(selection({ project: "atlas@removed" }, env).error).toBe("Worktree unavailable")
})

test("the name a person types leads and its log entries come last, once each", () => {
  const prompt = {
    id: "project/repository/promptware",
    path: "/atlas/promptware",
    project: "atlas",
    title: "Promptware",
  }
  const log = { id: "project/diagnostics/log", path: "/atlas/log", project: "atlas", title: "Diagnostics" }
  const model = library(
    [log, prompt],
    Array.from({ length: 40 }, (_, i) => ({
      kind: "visit",
      stamp: i,
      key: log.path + "?id=" + i,
      value: { title: "repository.promptware.files" },
    }))
  )
  const found = choices(model, "promptware")
  expect(found.map((g) => [g.title, g.items.length])).toEqual([
    ["Babas", 1],
    ["Recent", 1],
  ])
  expect(found[0]?.items[0]).toMatchObject({ app: prompt })
  expect([rank("prom", "Promptware"), rank("releases", "Failed releases"), rank("ware", "Promptware")]).toEqual([
    1, 2, 3,
  ])
  expect(rank("atlas files", "Promptware", "atlas")).toBeUndefined()
})

test("pins that failed to refresh or report a condition stand above everything else", () => {
  const issues = app.path + "?stage=ci"
  const model = library(
    [app],
    [
      { kind: "bookmark", stamp: 3, key: app.path + "?quiet=1", value: { title: "Quiet" } },
      { kind: "bookmark", stamp: 2, key: url, value: { title: "Releases" } },
      { kind: "bookmark", stamp: 1, key: issues, value: { title: "Checks" } },
      {
        kind: "observation",
        stamp: 1,
        key: url,
        value: { title: "", attention: [{ key: "a", reason: "Failed", url }] },
      },
      { kind: "stale", stamp: 1, key: issues, value: "source offline" },
    ]
  )
  const [first, second] = choices(model, "")
  expect([first?.title, first?.items.length]).toEqual(["Needs attention", 2])
  expect([second?.title, second?.items.length]).toEqual(["Pinned", 1])
})
