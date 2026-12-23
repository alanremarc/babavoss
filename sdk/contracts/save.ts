// What a baba's folder and the data folder hold: its state, its claim, and the running voss's own record

import type { AuditActor } from "./audit.ts"

/** Who changed a baba last, how, and when. */
export interface BabaChange {
  readonly by: AuditActor
  readonly action: string
  /** The program's own sentence about the change, when it gave one. */
  readonly summary?: string
  readonly at: string
}

/** What a baba gets once, when it is born. */
export interface Birth {
  readonly name?: string
  /** A square SVG. */
  readonly avatar?: string
}

/** A baba's `state.json`: what it remembers, and what the voss knows about it. */
export interface SavedBaba extends Birth {
  readonly schemaVersion: 1
  readonly babaId: string
  readonly skill: string
  /** What the program's view calls its subject. */
  readonly title?: string
  /** A person or an agent picked the name or the avatar after birth. */
  readonly chosen?: boolean
  /** A note only: the folder's place decides the home, because a home can move. */
  readonly homeDir: string
  readonly gen: number
  readonly savedAt: string
  readonly change?: BabaChange
  /** The form of the body in `state`. Missing when the body was written before forms existed, or when there is none. */
  readonly form?: string
  /** The hash of the firmware that wrote the body. Missing when `form` is. */
  readonly version?: string
  /** The body: what the program dumped, or `null` for a baba that starts clean. */
  readonly state: unknown
}

/** A baba's `runtime.json`: the voss that runs it now. A claim whose voss is gone is free to take. */
export interface RuntimeClaim {
  readonly pid: number
  readonly startedAt: string
  readonly port: number
}

/** The state a blueprint shares between its babas in one home. A write that names an older `version` is refused. */
export interface BlueprintState<T = unknown> {
  readonly state: T | null
  readonly version: string
}

/** `runtime/voss.json`: how to reach the running voss. */
export interface VossInfo {
  readonly pid: number
  readonly port: number
  readonly version: string
  readonly token: string
  readonly startedAt: string
  readonly dataDir: string
}
