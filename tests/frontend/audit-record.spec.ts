// Unit specs for the audit record: what an event says, its trouble, folded repeats, days, and filters

import { describe, expect, test } from "bun:test"
import { filterLines, linesByDay, lineOf, linesOf, troubleOf, withinWindow } from "../../frontend/core/audit-record.ts"
import type { AuditActEvent, AuditBabaEvent, AuditEvent, AuditCallEvent, AuditViewEvent } from "../../sdk/contracts/index.ts"

// Local noon, so that days do not depend on where the spec runs.
const NOW = new Date(2026, 11, 22, 12).getTime()
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()
const base = { ts: ago(1), babaId: "review-1", tool: "review", folder: "/work/shop", actor: "agent" } as const

const act = (more: Partial<AuditActEvent> = {}): AuditEvent =>
  ({ ...base, kind: "act", action: "add_finding", status: 200, genBefore: 1, genAfter: 2, latencyMs: 5, ...more }) as AuditActEvent
const view = (more: Partial<AuditViewEvent> = {}): AuditEvent =>
  ({ ...base, kind: "view", route: "/", gen: 1, viewBytes: 900, latencyMs: 5, ...more }) as AuditViewEvent
const call = (more: Partial<AuditCallEvent> = {}): AuditEvent =>
  ({ ...base, kind: "call", call: "host.exec", target: "git log", outcome: "ok", latencyMs: 9000, ...more }) as AuditCallEvent
const life = (more: Partial<AuditBabaEvent> = {}): AuditEvent =>
  ({ ...base, kind: "baba", reason: "shown", ...more }) as AuditBabaEvent

describe("what an event says", () => {
  test("who and what, without the raw trace", () => {
    expect(lineOf(act()).text).toBe("An agent: add finding")
    expect(lineOf(view()).text).toBe("An agent read the view")
    expect(lineOf(view({ route: "/findings", actor: "person" })).text).toBe("You read /findings")
    expect(lineOf(call())).toMatchObject({ text: "An agent ran", detail: "git log" })
    expect(lineOf(call({ label: "Read the log", actor: "system" }))).toMatchObject({ text: "The baba: Read the log", background: true })
    expect(lineOf(life({ actor: "person" })).text).toBe("You opened it")
    expect(lineOf(life({ actor: "system", reason: "unused" })).text).toBe("Fell asleep, nobody used it")
    expect(lineOf(life({ actor: "system", reason: "reset" })).text).toBe("Reset")
    const other = { babaId: "review-2", name: "Kiri", gen: 4 }
    expect(lineOf(life({ actor: "system", reason: "fork", other }))).toMatchObject({ text: "Started as a fork", detail: "of Kiri, gen 4" })
    expect(lineOf(life({ actor: "system", reason: "forked", other }))).toMatchObject({ text: "Forked", detail: "as Kiri, gen 4" })
    // A log can hold a reason this Studio does not know.
    expect(lineOf(life({ actor: "system", reason: "state_restore" as AuditBabaEvent["reason"] })).text).toBe("The baba: state restore")
  })

  test("a call that never ran is not told as one that did", () => {
    expect(lineOf(call({ outcome: "declined", label: "Post it" })).text).toBe("An agent: Post it, you declined")
    expect(lineOf(call({ outcome: "off" })).text).toBe("An agent: exec, turned off")
  })

  test("an event of an unknown kind is skipped", () => {
    const unknown = { ...base, kind: "syscall", target: "git log" } as unknown as AuditEvent
    expect(linesOf([act(), unknown, view()]).map((line) => line.text)).toEqual(["An agent: add finding", "An agent read the view"])
    expect(troubleOf(unknown)).toBeNull()
  })

  test("only an accepted action that moved the state is a change", () => {
    expect(lineOf(act()).changed).toBe(true)
    expect(lineOf(act({ genAfter: 1 })).changed).toBe(false)
    expect(lineOf(act({ status: 422, genAfter: 1 })).changed).toBe(false)
    expect(lineOf(view()).changed).toBe(false)
  })
})

describe("trouble", () => {
  test("refusals, failures, and what is slow or large", () => {
    expect(troubleOf(act())).toBeNull()
    expect(troubleOf(act({ status: 409 }))).toEqual({ severity: "error", text: "Out of date" })
    expect(troubleOf(act({ status: 422 }))?.text).toBe("Refused")
    expect(troubleOf(act({ latencyMs: 2500 }))?.text).toBe("Slow, 2.5 s")
    expect(troubleOf(view({ viewBytes: 11 * 1024 }))?.text).toBe("Large, 11 KB")
    expect(troubleOf(call({ outcome: "failed", exitCode: 2 }))?.text).toBe("Failed, exit 2")
    expect(troubleOf(call({ unnamed: true }))).toEqual({ severity: "warn", text: "Unnamed" })
  })

  test("a host call takes as long as what it runs", () => {
    expect(troubleOf(call({ latencyMs: 60_000 }))).toBeNull()
  })
})

describe("the list", () => {
  const lines = (events: readonly AuditEvent[]) => linesByDay(events.map((ev) => lineOf(ev)), NOW)

  test("newest first, under the day it happened", () => {
    const days = lines([view({ ts: ago(60 * 24) }), act({ ts: ago(2) }), view({ ts: ago(1) }), view({ ts: ago(60 * 24 * 5) })])
    expect(days.map((d) => [d.label, d.lines.length])).toEqual([["Today", 2], ["Yesterday", 1], ["Dec 17", 1]])
    expect(days[0]!.lines[0]!.text).toBe("An agent read the view")
  })

  test("equal neighbours fold; a person's or an agent's work never folds across something else", () => {
    const [day] = lines([view({ ts: ago(1) }), view({ ts: ago(2) }), act({ ts: ago(3) }), view({ ts: ago(4) })])
    expect(day!.lines.map((l) => l.count)).toEqual([2, 1, 1])
  })

  test("the baba's own repeated calls fold across a few other lines and keep the newest time", () => {
    const poll = (minutes: number, babaId: string) => call({ actor: "system", babaId, ts: ago(minutes) })
    const [day] = lines([poll(1, "a"), poll(2, "b"), poll(3, "a"), poll(4, "b")])
    expect(day!.lines.map((l) => [l.babaId, l.count, l.at])).toEqual([["a", 2, ago(1)], ["b", 2, ago(2)]])
  })

  test("a failed call does not hide among those that worked", () => {
    const [day] = lines([call({ actor: "system" }), call({ actor: "system", outcome: "failed" })])
    expect(day!.lines).toHaveLength(2)
  })
})

test("filters by what changed, by trouble, and by words over the baba's name too", () => {
  const all = [act(), act({ status: 409, genAfter: 1 }), view()].map((ev) => lineOf(ev))
  const count = (filter: "all" | "changes" | "trouble", query = "") => filterLines(all, filter, query, () => "Login bug").length
  expect([count("all"), count("changes"), count("trouble")]).toEqual([3, 1, 1])
  expect([count("all", "login date"), count("all", "nobody")]).toEqual([1, 0])
})

test("the time window keeps what happened since", () => {
  const events = [{ ts: ago(5) }, { ts: ago(90) }, { ts: ago(60 * 30) }]
  expect([withinWindow(events, "1h", NOW), withinWindow(events, "24h", NOW), withinWindow(events, "all", NOW)].map((e) => e.length)).toEqual([1, 2, 3])
})
