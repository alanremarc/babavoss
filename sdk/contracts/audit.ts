// Append-only audit event schema and self-diagnostics report contracts

import type { CapabilityName } from "./manifest.ts"
import type { PageState, PageTransitionReason } from "./page.ts"
import type { ConfigLayer } from "./permissions.ts"

export type AuditActor = "agent" | "person" | "system"

export interface AuditEventBase {
  readonly ts: string
  readonly pageId: string
  readonly skill: string
  readonly actor: AuditActor
  readonly projectDir?: string
  readonly scope?: "user" | "project"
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
  /** "mcp" when the act arrived through the MCP adapter rather than a browser tab or the CLI. */
  readonly via?: "mcp"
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

export interface AuditPageEvent extends AuditEventBase {
  readonly kind: "page"
  readonly from: PageState
  readonly to: PageState
  readonly reason: PageTransitionReason
}

export type AuditEvent =
  | AuditViewEvent
  | AuditActEvent
  | AuditSyscallEvent
  | AuditPageEvent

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

export interface AuditSettings {
  readonly schemaVersion: 1
  readonly enabled: boolean
  readonly thresholds: DiagnosticThresholds
}

export interface AuditSettingsPatch {
  readonly enabled?: boolean
  readonly thresholds?: Partial<DiagnosticThresholds>
}

export interface LayeredAuditSettings {
  readonly effective: AuditSettings
  readonly layers: {
    readonly user: AuditSettingsPatch
    readonly project?: AuditSettingsPatch
    readonly local?: AuditSettingsPatch
  }
  readonly files: {
    readonly user: string
    readonly project?: string
    readonly local?: string
  }
  readonly origins: {
    readonly enabled: "default" | ConfigLayer
    readonly thresholds: Readonly<Record<keyof DiagnosticThresholds, "default" | ConfigLayer>>
  }
}
