// Pure audit self-diagnostics analyzer over AuditEvent records

import type {
  AuditEvent,
  CapabilityName,
  DiagnosticFinding,
  DiagnosticReport,
  DiagnosticThresholds,
  PermissionStoreData,
} from "../contracts/index.ts"

export const DEFAULT_DIAGNOSTIC_THRESHOLDS: DiagnosticThresholds = {
  maxViewBytes: 8 * 1024,
  refusalLoopCount: 3,
  conflictChurnCount: 3,
  slowViewMs: 250,
  slowActMs: 500,
  slowSyscallMs: 500,
  capabilityDenyCount: 1,
}

export interface DiagnoseOptions {
  readonly thresholds?: Partial<DiagnosticThresholds>
  readonly permissions?: PermissionStoreData
}

export function analyzeAuditEvents(
  events: readonly AuditEvent[],
  options: DiagnoseOptions = {},
): DiagnosticReport {
  const thresholds: DiagnosticThresholds = {
    ...DEFAULT_DIAGNOSTIC_THRESHOLDS,
    ...options.thresholds,
  }

  const byKind: Record<AuditEvent["kind"], number> = {
    view: 0,
    act: 0,
    syscall: 0,
    lease: 0,
  }

  const maxViewByRoute = new Map<string, { skill: string; route: string; bytes: number; count: number }>()
  const refusalsByHandle = new Map<string, { skill: string; handle: string; count: number; lastReason: string }>()
  const conflictsBySkill = new Map<string, number>()
  const slowPaths = new Map<string, { skill: string; target: string; maxMs: number; count: number }>()
  const deniedByCap = new Map<string, { skill: string; capability: CapabilityName; count: number; lastReason: string }>()
  const usedCaps = new Set<string>()
  const observedSkills = new Set<string>()

  for (const event of events) {
    byKind[event.kind] += 1
    observedSkills.add(event.skill)

    if (event.kind === "view") {
      if (event.viewBytes > thresholds.maxViewBytes) {
        const key = `${event.skill}\0${event.route}`
        const existing = maxViewByRoute.get(key)

        if (!existing) {
          maxViewByRoute.set(key, { skill: event.skill, route: event.route, bytes: event.viewBytes, count: 1 })
        } else {
          existing.bytes = Math.max(existing.bytes, event.viewBytes)
          existing.count += 1
        }
      }

      if (event.latencyMs > thresholds.slowViewMs) {
        const key = `${event.skill}\0view:${event.route}`
        const existing = slowPaths.get(key)

        if (!existing) {
          slowPaths.set(key, { skill: event.skill, target: `view ${event.route}`, maxMs: event.latencyMs, count: 1 })
        } else {
          existing.maxMs = Math.max(existing.maxMs, event.latencyMs)
          existing.count += 1
        }
      }
    } else if (event.kind === "act") {
      if (event.status === 422) {
        const key = `${event.skill}\0${event.handle}`
        const existing = refusalsByHandle.get(key)

        if (!existing) {
          refusalsByHandle.set(key, {
            skill: event.skill,
            handle: event.handle,
            count: 1,
            lastReason: event.reason ?? "refused",
          })
        } else {
          existing.count += 1
          if (event.reason) {
            existing.lastReason = event.reason
          }
        }
      } else if (event.status === 409) {
        conflictsBySkill.set(event.skill, (conflictsBySkill.get(event.skill) ?? 0) + 1)
      }

      if (event.latencyMs > thresholds.slowActMs) {
        const key = `${event.skill}\0act:${event.handle}`
        const existing = slowPaths.get(key)

        if (!existing) {
          slowPaths.set(key, { skill: event.skill, target: `act ${event.handle}`, maxMs: event.latencyMs, count: 1 })
        } else {
          existing.maxMs = Math.max(existing.maxMs, event.latencyMs)
          existing.count += 1
        }
      }
    } else if (event.kind === "syscall") {
      if (event.decision === "allow") {
        usedCaps.add(`${event.skill}\0${event.capability}`)
      } else {
        const key = `${event.skill}\0${event.capability}`
        const existing = deniedByCap.get(key)

        if (!existing) {
          deniedByCap.set(key, {
            skill: event.skill,
            capability: event.capability,
            count: 1,
            lastReason: event.reason ?? "denied",
          })
        } else {
          existing.count += 1
          if (event.reason) {
            existing.lastReason = event.reason
          }
        }
      }

      if (event.latencyMs > thresholds.slowSyscallMs) {
        const key = `${event.skill}\0syscall:${event.capability}`
        const existing = slowPaths.get(key)

        if (!existing) {
          slowPaths.set(key, {
            skill: event.skill,
            target: `syscall ${event.capability}`,
            maxMs: event.latencyMs,
            count: 1,
          })
        } else {
          existing.maxMs = Math.max(existing.maxMs, event.latencyMs)
          existing.count += 1
        }
      }
    }
  }

  const findings: DiagnosticFinding[] = []

  for (const item of maxViewByRoute.values()) {
    findings.push({
      kind: "view_bloat",
      severity: item.bytes > thresholds.maxViewBytes * 2 ? "error" : "warn",
      skill: item.skill,
      target: item.route,
      count: item.count,
      metric: item.bytes,
      message: `route ${item.route} view peaked at ${item.bytes} bytes (budget ${thresholds.maxViewBytes} bytes)`,
    })
  }

  for (const item of refusalsByHandle.values()) {
    if (item.count >= thresholds.refusalLoopCount) {
      findings.push({
        kind: "refusal_loop",
        severity: "warn",
        skill: item.skill,
        target: item.handle,
        count: item.count,
        message: `handle "${item.handle}" refused (422) ${item.count} times (last: ${item.lastReason})`,
      })
    }
  }

  for (const [skill, count] of conflictsBySkill.entries()) {
    if (count >= thresholds.conflictChurnCount) {
      findings.push({
        kind: "conflict_churn",
        severity: "warn",
        skill,
        count,
        message: `${count} optimistic concurrency conflicts (409) detected`,
      })
    }
  }

  for (const item of slowPaths.values()) {
    findings.push({
      kind: "slow_path",
      severity: "warn",
      skill: item.skill,
      target: item.target,
      count: item.count,
      metric: item.maxMs,
      message: `${item.target} peaked at ${Math.round(item.maxMs)}ms (${item.count} slow call${item.count === 1 ? "" : "s"})`,
    })
  }

  for (const item of deniedByCap.values()) {
    if (item.count >= thresholds.capabilityDenyCount) {
      findings.push({
        kind: "capability_denied",
        severity: "error",
        skill: item.skill,
        target: item.capability,
        count: item.count,
        message: `${item.capability} denied ${item.count} time${item.count === 1 ? "" : "s"} (${item.lastReason})`,
      })
    }
  }

  if (options.permissions) {
    for (const [skill, grant] of Object.entries(options.permissions.grants)) {
      if (!observedSkills.has(skill)) {
        continue
      }

      for (const cap of Object.keys(grant.capabilities) as CapabilityName[]) {
        if (!usedCaps.has(`${skill}\0${cap}`)) {
          findings.push({
            kind: "unused_capability",
            severity: "info",
            skill,
            target: cap,
            message: `granted capability ${cap} was never exercised in this session`,
          })
        }
      }
    }
  }

  return {
    totalEvents: events.length,
    byKind,
    findings,
  }
}

export function formatDiagnosticReport(report: DiagnosticReport): string {
  const lines: string[] = [
    `audit events: ${report.totalEvents} (view=${report.byKind.view}, act=${report.byKind.act}, syscall=${report.byKind.syscall}, lease=${report.byKind.lease})`,
  ]

  if (report.findings.length === 0) {
    lines.push("health: clean (no issues flagged)")

    return lines.join("\n")
  }

  lines.push(`findings (${report.findings.length}):`)
  for (const f of report.findings) {
    lines.push(`  [${f.severity}] ${f.skill} (${f.kind}): ${f.message}`)
  }

  return lines.join("\n")
}
