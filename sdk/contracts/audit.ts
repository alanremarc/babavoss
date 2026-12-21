// Append-only audit event schema, agent journal entries, and self-diagnostics report contracts

import type { CallKind, CallOutcome } from "./calls.ts"
import type { ErrorCode } from "./errors.ts"
import type { CapabilityName } from "./manifest.ts"
import type { TaskState, TaskTransitionReason } from "./task.ts"
import type { ConfigLayer } from "./scope.ts"

export type AuditActor = "agent" | "person" | "system"

export interface AuditEventBase {
  readonly ts: string
  readonly taskId: string
  readonly skill: string
  readonly actor: AuditActor
  readonly projectDir?: string
  readonly scope?: "user" | "project"
  readonly bundleSha256?: string
}

export interface AuditViewEvent extends AuditEventBase {
  readonly kind: "view"
  readonly route: string
  readonly gen: number
  readonly viewBytes: number
  readonly diffBytes: number
  readonly maxFactBytes?: number
  readonly maxFactDepth?: number
  readonly factsHash?: string
  readonly undocumentedHandles?: number
  readonly fullRead?: boolean
  readonly latencyMs: number
}

export interface AuditActEvent extends AuditEventBase {
  readonly kind: "act"
  readonly handle: string
  readonly route?: string
  readonly genBefore: number
  readonly genAfter: number
  readonly status: 200 | 422 | 409
  readonly quiet: boolean
  readonly offered?: boolean
  readonly handleHasParams?: boolean
  readonly emptySummary?: boolean
  readonly emptyDiff?: boolean
  readonly viewBytes?: number
  readonly diffBytes?: number
  readonly reason?: string
  readonly latencyMs: number
}

export interface AuditSyscallEvent extends AuditEventBase {
  readonly kind: "syscall"
  readonly capability: CapabilityName
  readonly label?: string
  readonly callKind?: CallKind
  readonly target: string
  // The act or view that caused the call. Absent when the cause is unknown.
  readonly handle?: string
  readonly route?: string
  readonly outcome: CallOutcome
  readonly code?: ErrorCode
  readonly exitCode?: number
  readonly httpStatus?: number
  readonly resultBytes: number
  readonly reason?: string
  // Time spent waiting for the person. latencyMs does not include it.
  readonly waitMs?: number
  readonly latencyMs: number
}

export interface AuditTaskEvent extends AuditEventBase {
  readonly kind: "task"
  readonly from: TaskState
  readonly to: TaskState
  readonly reason: TaskTransitionReason
}

export type AuditEvent =
  | AuditViewEvent
  | AuditActEvent
  | AuditSyscallEvent
  | AuditTaskEvent

// The audited trouble a journal entry was written after.
export interface JournalAnchor {
  readonly ts: string
  readonly kind: "act" | "syscall"
  readonly target: string
  readonly outcome: "422" | "409" | "deny" | Exclude<CallOutcome, "ok">
  readonly reason?: string
}

// One line of testimony about a skill. The author writes `text`; the CLI and the daemon stamp everything else.
export interface JournalEntry {
  readonly ts: string
  readonly skill: string
  readonly text: string
  readonly actor: AuditActor
  readonly taskId?: string
  // The checkout the author worked in: one journal serves every worktree of a repository.
  readonly projectDir?: string
  // The agent session that wrote the entry, as "<harness>:<id>".
  readonly session?: string
  readonly gen?: number
  readonly bundleSha256?: string
  readonly after?: JournalAnchor
  // Derived on read: the skill has been rebuilt since this entry was written.
  readonly stale?: boolean
}

export type DiagnosticKind =
  | "view_bloat"
  | "refusal_loop"
  | "conflict_churn"
  | "slow_path"
  | "capability_denied"
  | "unstructured_fact"
  | "unscoped_route"
  | "diff_amplification"
  | "offered_handle_refused"
  | "undocumented_handle"
  | "vague_answer"
  | "noisy_gen_churn"
  | "read_storm"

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
