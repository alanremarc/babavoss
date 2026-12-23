// Pure per-baba route net-diff engine, --gen concurrency guard, and compact CLI text formatter

import type {
  FactChange,
  ActionDescriptor,
  ActionDiff,
  LinkDiff,
  BabaNotice,
  RouteCursor,
  ViewDiff,
  ViewReadResult,
  BabaView,
} from "../contracts/index.ts"
import { withActions } from "./json.ts"

export type GenCheckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly expectedGen: number; readonly currentGen: number }

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true
  }
  if (typeof a !== typeof b || a === null || b === null) {
    return false
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) {
        return false
      }
    }

    return true
  }
  if (typeof a === "object" && typeof b === "object") {
    const aObj = a as Record<string, unknown>
    const bObj = b as Record<string, unknown>
    const aKeys = Object.keys(aObj)
    const bKeys = Object.keys(bObj)

    if (aKeys.length !== bKeys.length) {
      return false
    }
    for (const key of aKeys) {
      if (!(key in bObj) || !deepEqual(aObj[key], bObj[key])) {
        return false
      }
    }

    return true
  }

  return false
}

export function computeViewDiff(before: BabaView, after: BabaView): ViewDiff {
  const prev = withActions(before)
  const next = withActions(after)
  const titleChanged = prev.title !== next.title
    ? { before: prev.title, after: next.title }
    : undefined

  const facts: FactChange[] = []
  const allFactKeys = new Set([...Object.keys(prev.facts), ...Object.keys(next.facts)])

  for (const key of [...allFactKeys].sort()) {
    const inPrev = key in prev.facts
    const inNext = key in next.facts

    if (!inPrev && inNext) {
      facts.push({ key, kind: "added", after: next.facts[key] })
    } else if (inPrev && !inNext) {
      facts.push({ key, kind: "removed", before: prev.facts[key] })
    } else if (!deepEqual(prev.facts[key], next.facts[key])) {
      facts.push({ key, kind: "changed", before: prev.facts[key], after: next.facts[key] })
    }
  }

  const prevActions = new Map<string, ActionDescriptor>()
  const nextActions = new Map<string, ActionDescriptor>()

  for (const action of prev.actions) {
    prevActions.set(action.name, action)
  }
  for (const action of next.actions) {
    nextActions.set(action.name, action)
  }

  const addedActions: ActionDescriptor[] = []
  const removedActions: string[] = []
  const changedActions: ActionDescriptor[] = []

  for (const [name, desc] of nextActions) {
    const prior = prevActions.get(name)

    if (!prior) {
      addedActions.push(desc)
    } else if (!deepEqual(prior, desc)) {
      changedActions.push(desc)
    }
  }
  for (const name of prevActions.keys()) {
    if (!nextActions.has(name)) {
      removedActions.push(name)
    }
  }

  const actions: ActionDiff = {
    added: addedActions,
    removed: removedActions,
    changed: changedActions,
  }

  const prevLinks = new Set(prev.links ?? [])
  const nextLinks = new Set(next.links ?? [])
  const addedLinks: string[] = []
  const removedLinks: string[] = []

  for (const link of nextLinks) {
    if (!prevLinks.has(link)) {
      addedLinks.push(link)
    }
  }
  for (const link of prevLinks) {
    if (!nextLinks.has(link)) {
      removedLinks.push(link)
    }
  }

  const links: LinkDiff = {
    added: addedLinks,
    removed: removedLinks,
  }

  const empty =
    titleChanged === undefined &&
    facts.length === 0 &&
    addedActions.length === 0 &&
    removedActions.length === 0 &&
    changedActions.length === 0 &&
    addedLinks.length === 0 &&
    removedLinks.length === 0

  return {
    route: next.route,
    ...(titleChanged ? { titleChanged } : {}),
    facts,
    actions,
    links,
    empty,
  }
}

export function checkGen(expectedGen: number, currentGen: number): GenCheckResult {
  if (expectedGen === currentGen) {
    return { ok: true }
  }

  return { ok: false, expectedGen, currentGen }
}

export class RouteCursorStore {
  private readonly cursors = new Map<string, RouteCursor>()

  private key(babaId: string, route: string): string {
    return `${babaId}\0${route}`
  }

  get(babaId: string, route: string): RouteCursor | undefined {
    return this.cursors.get(this.key(babaId, route))
  }

  read(
    babaId: string,
    shown: BabaView,
    gen: number,
    full = false,
  ): ViewReadResult {
    const view = withActions(shown)
    const k = this.key(babaId, view.route)
    const prev = this.cursors.get(k)

    this.cursors.set(k, {
      route: view.route,
      lastGen: gen,
      lastView: view,
    })

    if (full || !prev) {
      return { kind: "full", gen, view }
    }

    const diff = computeViewDiff(prev.lastView, view)

    if (diff.empty) {
      return { kind: "unchanged", gen, route: view.route }
    }

    return {
      kind: "diff",
      fromGen: prev.lastGen,
      gen,
      diff,
    }
  }

  diffAgainstCursor(babaId: string, view: BabaView): ViewDiff | undefined {
    const prev = this.cursors.get(this.key(babaId, view.route))

    if (!prev) {
      return undefined
    }

    return computeViewDiff(prev.lastView, view)
  }

  clearBaba(babaId: string): void {
    const prefix = `${babaId}\0`

    for (const k of this.cursors.keys()) {
      if (k.startsWith(prefix)) {
        this.cursors.delete(k)
      }
    }
  }
}

const INLINE_FACT_MAX_LEN = 88
const INLINE_DIFF_MAX_LEN = 120

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = canonicalize((value as Record<string, unknown>)[k])
    }

    return out
  }

  return value
}

