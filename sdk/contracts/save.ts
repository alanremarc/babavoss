// Per-page auto-checkpoint save envelope, named/auto snapshots, and daemon runtime metadata contracts

export interface SaveEnvelope {
  readonly schemaVersion: 1
  readonly pageId: string
  readonly skill: string
  readonly title?: string
  readonly projectDir: string
  readonly gen: number
  readonly savedAt: string
  readonly state: unknown
}

export interface PageSnapshotMeta {
  readonly id: string
  readonly pageId: string
  readonly skill: string
  readonly projectDir: string
  readonly label?: string
  readonly auto?: boolean
  readonly title?: string
  readonly gen: number
  readonly createdAt: string
}

export interface PageSnapshotFile {
  readonly schemaVersion: 1
  readonly meta: PageSnapshotMeta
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
