// Per-tab single-owner floor control: lazy acquire on agent write, CLI steering footer, lease expiry, person take-control
// confirm & reclaim, agent read/write refusal until explicit resume, and per-tab isolation.
import { describe, expect, test } from "bun:test"
import { ownership, slotOf } from "../../framework/core/runtime/owner.ts"

const shellView = {
  title: "Demo",
  tabs: [
    { at: "/instagram", n: 1, surface: "instagram" },
    { at: "/notes", n: 2, surface: "notes" },
  ],
}

describe("slotOf", () => {
  test("resolves canonical tab paths and /tabs/N aliases on a shell, and undefined on /", () => {
    expect(slotOf(shellView, "/instagram")).toBe("/instagram")
    expect(slotOf(shellView, "/instagram/slides/2")).toBe("/instagram")
    expect(slotOf(shellView, "/tabs/1/slides/2")).toBe("/instagram")
    expect(slotOf(shellView, "/notes")).toBe("/notes")
    expect(slotOf(shellView, "/")).toBeUndefined()
  })

  test("resolves every path to / on a single-surface root without tabs", () => {
    expect(slotOf({ notes: [] }, "/")).toBe("/")
    expect(slotOf({ notes: [] }, "/notes/1")).toBe("/")
  })
})

describe("ownership", () => {
  test("acquires lazily on agent write, steers with edit count, and releases on done or lease expiry", () => {
    let t = 1000
    const changes: Record<string, unknown>[] = []
    const floor = ownership({ command: "baba", leaseMs: 5000, now: () => t, onChange: (s) => changes.push(s) })

    // Plain read on an idle tab acquires nothing and steers nothing.
    expect(floor.agentRead("/instagram", "agent:s1")).toEqual({})
    expect(floor.snapshot()).toEqual({})

    // First write acquires ownership and emits steering line.
    const w1 = floor.agentWrite("/instagram", "agent:s1")

    expect(w1).toEqual({
      acquired: true,
      steer: "baba: you hold /instagram (1 edit) — run `baba done /instagram` when finished",
    })
    expect(floor.snapshot()).toEqual({ "/instagram": { owner: "agent", since: 1000, edits: 1 } })

    // Second write increments edit count; read refreshes lease without changing edit count.
    t = 2000
    expect(floor.agentWrite("/instagram", "agent:s1")).toEqual({
      acquired: false,
      steer: "baba: you hold /instagram (2 edits) — run `baba done /instagram` when finished",
    })
    t = 4000
    expect(floor.agentRead("/instagram", "agent:s1")).toEqual({
      steer: "baba: you hold /instagram (2 edits) — run `baba done /instagram` when finished",
    })

    // Still alive at t=8999 (4999ms after last touch at 4000), expired at t=9000.
    t = 8999
    expect(floor.snapshot()["/instagram"]?.owner).toBe("agent")
    t = 9000
    expect(floor.snapshot()).toEqual({})

    // Explicit done releases immediately.
    t = 10_000
    floor.agentWrite("/notes", "agent:s1")
    expect(floor.agentDone("/notes")).toEqual(["/notes"])
    expect(floor.snapshot()).toEqual({})
    expect(changes.length).toBeGreaterThan(0)
    floor.close()
  })

  test("blocks person write while agent owns until take=true, then refuses agent read/write until explicit resume", () => {
    let t = 1000
    const floor = ownership({ command: "baba", leaseMs: 60_000, now: () => t })

    floor.agentWrite("/instagram", "agent:s1")

    // Another tab remains freely editable by the person.
    expect(floor.personWrite("/notes", false)).toEqual({ blocked: false, took: false })

    // Person write on agent-owned tab is blocked until confirmed with take=true.
    expect(floor.personWrite("/instagram", false)).toEqual({ blocked: true, slot: "/instagram", edits: 1, since: 1000 })

    // Person confirms Take control: flips to reclaimed.
    t = 1500
    expect(floor.personWrite("/instagram", true)).toEqual({ blocked: false, took: true })
    expect(floor.snapshot()).toEqual({ "/instagram": { owner: "person", reclaimed: true, reclaimedAt: 1500 } })

    // Agent's next read AND next write on that tab are refused with explicit resume guidance.
    const r = floor.agentRead("/instagram", "agent:s1")

    expect("refused" in r && r.refused).toContain("the person took control of /instagram")
    expect("refused" in r && r.refused).toContain("baba resume /instagram")

    const w = floor.agentWrite("/instagram", "agent:s1")

    expect("refused" in w && w.refused).toContain("baba resume /instagram")

    // Agent explicitly resumes (no extra hard guard) and can work again.
    expect(floor.agentResume("/instagram")).toEqual(["/instagram"])
    expect(floor.snapshot()).toEqual({})
    expect(floor.agentRead("/instagram", "agent:s1")).toEqual({})
    expect(floor.agentWrite("/instagram", "agent:s1")).toMatchObject({ acquired: true })
    floor.close()
  })

  test("prunes closed tabs cleanly", () => {
    const floor = ownership({ command: "baba" })

    floor.agentWrite("/instagram", "agent:s1")
    floor.agentWrite("/notes", "agent:s1")
    floor.prune(["/notes"])
    expect(Object.keys(floor.snapshot())).toEqual(["/notes"])
    floor.close()
  })
})