function formatCompactValue(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function formatFactBlock(prefix: string, key: string, value: unknown): string[] {
  const compact = formatCompactValue(value)

  if (Array.isArray(value) && value.length > 0) {
    const hasObj = value.some((item) => isPlainObject(item))
    if (hasObj || compact.length > INLINE_FACT_MAX_LEN) {
      return [
        `${prefix}${key}:`,
        ...value.map((item) => `    - ${formatCompactValue(item)}`),
      ]
    }
  } else if (isPlainObject(value)) {
    const subKeys = Object.keys(value).sort()
    if (subKeys.length > 0 && compact.length > INLINE_FACT_MAX_LEN) {
      return [
        `${prefix}${key}:`,
        ...subKeys.map((sk) => `    ${sk}: ${formatCompactValue(value[sk])}`),
      ]
    }
  }

  return [`${prefix}${key}: ${compact}`]
}

function formatActionSignature(action: ActionDescriptor): string {
  // Required parameters lead, optional (?) follow; alphabetical within each group (mirrors Go core).
  const params = action.params
    ? Object.entries(action.params)
      .sort(([a, paramA], [b, paramB]) => {
        if (Boolean(paramA.required) !== Boolean(paramB.required)) {
          return paramA.required ? -1 : 1
        }

        return a < b ? -1 : a > b ? 1 : 0
      })
      .map(([k, param]) => `${k}${param.required ? "" : "?"}:${param.type}`)
      .join(", ")
    : ""

  return params ? `${action.name}(${params})` : action.name
}

function formatActionLine(action: ActionDescriptor): string {
  return `  - ${formatActionSignature(action)} — ${action.description}`
}

export function formatNotices(notices: readonly BabaNotice[]): string {
  if (notices.length === 0) {
    return ""
  }

  return notices
    .map((n) => {
      if (n.kind === "answered") {
        return `notice: ${n.skill} (${n.babaId}): ${n.text ?? ""}`
      }

      const label = n.kind === "opened_by_person"
        ? "opened by person"
        : n.kind === "closed_by_person"
          ? "closed by person"
          : "reloaded"

      return `notice: ${label}: ${n.skill} (${n.babaId})`
    })
    .join("\n")
}

export function formatView(label: string, gen: number, shown: BabaView): string {
  const view = withActions(shown)
  const lines: string[] = [
    `${label} ${view.route} (gen ${gen}) — ${view.title}`,
  ]

  const factEntries = Object.entries(view.facts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

  if (factEntries.length > 0) {
    lines.push("facts:")
    for (const [k, v] of factEntries) {
      lines.push(...formatFactBlock("  ", k, v))
    }
  } else {
    lines.push("facts: (none)")
  }

  if (view.actions.length > 0) {
    lines.push("actions:")
    for (const action of view.actions) {
      lines.push(formatActionLine(action))
    }
  } else {
    lines.push("actions: (none)")
  }

  if (view.links && view.links.length > 0) {
    lines.push(`links: ${view.links.join(", ")}`)
  }

  return lines.join("\n")
}

export function formatViewDiff(label: string, fromGen: number, gen: number, diff: ViewDiff): string {
  const lines: string[] = [
    `${label} ${diff.route} (diff gen ${fromGen} -> ${gen})`,
  ]

  if (diff.titleChanged) {
    lines.push(`title: ${JSON.stringify(diff.titleChanged.before)} -> ${JSON.stringify(diff.titleChanged.after)}`)
  }

  if (diff.facts.length > 0) {
    lines.push("facts:")
    for (const f of diff.facts) {
      if (f.kind === "added") {
        lines.push(...formatFactBlock("  + ", f.key, f.after))
      } else if (f.kind === "removed") {
        lines.push(`  - ${f.key}`)
      } else {
        const beforeStr = formatCompactValue(f.before)
        const afterStr = formatCompactValue(f.after)
        const afterLines = formatFactBlock("  ~ ", f.key, f.after)
        if (afterLines.length === 1 && beforeStr.length + afterStr.length <= INLINE_DIFF_MAX_LEN) {
          lines.push(`  ~ ${f.key}: ${beforeStr} -> ${afterStr}`)
        } else {
          lines.push(...afterLines)
        }
      }
    }
  }

  if (diff.actions.added.length > 0 || diff.actions.removed.length > 0 || diff.actions.changed.length > 0) {
    lines.push("actions:")
    for (const action of diff.actions.added) {
      lines.push(`  + ${formatActionSignature(action)} — ${action.description}`)
    }
    for (const action of diff.actions.changed) {
      lines.push(`  ~ ${formatActionSignature(action)} — ${action.description}`)
    }
    for (const name of diff.actions.removed) {
      lines.push(`  - ${name}`)
    }
  }

  if (diff.links.added.length > 0 || diff.links.removed.length > 0) {
    const parts: string[] = []

    for (const l of diff.links.added) {
      parts.push(`+${l}`)
    }
    for (const l of diff.links.removed) {
      parts.push(`-${l}`)
    }
    lines.push(`links: ${parts.join(", ")}`)
  }

  return lines.join("\n")
}

export function formatViewRead(
  label: string,
  read: ViewReadResult,
  notices: readonly BabaNotice[] = [],
): string {
  const prefix = formatNotices(notices)
  let body: string

  if (read.kind === "full") {
    body = formatView(label, read.gen, read.view)
  } else if (read.kind === "diff") {
    body = formatViewDiff(label, read.fromGen, read.gen, read.diff)
  } else {
    body = `${label} ${read.route} unchanged (gen ${read.gen})`
  }

  return prefix ? `${prefix}\n${body}` : body
}
