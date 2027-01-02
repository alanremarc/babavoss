// Resolve the open view, the lists of a place and the ranked results of a search.
import { applicationPath, homeAddress } from "./view-path.ts"
import { HOME_ID, type Baba, type LibraryRecord } from "../contracts/library.ts"

export function address(app: Baba, query = "") {
  if (app.id === HOME_ID) return homeAddress(new URLSearchParams(query))
  return app.path + (query ? "?" + query : "")
}

export function library(apps: readonly Baba[], records: readonly LibraryRecord[]) {
  const parents = new Map(apps.map((app) => [address(app), app]))
  const named = new Map<string, string>()
  for (const app of apps) {
    for (const view of app.views || []) named.set(address(app, view.query), view.title)
  }
  type Selection = Extract<LibraryRecord, { kind: "bookmark" | "visit" }>
  type Observation = Extract<LibraryRecord, { kind: "observation" | "seen" }>
  const pins = new Map<string, Selection>()
  const visits = new Map<string, Selection>()
  const observations = new Map<string, Observation>()
  const seen = new Map<string, Observation>()
  const stale = new Map<string, string>()
  for (const row of records) {
    switch (row.kind) {
      case "bookmark":
        pins.set(row.key, row)
        break
      case "visit":
        visits.set(row.key, row)
        break
      case "observation":
        observations.set(row.key, row)
        break
      case "seen":
        seen.set(row.key, row)
        break
      case "stale":
        stale.set(row.key, row.value)
        break
    }
  }
  function view(url: string) {
    const [path = "", query] = url.split("?", 2)
    const app = parents.get(applicationPath(path))
    const pin = pins.get(url)
    const visit = visits.get(url)
    const observation = observations.get(url)
    const params = new URLSearchParams(query)
    params.sort()
    const preset = app && named.get(path + (params.size ? "?" + params : ""))
    const name = pin?.value.title || preset
    return {
      app,
      url,
      pin,
      visit,
      observation,
      name,
      preset,
      title: name || visit?.value.title || app?.title || url,
      changed: !!observation && JSON.stringify(observation.value) !== JSON.stringify(seen.get(url)?.value),
      signals: observation?.value.attention || [],
      stale: stale.get(url),
    }
  }
  const pinned = Array.from(pins.keys(), view)
  // The plain address of a baba is already its own row. One title stands for repeated visits to it.
  const met = new Set<string>()
  const recent = Array.from(visits.keys(), view).filter((v) => {
    if (!v.app || v.app.id === HOME_ID || v.pin || v.url === v.app.path) return false
    const key = v.app.id + " " + v.title
    return !met.has(key) && !!met.add(key)
  })
  function defaults(app: Baba) {
    const targets = (app.views ?? []).map((v) => address(app, v.query))
    if (!targets.includes(address(app))) targets.unshift(address(app))
    return targets.map(view)
  }
  return { view, pinned, recent, defaults, apps }
}
export type Library = ReturnType<typeof library>
export type View = ReturnType<Library["view"]>
export type Result = { type: "view"; view: View } | { type: "baba"; app: Baba; more: boolean }
export type Group = { title: string; items: Result[]; rank: number }

const wordStart = (text: string, word: string) => text.startsWith(word) || text.includes(" " + word)

/** How well a name answers a search, best first. Undefined when neither the name nor its details match. */
export function rank(query: string, title: string, ...details: unknown[]) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const name = title.toLowerCase()
  const whole = words.join(" ")
  if (name === whole) return 0
  if (name.startsWith(whole)) return 1
  if (words.every((word) => wordStart(name, word))) return 2
  if (words.every((word) => name.includes(word))) return 3
  const text = [title, ...details].join(" ").toLowerCase()
  return words.every((word) => text.includes(word)) ? 4 : undefined
}

export const needsAttention = (view: View) => !!view.stale || view.signals.length > 0

function hasMore(model: Library, app: Baba) {
  return (
    model.defaults(app).length > 1 || model.pinned.some((v) => v.app === app) || model.recent.some((v) => v.app === app)
  )
}

export function choices(model: Library, query: string, scope?: Baba, near?: ReadonlySet<string>): Group[] {
  const searching = !!query.trim()
  const groups: Group[] = []
  const shown = new Set<string>()
  function push(title: string, found: { item: Result; rank: number; far: boolean }[], limit = Infinity) {
    if (!found.length) return
    const sorted = searching ? found.sort((a, b) => a.rank - b.rank || Number(a.far) - Number(b.far)) : found
    groups.push({ title, items: sorted.slice(0, limit).map((f) => f.item), rank: sorted[0]!.rank })
  }
  const far = (app?: Baba) => !!near && !!app && !near.has(app.id)
  // The name of a baba finds the baba. Its views answer only to something of their own.
  const own = (view: View) =>
    !!view.pin ||
    query
      .toLowerCase()
      .split(/\s+/)
      .some((word) => word && view.title.toLowerCase().includes(word))
  function add(title: string, views: View[], limit = Infinity) {
    const found: Parameters<typeof push>[1] = []
    for (const view of views) {
      if (shown.has(view.url) || (scope && view.app?.id !== scope.id)) continue
      const score = rank(
        query,
        view.title,
        view.preset,
        view.app?.title,
        view.app?.worktree?.name,
        view.app?.worktree?.branch,
        view.url === "/" ? "home" : "",
        view.url,
        view.observation?.value.title,
        ...view.signals.map((s) => s.reason)
      )
      if (searching && (score === undefined || !own(view))) continue
      shown.add(view.url)
      found.push({ item: { type: "view", view }, rank: score ?? 0, far: far(view.app) })
      if (!searching && found.length === limit) break
    }
    push(title, found, limit)
  }
  if (scope) {
    add("Pinned", model.pinned)
    add("Views", model.defaults(scope))
    add("Recent", model.recent, 6)
    return groups
  }
  const installed = model.apps.filter((a) => a.id !== HOME_ID)
  if (searching) {
    add("Pinned", model.pinned)
    add(
      "Views",
      installed.flatMap(model.defaults).filter((v) => v.preset)
    )
    add("Recent", model.recent, 10)
  } else {
    add("Needs attention", model.pinned.filter(needsAttention))
    add(
      "Pinned",
      [...model.pinned].sort((a, b) => Number(b.changed) - Number(a.changed))
    )
    add("Recent", model.recent, 6)
  }
  const babas = installed.flatMap((app) => {
    const kind = app.dynamic ? "dynamic" : "static"
    const score = rank(
      query,
      app.title,
      app.detail,
      app.project,
      app.folder,
      app.worktree?.name,
      app.worktree?.branch,
      query.toLowerCase().split(/\s+/).includes(kind) ? kind : ""
    )
    if (searching && score === undefined) return []
    const item: Result = { type: "baba", app, more: hasMore(model, app) }
    return [{ item, rank: score ?? 0, far: far(app) }]
  })
  push("Babas", babas)
  if (!searching) return groups
  // The best match leads. Between equal matches a baba comes before one of its views.
  const order = ["Babas", "Pinned", "Views", "Recent"]
  return groups.sort((a, b) => a.rank - b.rank || order.indexOf(a.title) - order.indexOf(b.title))
}
