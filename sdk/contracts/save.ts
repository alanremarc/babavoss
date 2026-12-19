// Per-task auto-checkpoint save envelope, named/auto snapshots, and daemon runtime metadata contracts

export interface SaveEnvelope {
  readonly schemaVersion: 1
  readonly taskId: string
  readonly skill: string
  readonly title?: string
  readonly projectDir: string
  readonly gen: number
  readonly savedAt: string
  readonly state: unknown
}

export interface TaskSnapshotMeta {
  readonly id: string
  readonly taskId: string
  readonly skill: string
  readonly projectDir: string
  readonly label?: string
  readonly auto?: boolean
  readonly title?: string
  readonly gen: number
  readonly createdAt: string
}

export interface TaskSnapshotFile {
  readonly schemaVersion: 1
  readonly meta: TaskSnapshotMeta
  readonly state: unknown
}

export interface DaemonInfo {
  readonly pid: number
  readonly port: number
  readonly version: string
  readonly token: string
  readonly startedAt: string
  readonly home: string
}
