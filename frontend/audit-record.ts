// Pure reading of the audit log: one plain line per event, its trouble, repeats folded together, and days

import type { AuditBabaEvent, AuditEvent, AuditCallEvent, DiagnosticThresholds } from "../sdk/contracts/index.ts"
import { ACTOR_NAME, readableAction } from "./babas.ts"

export type AuditWindow = "all" | "24h" | "1h"
export type AuditFilter = "all" | "changes" | "trouble"
export type Severity = "error" | "warn"

export const DEFAULT_THRESHOLDS: DiagnosticThresholds = {
  maxViewBytes: 8 * 1024,
  refusalLoopCount: 3,
  conflictChurnCount: 3,
  slowViewMs: 250,
  slowActMs: 500,
  slowCallMs: 500,
  undeclaredPathCount: 1,
}

export interface Trouble {
  readonly severity: Severity
  readonly text: string
}

export interface AuditLine {
  readonly at: string
  readonly babaId: string
  readonly skill: string
  /** Who did what: "An agent read /findings". */
  readonly text: string
  /** What it was about, or why it was refused. */
  readonly detail: string
  readonly trouble: Trouble | null
  /** The event altered the baba's state. */
  readonly changed: boolean
  /** A call the baba made by itself, such as looking for news on a timer. */
  readonly background: boolean
  /** How many equal events in a row this line stands for. */
  readonly count: number
}

export interface AuditDay {
  readonly label: string
  readonly lines: readonly AuditLine[]
}

export function formatKB(bytes: number): string {
  const kb = bytes / 1024

  return kb >= 10 ? String(Math.round(kb)) : kb.toFixed(1)
}

