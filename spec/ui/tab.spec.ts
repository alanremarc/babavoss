// Route parameter matching for tab routes in the surface page UI SDK.
import { describe, expect, it } from "bun:test"
import { matchRoute, servedBelow, tabCache } from "../../framework/ui/tab.tsx"

describe("matchRoute", () => {
  it("matches root and static routes", () => {
    expect(matchRoute("/", "/")).toEqual({})
    expect(matchRoute("", "/")).toEqual({})
    expect(matchRoute("/settings", "/settings")).toEqual({})
    expect(matchRoute("/settings/", "/settings")).toEqual({})
    expect(matchRoute("/other", "/")).toBeNull()
    expect(matchRoute("/", "/settings")).toBeNull()
  })

  it("extracts and decodes named route parameters", () => {
    expect(matchRoute("/files/repo/hello%20world.ts", "/files/:source/:name")).toEqual({
      source: "repo",
      name: "hello world.ts",
    })
    expect(matchRoute("/items/42", "/items/:id")).toEqual({ id: "42" })
  })

  it("returns null on segment count or static segment mismatch", () => {
    expect(matchRoute("/files/repo", "/files/:source/:name")).toBeNull()
    expect(matchRoute("/files/repo/a/b", "/files/:source/:name")).toBeNull()
    expect(matchRoute("/other/repo/a", "/files/:source/:name")).toBeNull()
  })

  it("captures all that is left of the route with a last *name, each segment decoded", () => {
    expect(matchRoute("/open/src/a%20b/c.ts", "/open/*path")).toEqual({ path: "src/a b/c.ts" })
    expect(matchRoute("/maps/main/files/README.md", "/maps/:m/files/*path")).toEqual({ m: "main", path: "README.md" })
    expect(matchRoute("/open", "/open/*path")).toBeNull()
    expect(matchRoute("/shut/a", "/open/*path")).toBeNull()
  })

  it("falls back to raw value on malformed URI encoding", () => {
    expect(matchRoute("/files/%E0%A4%A", "/files/:name")).toEqual({ name: "%E0%A4%A" })
  })
})

describe("a surface's page under the shell", () => {
  it("is drawn from the views it was served, at its own paths, with no read", () => {
    const served = { "/": { title: "Notes" }, "/items/1": { at: "/items/1", text: "one" } }
    const cache = tabCache("/_s/notes", servedBelow("/_s/notes", served))

    expect(cache.get("/")).toEqual({ view: { title: "Notes" } })
    expect(cache.get("/items/1")).toEqual({ view: { at: "/items/1", text: "one" } })
  })

  it("standalone, keeps the paths it was served at", () => {
    expect(servedBelow("", { "/": 1, "/items": 2 })).toEqual({ "/": 1, "/items": 2 })
    expect(servedBelow("/_s/notes", { "/": 1, "/items": 2 })).toEqual({ "/_s/notes": 1, "/_s/notes/items": 2 })
  })
})
