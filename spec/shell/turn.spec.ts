// How the mark stands, derived purely from per-tab ownership and active jobs.
import { describe, expect, it } from "bun:test"
import { standingOf } from "../../framework/shell/ui/turn.ts"

describe("the logo's standing", () => {
  it("moves while the agent owns any tab or background jobs are running", () => {
    expect(standingOf({ "/notes": { owner: "agent", since: 1, edits: 2 } })).toEqual({
      state: "working",
      held: ["/notes"],
      reclaimed: [],
      said: "Agent is editing /notes",
    })
    expect(standingOf({ "/a": { owner: "agent", since: 1, edits: 1 }, "/b": { owner: "agent", since: 2, edits: 3 } })).toEqual({
      state: "working",
      held: ["/a", "/b"],
      reclaimed: [],
      said: "Agent is editing 2 tabs",
    })
    expect(standingOf({}, ["build"])).toEqual({
      state: "working",
      held: [],
      reclaimed: [],
      said: "Running background work",
    })
  })

  it("stands still when idle or after the person took control", () => {
    expect(standingOf({})).toEqual({ state: "still", held: [], reclaimed: [], said: "Your turn" })
    expect(standingOf(undefined)).toEqual({ state: "still", held: [], reclaimed: [], said: "Your turn" })
    expect(standingOf({ "/notes": { owner: "person", reclaimed: true, reclaimedAt: 10 } })).toEqual({
      state: "still",
      held: [],
      reclaimed: ["/notes"],
      said: "You took control of /notes",
    })
  })
})
