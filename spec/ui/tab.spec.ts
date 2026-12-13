// Route parameter matching for tab routes in the surface page UI SDK.
import { describe, expect, it } from "bun:test"
import { matchRoute } from "../../framework/ui/tab.tsx"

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

  it("falls back to raw value on malformed URI encoding", () => {
    expect(matchRoute("/files/%E0%A4%A", "/files/:name")).toEqual({ name: "%E0%A4%A" })
  })
})
