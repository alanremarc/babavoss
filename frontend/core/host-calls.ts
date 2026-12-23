// Host calls as Studio shows them: grouped by kind and label, the person's controls over them, and who caused one

import type {
  AuditEvent,
  AuditCallEvent,
  CallControl,
  CallControls,
  CallKind,
  CallRule,
  HeldCall,
} from "../../sdk/contracts/index.ts"

const CALL_KINDS: readonly CallKind[] = ["read", "change", "send", "run"]

export const CALL_KIND_LABEL: Readonly<Record<CallKind, string>> = {
  read: "Read",
  change: "Change",
  send: "Send",
  run: "Run",
}

export const CONTROL_LABEL: Readonly<Record<CallControl, string>> = {
  auto: "Automatic",
  ask: "Ask me",
  off: "Off",
}

export interface CallStats {
  readonly count: number
  readonly failed: number
  // Calls that never ran because the person declined them or turned them off.
  readonly stopped: number
  // Median duration of the calls that ran, without time spent waiting for the person.
  readonly typicalMs: number | null
}

interface CallRow extends CallStats {
  readonly name: string
  // Absent when the firmware does not name the call. Such a row has no control of its own.
  readonly label?: string
}

interface CallGroup extends CallStats {
  // Null gathers the unnamed calls, which have no kind.
  readonly kind: CallKind | null
  readonly rows: readonly CallRow[]
}

function statsOf(calls: readonly AuditCallEvent[]): CallStats {
  const ran = calls.filter((c) => c.outcome === "ok" || c.outcome === "failed")
  const durations = ran.map((c) => c.latencyMs).sort((a, b) => a - b)

  return {
    count: calls.length,
    failed: calls.filter((c) => c.outcome === "failed").length,
    stopped: calls.length - ran.length,
    typicalMs: durations.length > 0 ? Math.round(durations[Math.floor((durations.length - 1) / 2)]!) : null,
  }
}

// Every kind is listed, called or not, so its control can be set before the first call. A label's rule is listed
// the same way, under "no kind" until a call shows where it belongs.
export function groupHostCalls(events: readonly AuditEvent[], controls: CallControls | undefined): readonly CallGroup[] {
  const calls = events.filter((ev) => ev.kind === "call")
  const seenLabels = new Set(calls.filter((c) => !c.unnamed).map((c) => c.label))
  const ruledLabels = Object.keys(controls?.labels ?? {}).filter((label) => !seenLabels.has(label))

  return [...CALL_KINDS, null].flatMap((kind) => {
    const mine = calls.filter((c) => (c.callKind ?? null) === kind)
    const byName = new Map<string, AuditCallEvent[]>()

    for (const call of mine) {
      const key = `${call.unnamed ? call.call : "named"}:${call.label ?? call.call}`
      byName.set(key, [...(byName.get(key) ?? []), call])
    }

    const rows: CallRow[] = [...byName.values()].map((group) => {
      const first = group[0]!

      return first.label && !first.unnamed
        ? { name: first.label, label: first.label, ...statsOf(group) }
        : { name: first.call.replace(/^host\./, "") + (first.label ? `, ${first.label}` : ""), ...statsOf(group) }
    })
    rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    if (kind === null) {
      rows.push(...ruledLabels.map((label) => ({ name: label, label, ...statsOf([]) })))
    }

    return kind !== null || rows.length > 0 ? [{ kind, rows, ...statsOf(mine) }] : []
  })
}

export type CallTarget = { readonly label: string } | { readonly kind: CallKind }

export function ruleOf(controls: CallControls | undefined, target: CallTarget): CallRule | undefined {
  return "label" in target ? controls?.labels?.[target.label] : controls?.kinds?.[target.kind]
}

function withRule<K extends string>(
  rules: Readonly<Partial<Record<K, CallRule>>> | undefined,
  key: K,
  cause: keyof CallRule,
  value: CallControl | null,
): Readonly<Partial<Record<K, CallRule>>> {
  const { [cause]: _replaced, ...others } = rules?.[key] ?? {}
  const next = value === null ? others : { ...others, [cause]: value }
  const { [key]: _old, ...rest } = (rules ?? {}) as Record<K, CallRule>

  return (Object.keys(next).length > 0 ? { ...rest, [key]: next } : rest) as Readonly<Partial<Record<K, CallRule>>>
}

// Returns one layer's controls with a single value set, or cleared when value is null.
export function editControls(
  controls: CallControls | undefined,
  target: CallTarget,
  cause: keyof CallRule,
  value: CallControl | null,
): CallControls {
  return "label" in target
    ? { ...controls, labels: withRule(controls?.labels, target.label, cause, value) as Record<string, CallRule> }
    : { ...controls, kinds: withRule(controls?.kinds, target.kind, cause, value) }
}

export function describeCause(call: HeldCall): string {
  const via = call.cause.action ? ` through ${call.cause.action}` : call.cause.route ? ` reading ${call.cause.route}` : ""

  switch (call.cause.actor) {
    case "agent":
      return `an agent${via}`
    case "person":
      return `you${via}`
    case "system":
      return "cause unknown"
  }
}
