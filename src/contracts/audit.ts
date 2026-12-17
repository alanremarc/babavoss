// Append-only audit event schema and self-diagnostics report contracts

import type { LeaseReason, LeaseState } from "./lease.ts"
import type { CapabilityName } from "./manifest.ts"

export type AuditActor = "agent" | "person" | "system"

export interface AuditEventBase {
  readonly ts: string
  readonly session: string
  readonly skill: string
  readonly actor: AuditActor
}

export interface AuditViewEvent extends AuditEventBase {
  readonly kind: "view"
  readonly route: string
  readonly gen: number
  readonly viewBytes: number
  readonly diffBytes: number
  readonly latencyMs: number
}

export interface AuditActEvent extends AuditEventBase {
  readonly kind: "act"
  readonly handle: string
  readonly genBefore: number
  readonly genAfter: number
  readonly status: 200 | 422 | 409
  readonly quiet: boolean
  readonly reason?: string
  readonly latencyMs: number
}

export interface AuditSyscallEvent extends AuditEventBase {
  readonly kind: "syscall"
  readonly capability: CapabilityName
  readonly target: string
  readonly decision: "allow" | "deny"
  readonly reason?: string
  readonly latencyMs: number
}

export interface AuditLeaseEvent extends AuditEventBase {
  readonly kind: "lease"
  readonly from: LeaseState
  readonly to: LeaseState
  readonly reason: LeaseReason
}

export type AuditEvent =
  | AuditViewEvent
  | AuditActEvent
  | AuditSyscallEvent
  | AuditLeaseEvent

export type DiagnosticKind =
  | "view_bloat"
  | "refusal_loop"
  | "conflict_churn"
  | "slow_path"
  | "capability_denied"
  | "unused_capability"

export type DiagnosticSeverity = "info" | "warn" | "error"

export interface DiagnosticFinding {
  readonly kind: DiagnosticKind
  readonly severity: DiagnosticSeverity
  readonly skill: string
  readonly message: string
  readonly count?: number
  readonly metric?: number
  readonly target?: string
}

export interface DiagnosticThresholds {
  readonly maxViewBytes: number
  readonly refusalLoopCount: number
  readonly conflictChurnCount: number
  readonly slowViewMs: number
  readonly slowActMs: number
  readonly slowSyscallMs: number
  readonly capabilityDenyCount: number
}

export interface DiagnosticReport {
  readonly totalEvents: number
  readonly byKind: Readonly<Record<AuditEvent["kind"], number>>
  readonly findings: readonly DiagnosticFinding[]
}
