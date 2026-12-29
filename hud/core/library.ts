// Resolve the open view and the ordered, searchable groups of the view picker.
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
  const recent = Array.from(visits.keys(), view).filter((v) => v.app && v.app.id !== HOME_ID && !v.pin)
  function defaults(app: Baba) {
    const targets = (app.views ?? []).map((v) => address(app, v.query))
    if (!targets.includes(address(app))) targets.unshift(address(app))
    return targets.map(view)
  }
  return { view, pinned, recent, defaults, apps }
}
export type Library = ReturnType<typeof library>
export type View = ReturnType<Library["view"]>
type Result = { type: "view"; view: View } | { type: "baba"; app: Baba; direct?: string; pinned: boolean }
export function choices(model: Library, query: string, scope?: Baba) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const groups: { title: string; items: Result[] }[] = []
  function matches(...parts: unknown[]) {
    const text = parts.join(" ").toLowerCase()
    return words.every((w) => text.includes(w))
  }
  const shown = new Set<string>()
  function add(title: string, views: View[], limit = Infinity) {
    const items: Result[] = []
    for (const view of views) {
      if (shown.has(view.url) || (scope && view.app?.id !== scope.id)) continue
      if (
        !matches(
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
      )
        continue
      shown.add(view.url)
      items.push({ type: "view", view })
      if (items.length === limit) break
    }
    if (items.length) groups.push({ title, items })
  }
  if (scope || words.length) {
    add("Pinned", model.pinned)
    if (scope) add("Views", model.defaults(scope))
    add("Recent", model.recent, words.length ? Infinity : 4)
    if (scope) return groups
  }
  const installed = model.apps.filter((a) => a.id !== HOME_ID)
  if (words.length) add("Views", installed.flatMap(model.defaults))
  const pinned = new Set(model.pinned.map((v) => v.app?.id))
  const additional = new Set(model.recent.filter((v) => v.url !== v.app?.path).map((v) => v.app?.id))
  const babas: Result[] = []
  for (const app of installed) {
    if (!matches(app.title, app.detail, app.project, app.folder, app.worktree?.name, app.worktree?.branch)) continue
    const direct =
      model.defaults(app).length === 1 && !pinned.has(app.id) && !additional.has(app.id) ? address(app) : undefined
    if (words.length && direct && shown.has(direct)) continue
    babas.push({ type: "baba", app, direct, pinned: pinned.has(app.id) })
  }
  if (babas.length) groups.push({ title: "Babas", items: babas })
  return groups
}
