// HTTP and SSE wire contracts, shared with host/internal/ports/wire.go

import type { AuditEvent, JournalEntry } from "./audit.ts"
import type { ActResult, DeclaredPaths, HostCallDecl, SessionView, ViewDiff } from "./program.ts"
import type { SessionStatus, Snapshot, WorkdirInfo } from "./session.ts"
import type { Settings } from "./settings.ts"

// Errors

export type ErrorCode =
  | "E_NOT_FOUND"
  | "E_SKILL_NAME"
  | "E_CONFLICT"
  | "E_SCHEMA"
  | "E_PROGRAM"
  | "E_NOT_DECLARED"
  | "E_OUTSIDE"
  | "E_OFF"
  | "E_TIMEOUT"
  | "E_UNAUTHORIZED"
  | "E_INVALID"

export interface ErrorResponse {
  readonly ok: false
  readonly code: ErrorCode
  readonly message: string
}

// Daemon

export interface PingResponse {
  readonly ok: true
  readonly pid: number
  readonly port: number
  readonly version: string
  readonly startedAt: string
}

export interface ServiceStatus {
  readonly supported: boolean
  readonly installed: boolean
  readonly running: boolean
  readonly unitFile?: string
}

export interface StatusResponse {
  readonly pid: number
  readonly port: number
  readonly url: string
  readonly version: string
  readonly dataDir: string
  readonly distDir: string
  readonly machineName: string
  readonly memoryBytes: number
  readonly cpuMs: number
  readonly activeSessions: number
  readonly totalSessions: number
  /** The daemon runs without the login service. */
  readonly ephemeral: boolean
  readonly service: ServiceStatus
  readonly settings: Settings
}

export interface ServiceActionRequest {
  readonly action: "install" | "remove" | "restart"
}

// Skills and workdirs

export interface SkillSummary {
  readonly name: string
  readonly description: string
  readonly source?: string
  readonly version?: string
  readonly schemas: readonly string[]
  readonly hash: string
  readonly distDir: string
  readonly hasScreen: boolean
  readonly paths?: DeclaredPaths
  readonly calls?: readonly HostCallDecl[]
  /** Why the program cannot load. */
  readonly broken?: string
  /** The workdir asked about has the folder of this skill, wherever its build is. */
  readonly local: boolean
}

export interface SkillsResponse {
  readonly skills: readonly SkillSummary[]
}

export interface WorkdirsResponse {
  readonly workdirs: readonly WorkdirInfo[]
  readonly worktrees: readonly WorkdirInfo[]
}

// Sessions

export interface SessionSummary {
  readonly sessionId: string
  readonly name: string
  readonly title: string
  readonly skill: string
  readonly source?: string
  readonly schema: string
  readonly hash: string
  readonly status: SessionStatus
  /** Set when `status` is `error`. */
  readonly error?: string
  readonly viewers: number
  /** Put away: off the lists until it is opened or gets a new gen. */
  readonly closed?: boolean
  readonly gen: number
  readonly route: string
  readonly workdir?: string
  readonly url: string
  readonly screenUrl: string
  readonly canUndo: boolean
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SessionsResponse {
  readonly sessions: readonly SessionSummary[]
}

export interface CreateSessionRequest {
  readonly skill: string
  readonly workdir?: string
  readonly name?: string
  readonly title?: string
}

export interface ForkSessionRequest {
  /** The snapshot to clone. Without it, the current state. */
  readonly gen?: number
  readonly name?: string
}

export interface RenameSessionRequest {
  readonly name: string
}

export interface UndoSessionRequest {
  readonly gen?: number
}

export interface SnapshotsResponse {
  readonly snapshots: readonly Snapshot[]
}

// View and act

export interface ViewResponse {
  readonly session: SessionSummary
  readonly gen: number
  /** False when `diff` covers everything since `sinceGen`. */
  readonly full: boolean
  readonly sinceGen?: number
  readonly view: SessionView
  readonly text: string
  readonly diff?: ViewDiff
}

export interface ActStep {
  readonly action: string
  readonly payload?: unknown
  readonly route?: string
}

/** One action, or several as `steps`. */
export interface ActRequest {
  readonly action?: string
  readonly payload?: unknown
  readonly route?: string
  readonly steps?: readonly ActStep[]
  /** Compare-and-set: another current gen answers with `ConflictResponse`. */
  readonly ifGen?: number
  readonly actor?: string
}

export interface ActResponse {
  readonly ok: boolean
  readonly status: number
  readonly gen: number
  readonly result: ActResult
  readonly view?: SessionView
  readonly text: string
  readonly session?: SessionSummary
}

export interface ConflictResponse {
  readonly ok: false
  readonly status: 409
  readonly code: "E_CONFLICT"
  readonly message: string
  readonly expectedGen: number
  readonly currentGen: number
  /** Absent when `expectedGen` has left the view ring. */
  readonly diff?: ViewDiff
  readonly view: SessionView
  readonly text: string
}

// Audit and journal

export interface AuditEventsResponse {
  readonly events: readonly AuditEvent[]
}

export interface JournalsResponse {
  readonly entries: readonly JournalEntry[]
}

export interface CreateJournalRequest {
  /** A session id or a skill name. */
  readonly target: string
  readonly workdir?: string
  readonly text: string
}

// SSE

/** `gen` stays the same when a watched file, not an act, changed the view. */
export interface SSEViewChangeEvent {
  readonly gen: number
  readonly view: SessionView
  readonly text?: string
  readonly diff?: ViewDiff
}

export interface SSEReloadEvent {
  readonly gen: number
}

export interface SSESessionErrorEvent {
  readonly code: ErrorCode
  readonly message: string
}

export interface SSEGlobalEvent {
  readonly type: "sessions_changed" | "skills_changed" | "settings_changed" | "audit_appended"
  readonly sessionId?: string
  readonly skill?: string
}

// HUD page

/** What the daemon hands the HUD page when it loads. */
export interface HudBootstrap {
  readonly port: number
  readonly token?: string
  readonly version: string
  readonly machineName: string
  readonly settings: Settings
  readonly initialWorkdir?: string
}
