// Audit rules: turns events and journal entries into lines to read, and the page's choices into query filters

import type { AuditEvent, EventFilter, EventKind, JournalEntry, JournalFilter } from "../contracts/index.ts"
import { formatBytes, formatLatency } from "./format.ts"

export const EVENT_TABS = ["all", "call", "act", "view", "vm"] as const

export type EventTab = (typeof EVENT_TABS)[number]

export type Tone = "neutral" | "warning" | "error"

export interface AuditBadge {
  readonly text: string
  readonly tone: Tone
}

export interface EventLine {
  readonly kind: EventKind
  /** What happened, such as an action's name or a call's label. */
  readonly title: string
  /** On what, or with which outcome. */
  readonly detail: string
  /** Who, at which gen, and at what cost. */
  readonly meta: readonly string[]
  readonly badges: readonly AuditBadge[]
}

const OK_OUTCOMES: ReadonlySet<string> = new Set(["", "ok"])

function actBadges(status: number | undefined): readonly AuditBadge[] {
  if (status === undefined || status < 400) return []
  if (status === 409) return [{ text: "409 conflict", tone: "warning" }]
  if (status === 422) return [{ text: "422 refused", tone: "warning" }]

  return [{ text: String(status), tone: "error" }]
}

const genOf = (gen: number | undefined): string | undefined => (gen === undefined ? undefined : `gen ${gen}`)

/** The gens around an act. They are equal when it changed nothing. */
function genStep({ gen, genBefore, genAfter }: AuditEvent): string | undefined {
  if (genBefore === undefined || genAfter === undefined) return genOf(gen)

  return genBefore === genAfter ? genOf(genAfter) : `gen ${genBefore} → ${genAfter}`
}

const keep = (...parts: readonly (string | undefined)[]): readonly string[] =>
  parts.filter((part): part is string => Boolean(part))

const joinParts = (...parts: readonly (string | undefined)[]): string => keep(...parts).join(" · ")

export function formatEvent(event: AuditEvent): EventLine {
  const latency = event.latencyMs === undefined ? undefined : formatLatency(event.latencyMs)

  switch (event.kind) {
    case "act":
      return {
        kind: "act",
        title: event.action ?? "act",
        detail: joinParts(event.summary, event.reason),
        meta: keep(event.actor, genStep(event), latency),
        badges: actBadges(event.status),
      }
    case "call": {
      const outcome = event.outcome ?? ""

      return {
        kind: "call",
        title: event.label || event.callName || "call",
        detail: joinParts(event.label ? event.callName : undefined, event.target),
        meta: keep(joinCause(event), latency),
        badges: [
          ...(event.unnamed ? [{ text: "unnamed", tone: "warning" } as const] : []),
          ...(OK_OUTCOMES.has(outcome) ? [] : [{ text: outcome, tone: "error" } as const]),
        ],
      }
    }
    case "view":
      return {
        kind: "view",
        title: event.route || "/",
        detail: joinParts(
          event.viewBytes === undefined ? undefined : `view ${formatBytes(event.viewBytes)}`,
          event.diffBytes === undefined ? undefined : `diff ${formatBytes(event.diffBytes)}`,
        ),
        meta: keep(event.actor, genOf(event.gen), latency),
        badges: [],
      }
    case "vm":
      return {
        kind: "vm",
        title: [event.fromStatus, event.toStatus].filter(Boolean).join(" → ") || "vm",
        detail: event.reason ?? "",
        meta: keep(event.prngSeed ? `seed ${event.prngSeed}` : undefined, latency),
        badges: event.toStatus === "error" ? [{ text: "error", tone: "error" }] : [],
      }
  }
}

function joinCause({ causeActor, causeOp }: AuditEvent): string | undefined {
  return causeActor || causeOp ? [causeActor, causeOp].filter(Boolean).join(" ") : undefined
}

export interface JournalLine {
  readonly text: string
  readonly about: string
  readonly badges: readonly AuditBadge[]
}

/** `sessionName` is the current name of the entry's session, when it is still there. */
export function formatJournalEntry(entry: JournalEntry, sessionName?: string): JournalLine {
  return {
    text: entry.text,
    about: joinParts(
      entry.skill,
      sessionName ?? entry.sessionId,
      entry.gen === undefined ? undefined : `gen ${entry.gen}`,
    ),
    badges: entry.stale ? [{ text: "stale", tone: "neutral" }] : [],
  }
}

export interface AuditChoice {
  readonly tab: EventTab
  readonly unnamedOnly: boolean
  readonly sessionId?: string
  readonly skill?: string
}

/** Only calls can be unnamed, so asking for those alone leaves the tab aside. */
export function toEventFilter({ tab, unnamedOnly, sessionId, skill }: AuditChoice): EventFilter {
  const kind = unnamedOnly ? "call" : tab === "all" ? undefined : tab

  return {
    ...(sessionId ? { sessionId } : {}),
    ...(skill ? { skill } : {}),
    ...(kind ? { kind } : {}),
    ...(unnamedOnly ? { unnamedOnly } : {}),
  }
}

export function toJournalFilter({ sessionId, skill }: Pick<AuditChoice, "sessionId" | "skill">): JournalFilter {
  return { ...(sessionId ? { sessionId } : {}), ...(skill ? { skill } : {}) }
}

/** Joins pages of events: each event once, the newest first. */
export function mergeEvents(...pages: readonly (readonly AuditEvent[])[]): readonly AuditEvent[] {
  const byId = new Map(pages.flat().map((event) => [event.id, event]))

  return [...byId.values()].sort((a, b) => b.id - a.id)
}
