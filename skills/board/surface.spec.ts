// Black-box story() specification for the visual interactive board skill

import { describe, expect, it } from "bun:test"
import { story } from "../../src/core/index.ts"
import { createBoardSurface } from "./surface.ts"

describe("board skill (black-box story)", () => {
  it("supports card lifecycle, quiet focus_column, 422 refusals, 409 conflicts, and round-trips", async () => {
    const s = await story({
      skill: "board",
      create: () => createBoardSurface(),
    })

    const v0 = await s.agent.view("/")
    expect(v0.snapshot.handles.map((h) => h.name)).toEqual(["add_card", "focus_column"])

    // Quiet action does NOT advance gen
    const quietRes = await s.agent.act("focus_column", { column: "doing" }, { gen: 0 })
    expect(quietRes).toMatchObject({ ok: true, status: 200, gen: 0, quiet: true })

    // Reset filter quietly
    await s.agent.act("focus_column", { column: "all" }, { gen: 0 })

    // Invalid column refused with 422
    const badCol = await s.agent.act("add_card", { title: "Bad", column: "nope" }, { gen: 0 })
    expect(badCol).toMatchObject({ ok: false, status: 422, gen: 0 })

    // Agent adds a card
    const added = await s.agent.act("add_card", { title: "Implement lease handoff", column: "todo" }, { gen: 0 })
    expect(added).toMatchObject({ ok: true, status: 200, gen: 1 })

    // Person moves card to doing
    const moved = await s.person.act("move_card", { id: 1, column: "doing", x: 340, y: 120 })
    expect(moved).toMatchObject({ ok: true, status: 200, gen: 2 })

    // Agent attempts stale gen=1 act -> 409 conflict
    const conflict = await s.agent.act("delete_card", { id: 1 }, { gen: 1 })
    expect(conflict).toMatchObject({ ok: false, status: 409, expectedGen: 1, currentGen: 2 })

    // Round-trip via dump() -> fresh VM -> load()
    const rt = await s.roundTrip("/")
    expect(rt.identical).toBe(true)
    expect(rt.after.facts.counts).toEqual({ todo: 0, doing: 1, done: 0 })
  })
})
