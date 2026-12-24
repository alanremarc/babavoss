// Session wire contracts: VM status, snapshots, portable export, and workdirs

export const SESSION_STATUSES = ["idle", "active", "error"] as const

export type SessionStatus = (typeof SESSION_STATUSES)[number]

export function isSessionStatus(value: unknown): value is SessionStatus {
  return (SESSION_STATUSES as readonly unknown[]).includes(value)
}

export const SNAPSHOT_REASONS = ["reset", "undo", "migration", "manual"] as const

export type SnapshotReason = (typeof SNAPSHOT_REASONS)[number]

export interface Snapshot {
  readonly sessionId: string
  readonly gen: number
  readonly schema: string
  /** SHA-1 of the `program.js` that wrote the state. */
  readonly hash: string
  readonly reason: SnapshotReason
  readonly state?: unknown
  readonly createdAt: string
}

/** A session as portable JSON, for export and import. */
export interface ExportedSession {
  readonly skill: string
  readonly source?: string
  readonly schema: string
  readonly title?: string
  readonly gen?: number
  readonly state: unknown
  readonly name?: string
  readonly workdir?: string
}

export interface WorkdirInfo {
  readonly path: string
  readonly name: string
  readonly displayPath: string
  readonly missing?: boolean
  readonly isGit?: boolean
  readonly isWorktree?: boolean
  readonly branch?: string
  readonly repoRoot?: string
}
