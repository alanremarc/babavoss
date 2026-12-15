// Home: path routing to HOME, kebab-case display names, and the session's Northern name.
import { describe, expect, it } from "bun:test"
import { agentNameOf } from "../../framework/core/session.ts"
import { named } from "../../framework/tribe/ui/pages/home.ts"
import { HOME, placeOf } from "../../framework/tribe/ui/shell/pointing.ts"

describe("home", () => {
  it("is the page at /, and where no tab is", () => {
    expect(placeOf("/")).toEqual({ key: HOME, route: "/" })
    expect(placeOf("/Files")).toEqual({ key: HOME, route: "/" })
  })

  it("formats kebab-case surface names into display labels", () => {
    expect([named("design-guide"), named("notes"), named("canvas")]).toEqual(["Design Guide", "Notes", "Canvas"])
  })

  it("derives a deterministic two-word Northern agent name from a session id", () => {
    const a = agentNameOf("146da6cf-4410-4450-902b-be0d949ca051")
    const b = agentNameOf("146da6cf-4410-4450-902b-be0d949ca051")
    const c = agentNameOf("9f8e7d6c-0000-4000-8000-111111111111")

    expect(a).toBe(b)
    expect(a).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
    expect(c).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
    expect(a).not.toBe(c)
  })
})
