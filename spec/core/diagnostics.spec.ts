// Unit specs for audit self-diagnostics analyzer

import { describe, expect, it } from "bun:test"
import type { AuditEvent, PermissionStoreData } from "../../src/contracts/index.ts"
import { analyzeAuditEvents, formatDiagnosticReport } from "../../src/core/index.ts"

describe("analyzeAuditEvents", () => {
  it("flags view bloat, refusal loops, conflict churn, slow paths, denied and unused grants", () => {
    const events: AuditEvent[] = [
      {
        ts: "2026-12-17T20:00:00Z",
        session: "s1",
        skill: "board",
        actor: "agent",
        kind: "view",
        route: "/",
        gen: 0,
        viewBytes: 20_000,
        diffBytes: 20_000,
        latencyMs: 320,
      },
      {
        ts: "2026-12-17T20:00:01Z",
        session: "s1",
        skill: "board",
        actor: "agent",
        kind: "act",
        handle: "move",
        genBefore: 0,
        genAfter: 0,
        status: 422,
        quiet: false,
        reason: "unknown card",
        latencyMs: 12,
      },
      {
        ts: "2026-12-17T20:00:02Z",
        session: "s1",
        skill: "board",
        actor: "agent",
        kind: "act",
        handle: "move",
        genBefore: 0,
        genAfter: 0,
        status: 422,
        quiet: false,
        reason: "unknown card",
        latencyMs: 14,
      },
      {
        ts: "2026-12-17T20:00:03Z",
        session: "s1",
        skill: "board",
        actor: "agent",
        kind: "act",
        handle: "move",
        genBefore: 0,
        genAfter: 0,
        status: 422,
        quiet: false,
        reason: "unknown card",
        latencyMs: 10,
      },
      {
        ts: "2026-12-17T20:00:04Z",
        session: "s1",
        skill: "board",
        actor: "agent",
        kind: "act",
        handle: "add",
        genBefore: 0,
        genAfter: 1,
        status: 409,
        quiet: false,
        latencyMs: 5,
      },
      {
        ts: "2026-12-17T20:00:05Z",
        session: "s1",
        skill: "board",
        actor: "agent",
        kind: "act",
        handle: "add",
        genBefore: 1,
        genAfter: 2,
        status: 409,
        quiet: false,
        latencyMs: 5,
      },
      {
        ts: "2026-12-17T20:00:06Z",
        session: "s1",
        skill: "board",
        actor: "agent",
        kind: "act",
        handle: "add",
        genBefore: 2,
        genAfter: 3,
        status: 409,
        quiet: false,
        latencyMs: 5,
      },
      {
        ts: "2026-12-17T20:00:07Z",
        session: "s1",
        skill: "board",
        actor: "system",
        kind: "syscall",
        capability: "host.fs.write",
        target: "/work/out.json",
        decision: "deny",
        reason: "not granted",
        latencyMs: 2,
      },
    ]

    const permissions: PermissionStoreData = {
      schemaVersion: 1,
      grants: {
        board: {
          bundleSha256: "abc",
          grantedAt: "2026-12-17T19:00:00Z",
          capabilities: {
            "host.fs.read": { paths: ["$WORKSPACE/**"] },
          },
        },
      },
    }

    const report = analyzeAuditEvents(events, { permissions })
    const kinds = new Set(report.findings.map((f) => f.kind))

    expect(report.totalEvents).toBe(8)
    expect(kinds.has("view_bloat")).toBe(true)
    expect(kinds.has("refusal_loop")).toBe(true)
    expect(kinds.has("conflict_churn")).toBe(true)
    expect(kinds.has("slow_path")).toBe(true)
    expect(kinds.has("capability_denied")).toBe(true)
    expect(kinds.has("unused_capability")).toBe(true)

    const text = formatDiagnosticReport(report)
    expect(text).toContain("view_bloat")
    expect(text).toContain("refusal_loop")
  })
})
