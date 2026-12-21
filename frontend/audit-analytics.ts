// Pure audit telemetry analytics: one clean-rate metric folded into activity-ordered columns, per-target rows, and vitals

import type { AuditEvent, DiagnosticThresholds, JournalEntry } from "../sdk/contracts/index.ts"

export type AuditWindowKind = "all" | "24h" | "1h"

export const DEFAULT_THRESHOLDS: DiagnosticThresholds = {
  maxViewBytes: 8 * 1024,
  refusalLoopCount: 3,
  conflictChurnCount: 3,
  slowViewMs: 250,
  slowActMs: 500,
  slowSyscallMs: 500,
  capabilityDenyCount: 1,
}

export type TroubleKind = "conflict" | "denied" | "refused" | "slow" | "heavy" | "surface"

export const TROUBLE_KINDS: readonly TroubleKind[] = ["conflict", "denied", "refused", "slow", "heavy", "surface"]

export type TroubleCounts = Readonly<Record<TroubleKind, number>>

export type AuditSeverity = "error" | "warn"

export type AuditVerdict = "idle" | "smooth" | "improving" | "rough" | "attention"

export interface AuditCell {
  readonly total: number
  readonly bad: number
  readonly severity: AuditSeverity | null
  readonly trouble: TroubleCounts
}

export interface AuditColumn extends AuditCell {
  readonly index: number
  readonly startMs: number | null
  readonly endMs: number | null
  // Clean rate over a trailing window of columns, so the line reads as "how it is going lately".
  readonly cleanPct: number
  readonly reloads: number
  // Journal entries written while this column's operations were the latest: the agent's "why" for this stretch.
  readonly notes: readonly JournalEntry[]
  readonly p95Ms: number
  readonly avgSentKB: number
}

export interface AuditRow extends AuditCell {
  readonly name: string
  readonly cells: readonly AuditCell[]
  readonly cleanPct: number
  readonly trend: number | null
}

export interface AuditAnalytics {
  readonly totalEvents: number
  readonly operations: number
  readonly bad: number
  readonly cleanPct: number
  readonly trend: number | null
  readonly verdict: AuditVerdict
  readonly trouble: TroubleCounts
  readonly p50LatencyMs: number
  readonly p95LatencyMs: number
  readonly latencyDeltaMs: number | null
  readonly avgViewBytes: number
  readonly avgSentBytes: number
  readonly diffSavingsPct: number
  readonly actors: Readonly<Record<AuditEvent["actor"], number>>
  readonly columns: readonly AuditColumn[]
  readonly rows: readonly AuditRow[]
  readonly hiddenRows: number
}

const MAX_COLUMNS = 36
const MAX_ROWS = 8
const MIN_TREND_SAMPLE = 6

type Operation = Exclude<AuditEvent, { readonly kind: "task" }>

function isOperation(ev: AuditEvent): ev is Operation {
  return ev.kind !== "task"
}

function isUiRoute(route: string): boolean {
  return route === "/ui" || route.startsWith("/ui/")
}

export function eventTroubles(
  ev: AuditEvent,
  t: DiagnosticThresholds = DEFAULT_THRESHOLDS,
): readonly TroubleKind[] {
  const out: TroubleKind[] = []
  if (ev.kind === "act") {
    if (ev.status === 409) {
      out.push("conflict")
    } else if (ev.status === 422) {
      out.push("refused")
      if (ev.actor === "agent" && (ev.offered === true || (ev.reason !== undefined && ev.reason.trim().length < 12))) {
        out.push("surface")
      }
    } else if (ev.status === 200 && ev.actor === "agent") {
      const diffAmp =
        (ev.viewBytes ?? 0) >= 1024 &&
        (ev.diffBytes ?? 0) > 0 &&
        (ev.diffBytes ?? 0) / (ev.viewBytes ?? 1) >= 0.75
      if (ev.emptyDiff || diffAmp) {
        out.push("surface")
      }
    }
    if (ev.latencyMs > t.slowActMs) {
      out.push("slow")
    }
  } else if (ev.kind === "syscall") {
    if (ev.code === "E_CAPABILITY_DENIED") {
      out.push("denied")
    }
    if (ev.latencyMs > t.slowSyscallMs) {
      out.push("slow")
    }
  } else if (ev.kind === "view") {
    if (ev.latencyMs > t.slowViewMs) {
      out.push("slow")
    }
    if (ev.viewBytes > t.maxViewBytes) {
      out.push("heavy")
    }
    if (
      ev.actor === "agent" &&
      !isUiRoute(ev.route) &&
      ((ev.maxFactBytes ?? 0) > 1024 || (ev.maxFactDepth ?? 0) > 3 || (ev.undocumentedHandles ?? 0) > 0)
    ) {
      out.push("surface")
    }
  }

  return out
}

