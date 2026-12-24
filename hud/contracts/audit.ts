// Audit wire contracts: events, friction journal entries, and the filters that query them

import type { HostCallName } from "./program.ts"
import type { SessionStatus } from "./session.ts"

export const EVENT_KINDS = ["view", "act", "call", "vm"] as const

export type EventKind = (typeof EVENT_KINDS)[number]

export function isEventKind(value: unknown): value is EventKind {
  return (EVENT_KINDS as readonly unknown[]).includes(value)
}

/** One row of the `events` table. `kind` decides which optional fields are set. */
export interface AuditEvent {
  readonly id: number
  readonly ts: string
  readonly kind: EventKind
  readonly sessionId?: string
  readonly sessionName?: string
  readonly skill?: string
  readonly workdir?: string
  readonly actor?: string
  readonly gen?: number
  readonly genBefore?: number
  readonly genAfter?: number
  readonly route?: string
  readonly action?: string
  /** 200 committed, 409 conflict, 422 refused. */
  readonly status?: number
  readonly summary?: string
  readonly reason?: string
  readonly callName?: HostCallName
  readonly label?: string
  /** The call matches no label in `about.calls`. */
  readonly unnamed?: boolean
  readonly target?: string
  readonly causeActor?: string
  readonly causeOp?: string
  readonly outcome?: string
  readonly fromStatus?: SessionStatus
  readonly toStatus?: SessionStatus
  readonly prngSeed?: string
  readonly viewBytes?: number
  readonly diffBytes?: number
  readonly latencyMs?: number
}

export interface EventFilter {
  readonly sessionId?: string
  readonly skill?: string
  readonly workdir?: string
  readonly kind?: EventKind
  readonly actor?: string
  readonly unnamedOnly?: boolean
  /** Pages back: only events with a smaller id. */
  readonly beforeId?: number
  readonly limit?: number
}

export interface JournalEntry {
  readonly id: number
  readonly ts: string
  readonly skill: string
  readonly workdir?: string
  readonly sessionId?: string
  readonly gen?: number
  readonly hash?: string
  readonly afterEventId?: number
  readonly text: string
  /** Computed on read: the program hash has changed since the entry was written. */
  readonly stale: boolean
}

export interface JournalFilter {
  readonly skill?: string
  readonly workdir?: string
  readonly sessionId?: string
  readonly limit?: number
}
