// Pull-based text answers and net-diff session memory for the agent: tracks what the agent last saw at `/` and at
// every visited route (`routes.json`) alongside who changed each fact since (`by.json`), so every on-demand read or
// call (unlocked or guarded `--gen N` refusal) prepends only the net diff of what the person or surface changed — zero
// hooks, zero notification spam.
import { join } from "node:path"
import { readJsonFile, writeTextFile } from "./state/json-file.ts"
import { diff, entries, rebase, tabAt, tabsIn, tell, whole, type Change } from "./present/present.ts"
import { handles, revealed, typeOf, type Args, type Json } from "../core/surface/view.ts"
import type { Cause, Running } from "../core/surface/run.ts"
import { isPerson } from "../core/session.ts"
import { isShellView } from "./gen.ts"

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
  !cause
    ? undefined
    : !cause.call
      ? "surface"
      : cause.actor === actor
        ? "you"
        : isPerson(cause.actor)
          ? "person"
          : cause.actor.startsWith("member:")
            ? cause.actor.slice("member:".length)
            : cause.actor.startsWith("agent:")
              ? "root"
              : cause.actor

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

/** What an agent read at a route and who changed it since; `marked` is how it read when a change outside any tab last marked it, kept in memory only. */
type RouteMemory = { view: Json; dirtyBy: Set<string>; marked?: string }
type StoredRoute = { view: Json; dirtyBy?: string[] }

const readTabs = (v: Json | undefined) =>
  v && typeof v === "object" && !Array.isArray(v) && Array.isArray((v as { tabs?: unknown }).tabs)
    ? (v as { tabs: ({ at?: string; n?: number } & Record<string, Json>)[] }).tabs
    : []

const advanceTabInRoot = (oldRoot: Json | undefined, newRoot: Json | undefined, targetTab: string): Json | undefined => {
  if (!oldRoot || typeof oldRoot !== "object" || Array.isArray(oldRoot) || !Array.isArray((oldRoot as { tabs?: unknown }).tabs)) return oldRoot

  const oldTabs = readTabs(oldRoot)
  const fresh = readTabs(newRoot).find((t) => t.at === targetTab)
  const nextTabs = fresh
    ? oldTabs.some((t) => t.at === targetTab)
      ? oldTabs.map((t) => (t.at === targetTab ? fresh : t))
      : [...oldTabs, fresh]
    : oldTabs.filter((t) => t.at !== targetTab)

  return { ...(oldRoot as Record<string, Json>), tabs: nextTabs }
}

const canonicalRoute = (rootView: Json | undefined, path: string): string => {
  if (path === "/" || !isShellView(rootView)) return path

  const m = /^\/tabs\/(\d+)(\/.*)?$/.exec(path)

  if (!m) return path

  const tab = readTabs(rootView).find((t) => t.n === Number(m[1]))

  if (!tab || typeof tab.at !== "string") return path

  return `${tab.at}${m[2] && m[2] !== "/" ? m[2] : ""}`
}

/** The facts of a view by key, each view's made once: a view of / that stands is one object, read by every actor's session. */
const marked = new WeakMap<object, Map<string, string>>()
const marksOf = (view: Json | undefined): Map<string, string> => {
  if (!view || typeof view !== "object") return entries(view)

  const kept = marked.get(view)

  if (kept) return kept

  const made = entries(view)

  marked.set(view, made)

  return made
}

const routeInSlot = (routePath: string, slot: string): boolean =>
  slot === "/" || routePath === slot || routePath.startsWith(`${slot}/`)

/**
 * The agent's pull-based text session: keeps the present `/` as the agent last saw it alongside who changed each fact
 * since (`by.json`), plus per-route last-seen snapshots (`routes.json`). Agent's own mutations rebase `before` and
 * advance route baselines so they are never echoed back.
 */
