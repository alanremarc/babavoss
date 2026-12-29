// The same picker resolves named views, personal pins and recent visits.
import { expect, test } from "bun:test"
import { choices, library } from "../../hud/core/library.ts"
import { viewFrame } from "../../hud/core/view-path.ts"
import { directory, selection } from "../../hud/babas/home/environment.ts"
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
  expect(choices(model, "", app).map((g) => g.items.length)).toEqual([1, 1])
})
test("search reaches unvisited named views and older visits", () => {
  const model = library(
    [app],
    Array.from({ length: 6 }, (_, i) => ({
      kind: "visit",
      stamp: 10 - i,
      key: app.path + "?run=" + i,
      value: { title: "Build " + i },
    }))
  )
  expect(choices(model, "")[0]?.items.length).toBe(4)
  expect(choices(model, "build 5")[0]?.title).toBe("Recent")
  expect(choices(model, "deployment failed")[0]?.items[0]).toMatchObject({ type: "view", view: { url } })
})

test("Home and Settings come from the registered application and remain searchable when pinned", () => {
  const home = {
    id: "voss/home", path: "/", title: "Baba Voss",
    views: [{ title: "Home", query: "" }, { title: "Settings", query: "view=settings" }],
  }
  const settings = "/settings"
  const empty = library([home], [])
  expect(choices(empty, "")[0]?.items.map((i) => i.type === "view" && i.view.url)).toEqual(["/", settings])
  expect(choices(empty, "", undefined, true)).toEqual([])
  expect(choices(empty, "voss home", undefined, true)[0]?.items[0]).toMatchObject({ view: { url: "/" } })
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
  for (const frame of [{ project: "missing" }, { project: "constructor" }, { scope: "other" },
    { project: ["a", "b"] }, { project: "babavoss", scope: "personal" }, { view: "bad" }]) {
    expect(selection(frame, env).model).toBeUndefined()
  }
})

test("open readers resolve once, stay searchable and leave scoped and Home results alone", () => {
  const model = library([app], rows)
  const open = [model.view(url)]
  expect(choices(model, "", undefined, false, open).map((g) => g.title)).toEqual(["Open", "Recent", "Babas"])
  expect(choices(model, "failed", undefined, false, open).flatMap((g) => g.items)).toHaveLength(1)
  expect(choices(model, "", app, false, open)).toEqual(choices(model, "", app))
  expect(choices(model, "", undefined, true, open)).toEqual(choices(model, "", undefined, true))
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
    ["All babas", 3, "/"], ["Personal", 1, "/personal"], ["empty", 0, "/empty"],
    ["studio-2", 1, "/studio-2"], ["studio-10", 1, "/studio-10"],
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
  expect(viewFrame("/settings", new URLSearchParams("project=babavoss"))).toEqual({ view: "settings", project: "babavoss" })
  expect(viewFrame("/babavoss/deployment", new URLSearchParams("view=build&project=one&project=two"))).toEqual({
    view: "build", project: ["one", "two"],
  })
})
