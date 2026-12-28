// The same picker resolves named views, personal pins and recent visits.
import { expect, test } from "bun:test"
import { choices, library } from "../../hud/core/library.ts"
import type { LibraryRecord } from "../../hud/contracts/library.ts"
const app = {
  id: "project/repository/deployment",
  title: "Deployment",
  views: [
    { title: "Latest release", query: "" },
    { title: "Failed releases", query: "result=failure" },
  ],
}
const url = "/b/" + app.id + "?result=failure"
const rows: LibraryRecord[] = [
  { kind: "bookmark", stamp: 1, key: url, value: { title: "Check releases" } },
  { kind: "visit", stamp: 2, key: url, value: { title: "Old title" } },
  { kind: "visit", stamp: 3, key: "/b/" + app.id + "?run=12", value: { title: "Build 12" } },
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
      key: "/b/" + app.id + "?run=" + i,
      value: { title: "Build " + i },
    }))
  )
  expect(choices(model, "")[0]?.items.length).toBe(4)
  expect(choices(model, "build 5")[0]?.title).toBe("Recent")
  expect(choices(model, "deployment failed")[0]?.items[0]).toMatchObject({ type: "view", view: { url } })
})
