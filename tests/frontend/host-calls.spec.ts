// Unit specs for grouping audited host calls and editing their controls

import { describe, expect, it } from "bun:test"
import { editControls, groupHostCalls } from "../../frontend/core/host-calls.ts"
import type { AuditCallEvent } from "../../sdk/contracts/index.ts"

function call(over: Partial<AuditCallEvent>): AuditCallEvent {
  return {
    kind: "call",
    ts: "2026-12-21T10:00:00.000Z",
    babaId: "im-1",
    skill: "imagine",
    actor: "agent",
    call: "host.exec",
    target: "git status",
    outcome: "ok",
    latencyMs: 10,
    resultBytes: 1,
    ...over,
  } as AuditCallEvent
}

describe("groupHostCalls", () => {
  it("groups by kind and label, and counts failures and typical duration without the calls that never ran", () => {
    const groups = groupHostCalls(
      [
        call({ callKind: "send", label: "Post comment", latencyMs: 100 }),
        call({ callKind: "send", label: "Post comment", latencyMs: 300, outcome: "failed" }),
        call({ callKind: "send", label: "Post comment", latencyMs: 0, outcome: "declined" }),
        call({ unnamed: true }),
        call({ unnamed: true, label: "Push branch" }),
      ],
      { labels: { "Push branch": { agent: "off" } } },
    )

    expect(groups.map((g) => g.kind)).toEqual(["read", "change", "send", "run", null])
    expect(groups[2]).toMatchObject({ count: 3, failed: 1, stopped: 1, typicalMs: 100 })
    expect(groups[2]!.rows.map((r) => r.label)).toEqual(["Post comment"])
    expect(groups[4]!.rows.map((r) => [r.name, r.count])).toEqual([["exec", 1], ["exec, Push branch", 1], ["Push branch", 0]])
    expect(groups[4]!.rows.map((r) => r.label)).toEqual([undefined, undefined, "Push branch"])
  })
})

describe("editControls", () => {
  it("sets one value and removes the rule again when its last value is cleared", () => {
    const set = editControls({ kinds: { run: { agent: "ask" } } }, { label: "Post comment" }, "agent", "auto")
    expect(set).toEqual({ kinds: { run: { agent: "ask" } }, labels: { "Post comment": { agent: "auto" } } })

    expect(editControls(set, { label: "Post comment" }, "agent", null)).toEqual({ kinds: { run: { agent: "ask" } }, labels: {} })
  })
})
