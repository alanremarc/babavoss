// Per-baba auto-checkpoint save envelope and daemon runtime metadata contracts

export interface SaveEnvelope {
  readonly schemaVersion: 1
  readonly babaId: string
  readonly skill: string
  readonly title?: string
  readonly homeDir: string
  readonly gen: number
  readonly savedAt: string
  readonly state: unknown
}

export interface DaemonInfo {
  readonly pid: number
  readonly port: number
  readonly version: string
  readonly token: string
  readonly startedAt: string
  readonly dataDir: string
}
