// Host call contracts: the name a firmware gives a call, what caused it, and the person's control over it

import type { AuditActor } from "./audit.ts"
import type { HostCallName } from "./firmware.ts"

// read: looks at something. change: alters something local. send: others will see it. run: starts something.
export type CallKind = "read" | "change" | "send" | "run"

/**
 * One host call a firmware says it can make. The author writes it for the person. A call on blueprint state needs none.
 */
export interface NamedCall {
  readonly call: Exclude<HostCallName, `host.blueprint.${string}`>
  /** A short human name on one line, such as "Post MR comment". Every call has one of its own. */
  readonly label: string
  readonly kind: CallKind
  /** Keeps the call's arguments, path, and URL query out of the log. */
  readonly sensitive?: boolean
}

/** On every host.* params object: the label of the named call this is. A call without one still runs, and the log marks it. */
export interface CallLabel {
  readonly label?: string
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
  readonly action?: string
  readonly route?: string
}

export interface HostCall {
  readonly babaId: string
  readonly skill: string
  readonly homeDir?: string
  readonly call: HostCallName
  readonly label?: string
  readonly kind?: CallKind
  readonly target: string
  readonly cause: CallCause
}

// A call waiting for the person's answer. It lives only in the voss's memory.
export interface HeldCall extends HostCall {
  readonly id: string
  readonly heldAt: string
  readonly studioUrl: string
}

/** Every call that waits, whichever home its baba lives in. */
export interface ApiHeldCallsResponse {
  readonly calls: readonly HeldCall[]
}

export interface ApiAnswerCallRequest {
  readonly approve: boolean
}
