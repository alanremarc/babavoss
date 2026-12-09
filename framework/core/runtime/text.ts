// Pull-based text answers and net-diff session memory for the agent: tracks what the agent last saw at `/` and who
// changed each fact since, so every on-demand read of `/` or a tab (or `resume` / `wait`) prepends only the net diff of
// what the person or surface changed — zero hooks, zero notification spam.
import { join } from "node:path"
import { readJsonFile, writeJsonFile } from "../state/json-file.ts"
import { diff, entries, rebase, tabAt, tabsIn, tell, whole, type Change } from "../present/present.ts"
import { handles, typeOf, type Args, type Json } from "../surface/view.ts"
import type { Cause, Running } from "../surface/run.ts"
import { isPerson } from "../session.ts"

/** Convert text arguments at the CLI boundary, leaving admission and fixed-argument matching to the surface. */
export function textArgs(view: Json | undefined, name: string, input: unknown): Args {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("args must be a JSON object")

  const offered = handles(view).filter((h) => h.name === name)
  const args: Args = {}

  for (const [key, value] of Object.entries(input)) {
    const types = offered
      .map((h) => (Object.hasOwn(h.open, key) ? typeOf(h.open[key]!) : undefined) ?? (Object.hasOwn(h.args, key) ? typeof h.args[key] : undefined))
      .filter(Boolean)
    const type = types[0] ?? "string"

    if (typeof value !== "string") throw new Error(`${key} must be text for ${type}`)
    if (type === "number") {
      if (!value.trim() || !Number.isFinite(Number(value))) throw new Error(`${key} must be a number`)
      args[key] = Number(value)
    } else if (type === "boolean") {
      if (value !== "true" && value !== "false") throw new Error(`${key} must be a boolean`)
      args[key] = value === "true"
    } else args[key] = value
  }
  if (offered.length === 1) return { ...offered[0]!.args, ...args }

  return args
}

/** Who made a change, in the words the agent is told: the person, this session's agent, the surface by itself, another actor. */
const BY: Record<string, string> = { person: "the person", you: "you", surface: "the surface" }

/** Who a commit's cause is, for `actor`: the surface where a command's event made it, else the caller, `you` where it is the agent. */
export const whoOf = (cause: Cause | undefined, actor: string): string | undefined =>
  !cause ? undefined : !cause.call ? "surface" : cause.actor === actor ? "you" : isPerson(cause.actor) ? "person" : cause.actor

/** A view as the agent reads it at `path`: the present whole at `/`, any other path whole relative to it; handles as commands. */
export const textView = (
  view: Json | undefined,
  path: string,
  command: string,
  options?: { unchanged?: ReadonlySet<string>; gen?: number; gens?: Record<string, number> }
): string[] =>
  whole(view, {
    command,
    path,
    ...(options?.unchanged?.size && { unchanged: options.unchanged }),
    ...(options?.gen !== undefined && { gen: options.gen }),
    ...(options?.gens && { gens: options.gens }),
  })

/**
 * The agent's pull-based text session: keeps the present `/` as the agent last saw it alongside who changed each fact
 * since (`by.json`). Agent's own mutations rebase `before` so they are never echoed back. On any read of `/` (or a tab,
 * or `resume` / `wait`), Baba computes and prepends the net diff of non-agent changes and advances the baseline.
 */
