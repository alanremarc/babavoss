// Save checkpoint envelope and daemon runtime metadata contracts

export interface SaveEnvelope {
  readonly schemaVersion: 1
  readonly skill: string
  readonly session: string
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
  readonly home: string
}
