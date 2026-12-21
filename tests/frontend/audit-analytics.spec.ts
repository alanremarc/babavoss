// Unit tests for pure audit telemetry analytics: clean rate, improvement trend, activity-ordered columns, rows, journal placement, and trouble detection

import { describe, expect, it } from "bun:test"
import type { AuditEvent } from "../../sdk/contracts/index.ts"
import {
  badEventSeverity,
  computeAuditAnalytics,
  DEFAULT_THRESHOLDS,
  eventTroubles,
  isBadEvent,
} from "../../frontend/audit-analytics.ts"

const base = (i: number, skill = "explorer", ts?: string) => ({
  ts: ts ?? new Date(Date.UTC(2026, 11, 19, 12, 0, i)).toISOString(),
  taskId: `${skill}-1111`,
  skill,
  actor: "agent" as const,
  scope: "project" as const,
})

describe("audit-analytics", () => {
  it("reads a noisy start that settles after a reload as improving", () => {
    const events: AuditEvent[] = [
      // Early noisy half: refusals, conflict, slow act, denial
      { ...base(1), kind: "act", handle: "keep_piece", genBefore: 1, genAfter: 1, status: 422, quiet: false, latencyMs: 620 },
      { ...base(2), kind: "act", handle: "keep_piece", genBefore: 1, genAfter: 1, status: 409, quiet: false, latencyMs: 580 },
      { ...base(3), kind: "act", handle: "explore", genBefore: 1, genAfter: 1, status: 422, quiet: false, latencyMs: 540 },
      { ...base(4), kind: "syscall", capability: "host.exec", target: "git", outcome: "failed", code: "E_CAPABILITY_DENIED", resultBytes: 0, latencyMs: 120 },
      // Reload boundary
      { ...base(5), kind: "task", actor: "system", from: "BROWSER", to: "BROWSER", reason: "reload" },
      // Post-reload clean half
      { ...base(6), kind: "act", handle: "keep_piece", genBefore: 2, genAfter: 3, status: 200, quiet: false, latencyMs: 42 },
      { ...base(7), kind: "act", handle: "explore", genBefore: 3, genAfter: 4, status: 200, quiet: false, latencyMs: 38 },
      { ...base(8), kind: "view", route: "/", gen: 4, viewBytes: 4000, diffBytes: 600, latencyMs: 25 },
      { ...base(9), kind: "act", handle: "verify_pieces", genBefore: 4, genAfter: 5, status: 200, quiet: false, latencyMs: 55 },
    ]

    const out = computeAuditAnalytics(events, DEFAULT_THRESHOLDS)
    expect(out.totalEvents).toBe(9)
    expect(out.operations).toBe(8)
    expect(out.bad).toBe(4)
    expect(out.cleanPct).toBe(50)
    expect(out.trend).toBe(100)
    expect(out.verdict).toBe("improving")
    expect(out.latencyDeltaMs!).toBeLessThan(0)
    expect(out.diffSavingsPct).toBe(85)
    expect(out.trouble).toEqual({ conflict: 1, denied: 1, refused: 2, slow: 3, heavy: 0, surface: 0 })

    // One column per operation, and the reload lands on the first operation that followed it.
    expect(out.columns.length).toBe(8)
    expect(out.columns.map((c) => c.reloads)).toEqual([0, 0, 0, 0, 1, 0, 0, 0])
    expect(out.columns.map((c) => c.severity)).toEqual(["warn", "error", "warn", "error", null, null, null, null])
    expect(out.columns[0]?.cleanPct).toBe(0)
    expect(out.columns.at(-1)?.cleanPct).toBe(100)
  })

  it("keeps log order and a column per operation when timestamps collide", () => {
    const events: AuditEvent[] = Array.from({ length: 10 }, (_, i) => ({
      ...base(i, "review", "2026-12-19T12:00:00.000Z"),
      kind: "act",
      handle: `sign_${i}`,
      genBefore: i,
      genAfter: i + 1,
      status: 200,
      quiet: false,
      latencyMs: 30 + i * 5,
    }))

    const out = computeAuditAnalytics(events, DEFAULT_THRESHOLDS)
    expect(out.columns.length).toBe(10)
    expect(out.cleanPct).toBe(100)
    expect(out.verdict).toBe("smooth")
    expect(out.columns.every((c) => c.total === 1 && c.severity === null)).toBe(true)
  })

  it("caps columns and never rounds a flawed sample up to 100", () => {
    const events: AuditEvent[] = Array.from({ length: 400 }, (_, i) => ({
      ...base(i),
      kind: "act",
      handle: "tick",
      genBefore: i,
      genAfter: i + 1,
      status: i === 399 ? 422 : 200,
      quiet: false,
      latencyMs: 20,
    }))

    const out = computeAuditAnalytics(events, DEFAULT_THRESHOLDS)
    expect(out.columns.length).toBe(36)
    expect(out.columns.reduce((sum, c) => sum + c.total, 0)).toBe(400)
    expect(out.cleanPct).toBe(99)
    expect(out.verdict).toBe("smooth")
  })

  it("ranks rows by skill in workspace mode and by handle/capability in skill mode", () => {
    const events: AuditEvent[] = [
      { ...base(1, "alpha"), kind: "act", handle: "bad_op", genBefore: 0, genAfter: 0, status: 422, quiet: false, latencyMs: 40 },
      { ...base(2, "alpha"), kind: "act", handle: "bad_op", genBefore: 0, genAfter: 0, status: 409, quiet: false, latencyMs: 40 },
      { ...base(3, "beta"), kind: "act", handle: "ok_op", genBefore: 0, genAfter: 1, status: 200, quiet: false, latencyMs: 40 },
      { ...base(4, "alpha"), kind: "syscall", capability: "host.exec", target: "git", outcome: "failed", code: "E_CAPABILITY_DENIED", resultBytes: 0, latencyMs: 20 },
    ]

    const ws = computeAuditAnalytics(events, DEFAULT_THRESHOLDS, { skillScoped: false })
    expect(ws.rows.map((r) => r.name)).toEqual(["alpha", "beta"])
    expect(ws.rows[0]?.bad).toBe(3)
    expect(ws.rows[0]?.cleanPct).toBe(0)
    expect(ws.rows[1]?.cells.map((c) => c.total)).toEqual([0, 0, 1, 0])

    const sk = computeAuditAnalytics(
      events.filter((e) => e.skill === "alpha"),
      DEFAULT_THRESHOLDS,
      { skillScoped: true },
    )
    expect(sk.rows[0]?.name).toBe("bad_op")
    expect(sk.rows[0]?.bad).toBe(2)
    expect(sk.rows[0]?.severity).toBe("error")
    expect(sk.rows[1]?.name).toBe("exec")
  })

  it("flags trouble accurately across 422, 409, deny, slow, and heavy", () => {
    const refused: AuditEvent = { ...base(1), kind: "act", handle: "a", genBefore: 1, genAfter: 1, status: 422, quiet: false, latencyMs: 10 }
    const conflict: AuditEvent = { ...base(2), kind: "act", handle: "a", genBefore: 1, genAfter: 1, status: 409, quiet: false, latencyMs: 10 }
    const denied: AuditEvent = { ...base(3), kind: "syscall", capability: "host.net", target: "x", outcome: "failed", code: "E_CAPABILITY_DENIED", resultBytes: 0, latencyMs: 10 }
    const heavy: AuditEvent = { ...base(4), kind: "view", route: "/", gen: 1, viewBytes: 9000, diffBytes: 200, latencyMs: 10 }
    const slow: AuditEvent = { ...base(5), kind: "view", route: "/", gen: 1, viewBytes: 500, diffBytes: 100, latencyMs: 300 }
    const clean: AuditEvent = { ...base(6), kind: "act", handle: "a", genBefore: 1, genAfter: 2, status: 200, quiet: false, latencyMs: 50 }
    const task: AuditEvent = { ...base(7), kind: "task", from: "CLOSED", to: "BROWSER", reason: "open_browser" }

    expect(eventTroubles(refused)).toEqual(["refused"])
    expect(eventTroubles(conflict)).toEqual(["conflict"])
    expect(eventTroubles(denied)).toEqual(["denied"])
    expect(eventTroubles(heavy)).toEqual(["heavy"])
    expect(eventTroubles(slow)).toEqual(["slow"])
    expect(isBadEvent(clean)).toBe(false)
    expect(isBadEvent(task)).toBe(false)

    expect(badEventSeverity(refused)).toBe("warn")
    expect(badEventSeverity(conflict)).toBe("error")
    expect(badEventSeverity(denied)).toBe("error")
    expect(badEventSeverity(clean)).toBeNull()
  })

  it("flags surface-output quality defects without false-firing on /ui routes", () => {
    const deepView: AuditEvent = {
      ...base(1),
      kind: "view",
      route: "/1",
      gen: 0,
      viewBytes: 2000,
      diffBytes: 2000,
      maxFactBytes: 1500,
      maxFactDepth: 4,
      latencyMs: 12,
    }
    const uiView: AuditEvent = {
      ...deepView,
      route: "/ui",
    }
    const offeredRefused: AuditEvent = {
      ...base(2),
      kind: "act",
      handle: "publish",
      genBefore: 1,
      genAfter: 1,
      status: 422,
      quiet: false,
      offered: true,
      reason: "bad",
      latencyMs: 8,
    }
    const noisyChurn: AuditEvent = {
      ...base(3),
      kind: "act",
      handle: "select",
      genBefore: 1,
      genAfter: 2,
      status: 200,
      quiet: false,
      emptyDiff: true,
      latencyMs: 8,
    }

    expect(eventTroubles(deepView)).toEqual(["surface"])
    expect(eventTroubles(uiView)).toEqual([])
    expect(eventTroubles(offeredRefused)).toEqual(["refused", "surface"])
    expect(eventTroubles(noisyChurn)).toEqual(["surface"])
  })

  it("places journal entries on the column of the operation they followed", () => {
    const ops: AuditEvent[] = Array.from({ length: 4 }, (_, i) => ({
      ...base(i * 10),
      kind: "act",
      handle: "tick",
      genBefore: i,
      genAfter: i + 1,
      status: 200,
      quiet: false,
      latencyMs: 20,
    }))
    const note = (second: number, text: string) => ({
      ts: new Date(Date.UTC(2026, 11, 19, 12, 0, second)).toISOString(),
      skill: "explorer",
      actor: "agent" as const,
      text,
    })

    const out = computeAuditAnalytics(ops, DEFAULT_THRESHOLDS, {
      journal: [note(-5, "before anything"), note(15, "after the second op"), note(99, "after everything"), { ...note(0, "bad"), ts: "nope" }],
    })
    expect(out.columns.map((c) => c.notes.map((n) => n.text))).toEqual([
      ["before anything"],
      ["after the second op"],
      [],
      ["after everything"],
    ])
  })

  it("stays idle and empty with no operations", () => {
    const out = computeAuditAnalytics(
      [{ ...base(1), kind: "task", from: "CLOSED", to: "BROWSER", reason: "reload" }],
      DEFAULT_THRESHOLDS,
    )
    expect(out.verdict).toBe("idle")
    expect(out.columns).toEqual([])
    expect(out.rows).toEqual([])
    expect(out.cleanPct).toBe(100)
  })
})
