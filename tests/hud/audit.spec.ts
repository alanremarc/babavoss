// Spec for the audit rules: lines of events and journal entries, query filters, and joined pages

import { describe, expect, it } from "bun:test"
import { formatEvent, formatJournalEntry, mergeEvents, toEventFilter, toJournalFilter } from "../../hud/core/audit.ts"
import { eventOf } from "./fixtures.ts"

describe("formatEvent", () => {
  it("tells an act with its gens and its refusal", () => {
    const act = eventOf({
      kind: "act",
      action: "move",
      actor: "agent",
      summary: "Moved a",
      genBefore: 4,
      genAfter: 5,
      status: 200,
      latencyMs: 3,
    })

    expect(formatEvent(act)).toEqual({
      kind: "act",
      title: "move",
      detail: "Moved a",
      meta: ["agent", "gen 4 → 5", "3 ms"],
      badges: [],
    })
    const refused = formatEvent({ ...act, summary: undefined, reason: "No node b", genAfter: 4, status: 422 })
    expect(refused.detail).toBe("No node b")
    expect(refused.meta).toContain("gen 4")
    expect(refused.badges).toEqual([{ text: "422 refused", tone: "warning" }])
    expect(formatEvent({ ...act, status: 409 }).badges).toEqual([{ text: "409 conflict", tone: "warning" }])
  })

  it("marks an unnamed and a failed call", () => {
    const named = eventOf({
      kind: "call",
      callName: "host.exec",
      label: "status",
      target: "git status",
      outcome: "ok",
      causeActor: "agent",
      causeOp: "view",
    })

    expect(formatEvent(named)).toEqual({
      kind: "call",
      title: "status",
      detail: "host.exec · git status",
      meta: ["agent view"],
      badges: [],
    })
    const unnamed = formatEvent({ ...named, label: "", unnamed: true, outcome: "failed" })
    expect(unnamed.title).toBe("host.exec")
    expect(unnamed.detail).toBe("git status")
    expect(unnamed.badges).toEqual([
      { text: "unnamed", tone: "warning" },
      { text: "failed", tone: "error" },
    ])
  })

  it("tells a view with its own gen, though the daemon also sends the gens of an act as zero", () => {
    const view = formatEvent(
      eventOf({
        kind: "view",
        route: "",
        gen: 7,
        genBefore: 0,
        genAfter: 0,
        viewBytes: 2048,
        diffBytes: 120,
        latencyMs: 1500,
      })
    )

    expect(view).toEqual({
      kind: "view",
      title: "/",
      detail: "view 2 KB · diff 120 B",
      meta: ["gen 7", "1.5 s"],
      badges: [],
    })
  })

  it("tells a VM's change of status", () => {
    const vm = formatEvent(
      eventOf({ kind: "vm", fromStatus: "idle", toStatus: "error", reason: "needs canvas/3", prngSeed: "9" })
    )

    expect(vm).toEqual({
      kind: "vm",
      title: "idle → error",
      detail: "needs canvas/3",
      meta: ["seed 9"],
      badges: [{ text: "error", tone: "error" }],
    })
  })
})

it("marks a journal entry written about an earlier program as stale", () => {
  const entry = {
    id: 1,
    ts: "2026-01-01T00:00:00Z",
    skill: "canvas",
    sessionId: "id-kizi",
    gen: 3,
    text: "Slow",
    stale: true,
  }

  expect(formatJournalEntry(entry, "kizi")).toEqual({
    text: "Slow",
    about: "canvas · kizi · gen 3",
    badges: [{ text: "stale", tone: "neutral" }],
  })
  expect(formatJournalEntry({ ...entry, stale: false }).badges).toEqual([])
  expect(formatJournalEntry(entry).about).toBe("canvas · id-kizi · gen 3")
})

describe("filters", () => {
  it("asks only for what was chosen", () => {
    expect(toEventFilter({ tab: "all", unnamedOnly: false })).toEqual({})
    expect(toEventFilter({ tab: "act", unnamedOnly: false, sessionId: "id-1", skill: "canvas" })).toEqual({
      kind: "act",
      sessionId: "id-1",
      skill: "canvas",
    })
    expect(toJournalFilter({ skill: "canvas" })).toEqual({ skill: "canvas" })
  })

  it("asks for calls when only unnamed ones are wanted", () => {
    expect(toEventFilter({ tab: "view", unnamedOnly: true })).toEqual({ kind: "call", unnamedOnly: true })
  })
})

it("joins pages newest first, with each event once", () => {
  const [one, two, three] = [1, 2, 3].map((id) => eventOf({ kind: "view", id }))
  if (!one || !two || !three) throw new Error("missing fixtures")

  expect(mergeEvents([two, one], [three, two]).map((event) => event.id)).toEqual([3, 2, 1])
})