export function troubleSeverity(kind: TroubleKind): AuditSeverity {
  return kind === "conflict" || kind === "denied" ? "error" : "warn"
}

export function isBadEvent(ev: AuditEvent, thresholds: DiagnosticThresholds = DEFAULT_THRESHOLDS): boolean {
  return eventTroubles(ev, thresholds).length > 0
}

export function badEventSeverity(
  ev: AuditEvent,
  thresholds: DiagnosticThresholds = DEFAULT_THRESHOLDS,
): AuditSeverity | null {
  const troubles = eventTroubles(ev, thresholds)
  if (troubles.length === 0) {
    return null
  }

  return troubles.some((k) => troubleSeverity(k) === "error") ? "error" : "warn"
}

export function filterEventsByWindow<T extends { readonly ts: string }>(
  events: readonly T[],
  windowKind: AuditWindowKind,
  nowMs = Date.now(),
): readonly T[] {
  if (windowKind === "all") {
    return events
  }
  const cutoff = nowMs - (windowKind === "1h" ? 3_600_000 : 86_400_000)

  return events.filter((ev) => {
    const ts = Date.parse(ev.ts)

    return Number.isFinite(ts) && ts >= cutoff
  })
}

interface Acc {
  total: number
  bad: number
  error: boolean
  trouble: Record<TroubleKind, number>
}

function newAcc(): Acc {
  return { total: 0, bad: 0, error: false, trouble: { conflict: 0, denied: 0, refused: 0, slow: 0, heavy: 0, surface: 0 } }
}

function addTo(acc: Acc, troubles: readonly TroubleKind[]): void {
  acc.total += 1
  if (troubles.length === 0) {
    return
  }
  acc.bad += 1
  for (const kind of troubles) {
    acc.trouble[kind] += 1
    if (troubleSeverity(kind) === "error") {
      acc.error = true
    }
  }
}

function toCell(acc: Acc): AuditCell {
  return {
    total: acc.total,
    bad: acc.bad,
    severity: acc.bad === 0 ? null : acc.error ? "error" : "warn",
    trouble: acc.trouble,
  }
}

// Whole-number clean rate that never rounds a flawed sample up to a perfect 100.
function cleanRate(total: number, bad: number): number {
  if (total === 0 || bad === 0) {
    return 100
  }

  return Math.min(99, Math.round(((total - bad) / total) * 100))
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return 0
  }
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))

  return sorted[idx] ?? 0
}

function latencyOf(op: Operation): number {
  return Number.isFinite(op.latencyMs) ? Math.max(0, op.latencyMs) : 0
}

function sentBytes(viewBytes: number, diffBytes: number): number {
  return Math.max(0, diffBytes > 0 ? Math.min(diffBytes, viewBytes) : viewBytes)
}

function columnCount(operations: number): number {
  if (operations <= 12) {
    return operations
  }

  return Math.max(12, Math.min(MAX_COLUMNS, Math.round(Math.sqrt(operations) * 2.5)))
}