export function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`
}

/** The most serious thing wrong with an event. A host call takes as long as what it runs, so its time is no trouble. */
export function troubleOf(ev: AuditEvent, limits: DiagnosticThresholds = DEFAULT_THRESHOLDS): Trouble | null {
  if (ev.kind === "act") {
    if (ev.status === 409) {
      return { severity: "error", text: "Out of date" }
    }
    if (ev.status === 422) {
      return { severity: "warn", text: "Refused" }
    }

    return ev.latencyMs > limits.slowActMs ? { severity: "warn", text: `Slow, ${formatMs(ev.latencyMs)}` } : null
  }
  if (ev.kind === "call") {
    if (ev.code === "E_NOT_DECLARED") {
      return { severity: "error", text: "Not allowed" }
    }

    return ev.outcome === "failed"
      ? { severity: "error", text: ev.exitCode ? `Failed, exit ${ev.exitCode}` : ev.httpStatus ? `Failed, ${ev.httpStatus}` : "Failed" }
      : null
  }
  if (ev.kind === "view") {
    if (ev.latencyMs > limits.slowViewMs) {
      return { severity: "warn", text: `Slow, ${formatMs(ev.latencyMs)}` }
    }

    return ev.viewBytes > limits.maxViewBytes ? { severity: "warn", text: `Large, ${formatKB(ev.viewBytes)} KB` } : null
  }

  return null
}

const CALL_VERB: Readonly<Partial<Record<AuditCallEvent["call"], string>>> = {
  "host.exec": "ran",
  "host.net": "fetched",
  "host.fs.read": "read",
  "host.fs.write": "wrote",
  "host.fs.watch": "watched",
}

function callText(ev: AuditCallEvent): { readonly text: string; readonly detail: string } {
  const who = ACTOR_NAME[ev.actor]
  const verb = CALL_VERB[ev.call]
  // A call that never ran is said as such, whatever it would have done.
  const stopped = ev.outcome === "declined" ? "you declined" : ev.outcome === "off" ? "turned off" : ""
  const what = ev.label ?? (stopped || !verb ? ev.call.replace(/^host\./, "") : "")

  return {
    text: what ? `${who}: ${what}${stopped ? `, ${stopped}` : ""}` : `${who} ${verb}`,
    detail: ev.target,
  }
}

const WOKEN_BY_ITSELF: Readonly<Record<AuditBabaEvent["reason"], string>> = {
  woke: "Woke without a tab",
  shown: "Shown in a tab",
  left: "Left on no tab",
  close: "Closed",
  reload: "Reloaded",
  unused: "Fell asleep, nobody used it",
  stopped: "Its program stopped by itself",
  shutdown: "Fell asleep, the voss stopped",
  reset: "Reset",
  undo_reset: "Its reset was undone",
}

const DONE_TO_IT: Readonly<Record<AuditBabaEvent["reason"], string>> = {
  woke: "woke it without a tab",
  shown: "opened it",
  left: "closed its last tab",
  close: "closed it",
  reload: "reloaded it",
  unused: "left it unused",
  stopped: "saw its program stop",
  shutdown: "stopped the voss",
  reset: "reset it",
  undo_reset: "undid its reset",
}

/** A log can hold a reason that this Studio does not know, which reads as it was written. */
function babaText(ev: AuditBabaEvent, who: string): string {
  const known = ev.actor === "system" ? WOKEN_BY_ITSELF[ev.reason] : DONE_TO_IT[ev.reason]
  if (known) {
    return ev.actor === "system" ? known : `${who} ${known}`
  }

  return `${who}: ${readableAction(ev.reason)}`
}

export function lineOf(ev: AuditEvent, limits: DiagnosticThresholds = DEFAULT_THRESHOLDS): AuditLine {
  const who = ACTOR_NAME[ev.actor]
  const base = { at: ev.ts, babaId: ev.babaId, skill: ev.skill, trouble: troubleOf(ev, limits), changed: false, background: false, detail: "", count: 1 }

  switch (ev.kind) {
    case "act":
      return {
        ...base,
        text: `${who}: ${readableAction(ev.action)}`,
        detail: ev.status === 409 ? "the baba had changed since it was read" : ev.reason?.trim() ?? "",
        changed: ev.status === 200 && ev.genAfter > ev.genBefore,
      }
    case "view":
      return { ...base, text: ev.route === "/" ? `${who} read the view` : `${who} read ${ev.route}` }
    case "call":
      return { ...base, ...callText(ev), background: ev.actor === "system" }
    case "baba":
      return { ...base, text: babaText(ev, who) }
  }
}

const KNOWN_KINDS: Readonly<Record<AuditEvent["kind"], true>> = { act: true, view: true, call: true, baba: true }

/** One line per event. An event of a kind this Studio does not know is skipped. */
export function linesOf(events: readonly AuditEvent[], limits: DiagnosticThresholds = DEFAULT_THRESHOLDS): readonly AuditLine[] {
  return events.filter((ev) => Object.hasOwn(KNOWN_KINDS, ev.kind)).map((ev) => lineOf(ev, limits))
}

function dayOf(at: string, now: number): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) {
    return "Earlier"
  }
  const day = date.toDateString()
  if (day === new Date(now).toDateString()) {
    return "Today"
  }
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)

  return day === yesterday.toDateString() ? "Yesterday" : date.toLocaleDateString("en", { month: "short", day: "numeric" })
}

const sameLine = (a: AuditLine, b: AuditLine): boolean =>
  a.babaId === b.babaId && a.text === b.text && a.detail === b.detail && a.trouble?.text === b.trouble?.text

/** Babas look for news side by side, so their equal calls are rarely neighbours. */
const BACKGROUND_REACH = 8

/**
 * Lines newest first, under the day they happened. Equal neighbours become one line that says how many it stands for,
 * and a baba's own repeated calls also when a few other lines stand between them.
 */
export function linesByDay(lines: readonly AuditLine[], now = Date.now()): readonly AuditDay[] {
  const days: { label: string; lines: AuditLine[] }[] = []
  for (const line of [...lines].sort((a, b) => b.at.localeCompare(a.at))) {
    const label = dayOf(line.at, now)
    let day = days.at(-1)
    if (day?.label !== label) {
      day = { label, lines: [] }
      days.push(day)
    }
    const from = Math.max(0, day.lines.length - (line.background ? BACKGROUND_REACH : 1))
    const same = day.lines.findIndex((other, i) => i >= from && sameLine(other, line))
    if (same >= 0) {
      const newer = day.lines[same]!
      day.lines[same] = { ...newer, count: newer.count + line.count }
    } else {
      day.lines.push(line)
    }
  }

  return days
}

export function filterLines(
  lines: readonly AuditLine[],
  filter: AuditFilter,
  query: string,
  nameOf: (babaId: string) => string,
): readonly AuditLine[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)

  return lines.filter((line) => {
    if ((filter === "changes" && !line.changed) || (filter === "trouble" && !line.trouble)) {
      return false
    }
    const text = `${nameOf(line.babaId)} ${line.skill} ${line.babaId} ${line.text} ${line.detail} ${line.trouble?.text ?? ""}`.toLowerCase()

    return words.every((word) => text.includes(word))
  })
}

export function withinWindow<T extends { readonly ts: string }>(items: readonly T[], window: AuditWindow, now = Date.now()): readonly T[] {
  if (window === "all") {
    return items
  }
  const since = now - (window === "1h" ? 3_600_000 : 86_400_000)

  return items.filter((item) => Date.parse(item.ts) >= since)
}
