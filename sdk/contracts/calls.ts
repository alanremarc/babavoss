// Host call contracts: the label an author gives a call, what caused it, and the person's control over it

import type { AuditActor } from "./audit.ts"
import type { CapabilityName } from "./manifest.ts"

// read: looks at something. change: alters something local. send: others will see it. run: starts something.
export type CallKind = "read" | "change" | "send" | "run"

// Optional on every host.* params object. The task author writes it for the person.
export interface CallLabel {
  // A short human name, such as "Post MR comment".
  readonly label?: string
  readonly kind?: CallKind
  // Keeps the call's arguments, path, and URL query out of the log.
  readonly sensitive?: boolean
}

export type CallOutcome = "ok" | "failed" | "declined" | "off"

export type CallControl = "auto" | "ask" | "off"

// `agent` governs calls an agent caused. `person` governs every other call, including those with no known cause.
export interface CallRule {
  readonly person?: CallControl
  readonly agent?: CallControl
}

// The `calls` key of settings*.json. A label rule beats a kind rule.
export interface CallControls {
  readonly kinds?: Readonly<Partial<Record<CallKind, CallRule>>>
  readonly labels?: Readonly<Record<string, CallRule>>
}

export interface CallCause {
  readonly id?: string
  readonly actor: AuditActor
  readonly handle?: string
  readonly route?: string
}

export interface HostCall {
  readonly taskId: string
  readonly skill: string
  readonly projectDir?: string
  readonly capability: CapabilityName
  readonly label?: string
  readonly kind?: CallKind
  readonly target: string
  readonly cause: CallCause
}

// A call waiting for the person's answer. It lives only in the daemon's memory.
export interface HeldCall extends HostCall {
  readonly id: string
  readonly heldAt: string
  readonly studioUrl: string
}

export interface ApiHeldCallsResponse {
  readonly calls: readonly HeldCall[]
  /** For one workspace: how many calls wait in every other one. */
  readonly elsewhere?: number
}

export interface ApiAnswerCallRequest {
  readonly approve: boolean
}