function rowKey(op: Operation, skillScoped: boolean): string {
  if (!skillScoped) {
    return op.skill
  }
  if (op.kind === "act") {
    return op.handle
  }
  if (op.kind === "syscall") {
    return op.capability.replace(/^host\./, "")
  }

  return `view ${op.route}`
}

function halfTrend(flags: readonly boolean[]): number | null {
  if (flags.length < MIN_TREND_SAMPLE) {
    return null
  }
  const mid = Math.floor(flags.length / 2)
  const badIn = (slice: readonly boolean[]) => slice.reduce((n, bad) => n + (bad ? 1 : 0), 0)
  const early = flags.slice(0, mid)
  const late = flags.slice(mid)

  return cleanRate(late.length, badIn(late)) - cleanRate(early.length, badIn(early))
}

export function computeAuditAnalytics(
  events: readonly AuditEvent[],
  thresholds: DiagnosticThresholds = DEFAULT_THRESHOLDS,
  opts: { readonly skillScoped?: boolean; readonly journal?: readonly JournalEntry[] } = {},
): AuditAnalytics {
  const skillScoped = Boolean(opts.skillScoped)
  // Array.prototype.sort is stable, so events sharing (or lacking) a timestamp keep their log order.
  const sorted = [...events].sort((a, b) => {
    const ta = Date.parse(a.ts)
    const tb = Date.parse(b.ts)

    return Number.isFinite(ta) && Number.isFinite(tb) ? ta - tb : 0
  })

  const ops = sorted.filter(isOperation)
  const n = columnCount(ops.length)
  const colOf = (opIndex: number) => Math.min(n - 1, Math.floor((opIndex * n) / ops.length))

  const overall = newAcc()
  const colAccs: Acc[] = Array.from({ length: n }, newAcc)
  const colLats: number[][] = Array.from({ length: n }, () => [])
  const colSent: { sum: number; count: number }[] = Array.from({ length: n }, () => ({ sum: 0, count: 0 }))
  const colSpan: { start: number | null; end: number | null }[] = Array.from({ length: n }, () => ({
    start: null,
    end: null,
  }))
  const colReloads: number[] = Array.from({ length: n }, () => 0)
  const colNotes: JournalEntry[][] = Array.from({ length: n }, () => [])
  const opTimes: number[] = []
  const rowAccs = new Map<string, { overall: Acc; cells: Acc[]; flags: boolean[] }>()
  const actors = { agent: 0, person: 0, system: 0 }
  const allLats: number[] = []
  const allFlags: boolean[] = []
  const opLats: number[] = []
  let viewCount = 0
  let viewBytesSum = 0
  let sentBytesSum = 0

  let opIndex = 0
  for (const ev of sorted) {
    if (!isOperation(ev)) {
      // A reload marks the column of the next operation: "what happened after feedback landed".
      if (ev.reason === "reload" && n > 0) {
        colReloads[colOf(Math.min(opIndex, ops.length - 1))]! += 1
      }
      continue
    }

    const c = colOf(opIndex)
    opIndex += 1
    const troubles = eventTroubles(ev, thresholds)
    addTo(overall, troubles)
    addTo(colAccs[c]!, troubles)
    allFlags.push(troubles.length > 0)
    actors[ev.actor] += 1

    const key = rowKey(ev, skillScoped)
    let row = rowAccs.get(key)
    if (!row) {
      row = { overall: newAcc(), cells: Array.from({ length: n }, newAcc), flags: [] }
      rowAccs.set(key, row)
    }
    addTo(row.overall, troubles)
    addTo(row.cells[c]!, troubles)
    row.flags.push(troubles.length > 0)

    const lat = latencyOf(ev)
    allLats.push(lat)
    opLats.push(lat)
    colLats[c]!.push(lat)

    if (ev.kind === "view") {
      const sent = sentBytes(ev.viewBytes, ev.diffBytes)
      viewCount += 1
      viewBytesSum += Math.max(0, ev.viewBytes)
      sentBytesSum += sent
      colSent[c]!.sum += sent
      colSent[c]!.count += 1
    }

    const ts = Date.parse(ev.ts)
    opTimes.push(Number.isFinite(ts) ? ts : (opTimes.at(-1) ?? 0))
    if (Number.isFinite(ts)) {
      const span = colSpan[c]!
      span.start = span.start ?? ts
      span.end = ts
    }
  }

  // An entry lands on the column of the last operation that preceded it (the first column if none did).
  if (n > 0) {
    for (const entry of opts.journal ?? []) {
      const ts = Date.parse(entry.ts)
      if (!Number.isFinite(ts)) {
        continue
      }
      let before = 0
      while (before < opTimes.length && opTimes[before]! <= ts) {
        before += 1
      }
      colNotes[colOf(Math.max(0, before - 1))]!.push(entry)
    }
  }

  const rollWindow = Math.max(1, Math.ceil(n / 6))
  const columns: AuditColumn[] = colAccs.map((acc, i) => {
    let total = 0
    let bad = 0
    for (let j = Math.max(0, i - rollWindow + 1); j <= i; j += 1) {
      total += colAccs[j]!.total
      bad += colAccs[j]!.bad
    }
    const lats = [...colLats[i]!].sort((a, b) => a - b)
    const sent = colSent[i]!

    return {
      ...toCell(acc),
      index: i,
      startMs: colSpan[i]!.start,
      endMs: colSpan[i]!.end,
      cleanPct: cleanRate(total, bad),
      reloads: colReloads[i]!,
      notes: colNotes[i]!,
      p95Ms: Math.round(percentile(lats, 95)),
      avgSentKB: sent.count > 0 ? Math.round((sent.sum / sent.count / 1024) * 10) / 10 : 0,
    }
  })

  const allRows: AuditRow[] = [...rowAccs.entries()]
    .map(([name, row]) => ({
      ...toCell(row.overall),
      name,
      cells: row.cells.map(toCell),
      cleanPct: cleanRate(row.overall.total, row.overall.bad),
      trend: halfTrend(row.flags),
    }))
    .sort((a, b) => b.bad - a.bad || b.total - a.total || a.name.localeCompare(b.name))

  allLats.sort((a, b) => a - b)
  let latencyDeltaMs: number | null = null
  if (opLats.length >= MIN_TREND_SAMPLE) {
    const mid = Math.floor(opLats.length / 2)
    const early = opLats.slice(0, mid).sort((a, b) => a - b)
    const late = opLats.slice(mid).sort((a, b) => a - b)
    latencyDeltaMs = Math.round(percentile(late, 95)) - Math.round(percentile(early, 95))
  }

  const cleanPct = cleanRate(overall.total, overall.bad)
  const trend = halfTrend(allFlags)
  const verdict: AuditVerdict =
    overall.total === 0
      ? "idle"
      : cleanPct >= 95
        ? "smooth"
        : trend !== null && trend >= 5
          ? "improving"
          : cleanPct >= 80
            ? "rough"
            : "attention"

  return {
    totalEvents: sorted.length,
    operations: overall.total,
    bad: overall.bad,
    cleanPct,
    trend,
    verdict,
    trouble: overall.trouble,
    p50LatencyMs: Math.round(percentile(allLats, 50)),
    p95LatencyMs: Math.round(percentile(allLats, 95)),
    latencyDeltaMs,
    avgViewBytes: viewCount > 0 ? Math.round(viewBytesSum / viewCount) : 0,
    avgSentBytes: viewCount > 0 ? Math.round(sentBytesSum / viewCount) : 0,
    diffSavingsPct:
      viewBytesSum > 0 ? Math.max(0, Math.min(100, Math.round(((viewBytesSum - sentBytesSum) / viewBytesSum) * 100))) : 0,
    actors,
    columns,
    rows: allRows.slice(0, MAX_ROWS),
    hiddenRows: Math.max(0, allRows.length - MAX_ROWS),
  }
}