export function textSession<M>(running: Running<M>, dir: string, actor: string, command: string) {
  const file = join(dir, "presented", "text.json")
  const byFile = join(dir, "presented", "by.json")
  let before = readJsonFile<Json>(file)
  const root = () => running.read("/", actor)
  const read = () => {
    try {
      return root()
    } catch {
      return undefined
    }
  }
  let last = read()
  let marks = entries(last)
  let version = running.version()
  const kept = readJsonFile<{ by?: Record<string, string[]> }>(byFile)
  const by = new Map<string, Set<string>>(Object.entries(kept?.by ?? {}).map(([k, w]) => [k, new Set(w)]))
  const keep = () => writeJsonFile(byFile, { by: Object.fromEntries([...by].map(([k, w]) => [k, [...w]])) }, { own: true })
  const printedTabs = new Map<string, string>()
  const readTabs = (v: Json | undefined) =>
    v && typeof v === "object" && !Array.isArray(v) && Array.isArray((v as { tabs?: unknown }).tabs)
      ? ((v as { tabs: { at?: string; n?: number }[] }).tabs)
      : []
  const rememberPrinted = (now: Json | undefined) => {
    printedTabs.clear()
    for (const tab of readTabs(now)) {
      if (typeof tab.at === "string") printedTabs.set(`${tab.at} ${tab.n ?? ""}`, JSON.stringify(tab))
    }
  }
  let acts = 0

  running.subscribe(() => {
    if (running.version() === version) return
    version = running.version()

    const cause = running.cause()
    const view = read()
    const now = entries(view)
    const who = cause?.quiet ? undefined : whoOf(cause, actor)
    const changed = [...new Set([...now.keys(), ...marks.keys()])].filter((key) => now.get(key) !== marks.get(key))

    for (const key of changed) {
      if (who === "you") by.delete(key)
      else if (who) by.set(key, (by.get(key) ?? new Set()).add(who))
    }
    if (who && changed.length) keep()
    if (who === "person" && changed.length) acts += 1
    if (who === "you" && before !== undefined) {
      before = rebase(before, last, view)
      if (before !== undefined) writeJsonFile(file, before, { own: true })
    }
    marks = now
    last = view
  })

  const under = (change: Change) =>
    [...by.keys()].filter((k) => change.keys.some((key) => k === key || k.startsWith(`${key}.`) || k.startsWith(`${key}[`) || k.startsWith(`${key}#`)))
  const whose = (change: Change) => {
    const names = new Set(under(change).flatMap((k) => [...by.get(k)!]))

    return names.size ? names : undefined
  }
  const names = (who: Set<string>) => {
    const order = ["person", "surface", ...[...who].filter((w) => !BY[w]).sort(), "you"]
    const said = order.filter((w) => who.has(w)).map((w) => BY[w] ?? w)

    return said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : said[0]!
  }
  const external = (change: Change) => {
    const who = whose(change)

    return !!who && [...who].some((w) => w !== "you")
  }
  const head = (change: Change) => `changed by ${names(whose(change)!)}:`

  const since = (now: Json | undefined, extra: { actions?: false; gens?: Record<string, number> } = {}): Change[] =>
    before === undefined ? [] : diff(before, now, { command, ...extra }).filter(external)

  const seen = (now: Json | undefined) => {
    if (now !== undefined) writeJsonFile(file, now, { own: true })
    before = now
    by.clear()
    keep()
    acts = 0
  }

  return {
    root,
    /** What a call changed at `path`, as its answer says it: a tab it opened whole, as the agent has not seen it. */
    diff: (old: Json | undefined, now: Json | undefined, path: string, gens?: Record<string, number>) =>
      tell(diff(old, now, { command, path, opened: "whole", ...(gens && { gens }) })),
    /** How many of the person's calls changed `/` since the agent last read it. */
    waiting: () => acts,
    /** Non-agent changes at `/` since the agent last saw it. */
    changed: () => since(root()),
    /** Tab paths in `/` identical to what the last `/` read already printed in full (collapsed to 1 line on repeat `/` reads). */
    unchangedTabs(): Set<string> {
      const result = new Set<string>()

      if (!printedTabs.size) return result
      for (const tab of readTabs(root())) {
        if (typeof tab.at !== "string") continue
        if (printedTabs.get(`${tab.at} ${tab.n ?? ""}`) === JSON.stringify(tab)) result.add(tab.at)
      }

      return result
    },
    /** Marks the current `/` as seen (baseline for future diffs). */
    seen: () => seen(root()),
    /**
     * Pulls the net diff of non-agent changes at `/` since the last read, advances the baseline, and returns either:
     * - `[...diffLines, ...lines]` when `lines` is given (omitting redundant `actions:` diffs since the view follows), or
     * - `diffLines` alone (e.g. `wait` or `resume`, keeping newly offered `actions:`).
     */
    pull(lines: string[] = [], gens?: Record<string, number>): string[] {
      const now = root()
      const changes = since(now, { ...(lines.length > 0 && { actions: false as const }), ...(gens && { gens }) })
      const diffLines = changes.length ? tell(changes, head) : []

      seen(now)
      if (lines.length > 0) rememberPrinted(now)

      return [...diffLines, ...lines]
    },
    /**
     * Pulls any non-agent changes affecting the tab at `path` (when `before` is known) without wiping unrelated tabs'
     * pending diffs; if all pending changes were in this tab, advances the baseline cleanly.
     */
    pullTab(path: string, lines: string[]): string[] {
      const now = root()
      const changes = since(now, lines.length > 0 ? { actions: false } : {})

      if (!changes.length) return lines

      const targetTab = tabAt(now, path) ?? tabAt(before, path)
      const heading = targetTab ? tabsIn(now).find((t) => t.at === targetTab)?.heading ?? tabsIn(before).find((t) => t.at === targetTab)?.heading : undefined
      const relevant = heading ? changes.filter((c) => c.tab === heading) : changes

      if (!relevant.length) return lines

      const diffLines = tell(relevant, head)

      if (relevant.length === changes.length) {
        seen(now)
      } else {
        for (const c of relevant) for (const k of under(c)) by.delete(k)
        keep()
      }

      return [...diffLines, ...lines]
    },
  }
}