export function textSession<M>(running: Running<M>, dir: string, actor: string, command: string) {
  // What the agent was shown is memory of a session, kept so a runtime that starts again goes on from it: written whole and
  // only where it changed, and not waited on to reach the disk, so a power cut may take back the latest of it, and the
  // agent is then shown again what it was shown last.
  const written = new Map<string, { value: unknown; text: string }>()
  const remember = (path: string, value: unknown) => {
    const last = written.get(path)

    if (last?.value === value) return

    const text = JSON.stringify(value)

    if (last?.text !== text) writeTextFile(path, text, { own: true, durable: false })
    written.set(path, { value, text })
  }
  const file = join(dir, "presented", "text.json")
  const byFile = join(dir, "presented", "by.json")
  const routesFile = join(dir, "presented", "routes.json")
  let before = readJsonFile<Json>(file, { tolerant: true })
  const root = () => running.read("/", actor)
  const read = () => {
    try {
      return root()
    } catch {
      return undefined
    }
  }
  let last = read()
  let marks = marksOf(last)
  let version = running.version()
  const kept = readJsonFile<{ by?: Record<string, string[]> }>(byFile, { tolerant: true })
  const by = new Map<string, Set<string>>(Object.entries(kept?.by ?? {}).map(([k, w]) => [k, new Set(w)]))
  const keep = () => remember(byFile, { by: Object.fromEntries([...by].map(([k, w]) => [k, [...w]])) })

  const keptRoutes = readJsonFile<Record<string, StoredRoute>>(routesFile, { tolerant: true })
  const seenRoutes = new Map<string, RouteMemory>()

  if (keptRoutes && typeof keptRoutes === "object" && !Array.isArray(keptRoutes)) {
    for (const [routePath, entry] of Object.entries(keptRoutes)) {
      if (entry && typeof entry === "object" && "view" in entry) {
        seenRoutes.set(routePath, {
          view: entry.view,
          dirtyBy: new Set(Array.isArray(entry.dirtyBy) ? entry.dirtyBy.filter((x): x is string => typeof x === "string") : []),
        })
      }
    }
  }

  const keepRoutes = () =>
    remember(
      routesFile,
      Object.fromEntries([...seenRoutes].map(([k, v]) => [k, { view: v.view, ...(v.dirtyBy.size && { dirtyBy: [...v.dirtyBy] }) }]))
    )

  const printedTabs = new Map<string, string>()
  const rememberPrinted = (now: Json | undefined) => {
    printedTabs.clear()
    for (const tab of readTabs(now)) {
      if (typeof tab.at === "string") printedTabs.set(`${tab.at} ${tab.n ?? ""}`, JSON.stringify(tab))
    }
  }
  let acts = 0

  // The open tabs this agent was last told of: a call on one tab still tells it when another opened or closed.
  const openFile = join(dir, "presented", "open.json")
  const keptOpen = readJsonFile<unknown>(openFile, { tolerant: true })
  type Open = { at: string; n?: number; by?: string; skill?: string }
  const isOpen = (t: unknown): t is Open => !!t && typeof t === "object" && typeof (t as Open).at === "string"
  let heardOpen = Array.isArray(keptOpen) && keptOpen.every(isOpen) ? keptOpen : undefined
  const openNow = (): Open[] | undefined => {
    const now = read()

    if (!isShellView(now)) return undefined

    return readTabs(now).flatMap((t) =>
      typeof t.at === "string"
        ? [{ at: t.at, ...(typeof t.n === "number" && { n: t.n }), ...(typeof t.by === "string" && { by: t.by }), ...(typeof t.skill === "string" && { skill: t.skill }) }]
        : []
    )
  }
  const same = (a: Open, b: Open) => a.at === b.at && a.n === b.n

  // The changed paths a wait has named already: each is named once, until it changes again.
  const named = new Set<string>()
  const unnamed = () => [...seenRoutes].filter(([path, entry]) => entry.dirtyBy.size > 0 && !named.has(path))

  const markSlotDirty = (slot: string, who: string) => {
    let touched = false

    for (const [routePath, entry] of seenRoutes) {
      if (routeInSlot(routePath, slot)) {
        named.delete(routePath)
        if (!entry.dirtyBy.has(who)) {
          entry.dirtyBy.add(who)
          touched = true
        }
      }
    }
    if (touched) keepRoutes()
  }

  /**
   * A call on a path of the shell's own, outside any tab (such as /members): of the routes this agent read under its first
   * segment, those that now read otherwise are marked, so a member's desk is told of mail to it and not of mail to another.
   */
  const markOwnChanged = (path: string, who: string) => {
    const slot = `/${path.split("/")[1]}`
    let touched = false

    for (const [routePath, entry] of seenRoutes) {
      if (!routeInSlot(routePath, slot)) continue

      let now: Json | undefined

      try {
        now = revealed(running.read(routePath, actor)) as Json
      } catch {
        now = undefined
      }

      // Against what it read when last marked, so a second change by the same one is named again, and a change elsewhere is not.
      const reads = JSON.stringify(now)

      if (reads === (entry.marked ?? JSON.stringify(entry.view))) continue
      entry.marked = reads
      named.delete(routePath)
      if (!entry.dirtyBy.has(who)) {
        entry.dirtyBy.add(who)
        touched = true
      }
    }
    if (touched) keepRoutes()
  }

  running.subscribe(() => {
    if (running.version() === version) return
    version = running.version()

    const cause = running.cause()
    const view = read()
    const now = marksOf(view)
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
      if (before !== undefined) remember(file, before)
    }
    if (who && who !== "you") {
      if (!isShellView(view)) {
        markSlotDirty("/", who)
      } else {
        const affectedSlots = new Set<string>()

        if (cause?.path) {
          const s = tabAt(view, cause.path) ?? tabAt(last, cause.path)

          if (s) affectedSlots.add(s)
          else if (cause.path !== "/") markOwnChanged(cause.path, who)
        }
        for (const key of changed) {
          const m = /^tabs\["([^"]+)"\]/.exec(key)

          if (m?.[1]) affectedSlots.add(m[1])
        }
        for (const slot of affectedSlots) markSlotDirty(slot, who)
      }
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
    if (now !== undefined) remember(file, now)
    before = now
    by.clear()
    keep()
    acts = 0
  }

  const consumeTabBaseline = (now: Json | undefined, targetTab: string, relevant: Change[], totalChanges: number) => {
    if (relevant.length === totalChanges) {
      seen(now)
    } else {
      for (const c of relevant) for (const k of under(c)) by.delete(k)
      before = advanceTabInRoot(before, now, targetTab)
      if (before !== undefined) remember(file, before)
      keep()
    }
  }

  const pullTab = (path: string, lines: string[]): string[] => {
    const now = root()
    const changes = since(now, lines.length > 0 ? { actions: false } : {})

    if (!changes.length) return lines

    const targetTab = tabAt(now, path) ?? tabAt(before, path)
    const heading = targetTab ? tabsIn(now).find((t) => t.at === targetTab)?.heading ?? tabsIn(before).find((t) => t.at === targetTab)?.heading : undefined
    const relevant = heading ? changes.filter((c) => c.tab === heading) : changes

    if (!relevant.length) return lines

    const diffLines = tell(relevant, head)

    if (targetTab) {
      consumeTabBaseline(now, targetTab, relevant, changes.length)
    } else if (relevant.length === changes.length) {
      seen(now)
    } else {
      for (const c of relevant) for (const k of under(c)) by.delete(k)
      keep()
    }

    return [...diffLines, ...lines]
  }

  const seenRoute = (path: string, view: Json | undefined) => {
    if (path === "/" || view === undefined) return

    const key = canonicalRoute(read(), path)
    const next = revealed(view) as Json
    const existing = seenRoutes.get(key)

    if (existing && existing.dirtyBy.size === 0 && JSON.stringify(existing.view) === JSON.stringify(next)) return
    seenRoutes.set(key, { view: next, dirtyBy: new Set() })
    keepRoutes()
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
    /** Marks a visited non-root route's revealed view as the agent's baseline. */
    seenRoute,
    /** Marks all cached routes under `slot` as changed by another than this agent: the person in the browser, or another agent of the session. */
    markExternalChange(slot: string, externalActor: string) {
      const who = whoOf({ call: true, actor: externalActor } as Cause, actor)

      if (!who || who === "you") return
      markSlotDirty(slot, who)
    },
    /** Whether a path below `/` that the agent has read was changed by another since, and no wait has named it yet: what a wait ends on. */
    routesChanged: (): boolean => unnamed().length > 0,
    /** Those paths, each with who changed it, named once: a wait says them, and the agent reads the ones it needs. */
    nameRoutes: (): string[] =>
      unnamed().map(([path, entry]) => {
        named.add(path)

        return `${path} changed by ${names(entry.dirtyBy)}: read it`
      }),
    /** Removes per-route baselines for closed tabs no longer in `openSlots`; a path of the shell's own, which stands in no tab, stays while it reads. */
    pruneRoutes(openSlots: readonly string[]) {
      let changed = false
      const stands = (routePath: string) => {
        try {
          return running.read(routePath, actor) !== undefined
        } catch {
          return false
        }
      }

      for (const routePath of [...seenRoutes.keys()]) {
        if (!openSlots.some((slot) => routeInSlot(routePath, slot)) && !stands(routePath)) {
          seenRoutes.delete(routePath)
          changed = true
        }
      }
      if (changed) keepRoutes()
    },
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
    pullTab,
    /**
     * One line where the open tabs changed since this agent was last told: which are open; who opened each new one, and
     * the SKILL.md that teaches it; a tab closed and opened again, which started afresh; and which closed. A read of `/`
     * lists them, so there it only marks them told.
     */
    aware(path: string): string[] {
      const now = openNow()
      const was = heardOpen

      if (!now || (was && was.length === now.length && was.every((t, i) => same(t, now[i]!)))) return []
      heardOpen = now
      remember(openFile, now)
      if (path === "/") return []

      const skill = (t: Open) => (t.skill ? ` (skill: ${t.skill})` : "")

      if (!was) return [`open tabs: ${now.map((t) => `${t.at}${skill(t)}`).join(", ") || "none"}`]

      const fresh = now.filter((t) => !was.some((w) => same(w, t)))
      const opened = fresh.map((t) => {
        const again = was.some((w) => w.at === t.at)

        return `${t.by ?? "someone"} ${again ? "reopened" : "opened"} ${t.at}${again ? ", started afresh" : ""}${skill(t)}`
      })
      const closed = was.filter((w) => !now.some((t) => t.at === w.at)).map((w) => w.at)
      const moves = [...opened, ...(closed.length ? [`closed ${closed.join(", ")}`] : [])]

      return [`open tabs: ${now.map((t) => t.at).join(", ") || "none"}${moves.length ? `; ${moves.join("; ")}` : ""}`]
    },
    /**
     * Pulls per-route net diffs (including `detail()` edits) when the agent revisits a tab or sub-route after
     * non-agent changes, falling back to `pullTab` when the route was not previously visited.
     */
    pullRoute(path: string, currentView: Json | undefined, lines: string[]): string[] {
      if (path === "/") return pullTab(path, lines)

      const now = read()
      const shell = isShellView(now)
      const key = canonicalRoute(now, path)
      const targetTab = shell ? (tabAt(now, path) ?? tabAt(before, path)) : "/"
      const prev = seenRoutes.get(key)

      if (prev && prev.dirtyBy.size > 0 && currentView !== undefined) {
        const revealedCurrent = revealed(currentView) as Json
        const routeChanges = diff(prev.view, revealedCurrent, { command, path, ...(lines.length > 0 && { actions: false as const }) })
        const label = `changed by ${names(prev.dirtyBy)}:`

        seenRoutes.set(key, { view: revealedCurrent, dirtyBy: new Set() })
        keepRoutes()
        if (shell && targetTab && key === targetTab) {
          const allChanges = since(now, lines.length > 0 ? { actions: false } : {})
          const tabHeading = tabsIn(now).find((t) => t.at === targetTab)?.heading ?? tabsIn(before).find((t) => t.at === targetTab)?.heading
          const relevant = tabHeading ? allChanges.filter((c) => c.tab === tabHeading) : []

          if (relevant.length) consumeTabBaseline(now, targetTab, relevant, allChanges.length)
        }
        if (routeChanges.length > 0) return [...tell(routeChanges, () => label), ...lines]
        if (shell && key === targetTab) return pullTab(path, lines)

        return lines
      }
      if (!prev) {
        if (currentView !== undefined) seenRoute(path, currentView)

        return shell ? pullTab(path, lines) : lines
      }
      if (currentView !== undefined) seenRoute(path, currentView)

      return shell && key === targetTab ? pullTab(path, lines) : lines
    },
  }
}
