// Project navigation and checkout-specific views share a single URL-based selection.
import { HOME_ID, type Baba, type Checkout, type Directory, type LibraryRecord } from "../contracts/library.ts"
import type { Frame } from "../contracts/sdk.ts"
import { choices, library, rank, type Library, type View } from "./library.ts"

export type Environment = Directory & { apps: Baba[]; records: LibraryRecord[] }
export type Place = {
  name: string
  path: string
  filter: string
  count: number
  scope?: string
  project?: string
  tree?: Checkout
}

const order = new Intl.Collator(undefined, { numeric: true })

// Each reader gets a separate frame and message channel but uses the registered code.
export function withWorktrees<T extends Baba>(apps: readonly T[], trees: readonly Checkout[] = []): T[] {
  const result = [...apps]
  for (const app of apps) {
    if (!app.checkout || app.worktree) continue
    for (const tree of trees) {
      if (!tree.key || tree.project !== app.project) continue
      result.push({
        ...app,
        id: app.id + "@" + tree.key,
        worktree: tree,
        path: "/" + tree.project + "@" + tree.key + app.path.slice(tree.project.length + 1),
        // The document finds the files of its own checkout by its address.
        ...("src" in app && { src: String(app.src).replace(/\/index\.html$/, "@" + tree.key + "$&") }),
      })
    }
  }
  return result
}

export function directory(env: Directory & { apps: readonly Baba[]; records?: LibraryRecord[] }) {
  const counts = new Map<string, number>()
  let total = 0
  for (const app of env.apps) {
    if (app.id === HOME_ID || app.worktree) continue
    const scope = app.id.split("/")[0]!
    counts.set(scope, (counts.get(scope) ?? 0) + 1)
    total++
  }
  const places: Place[] = [
    { name: "All babas", filter: "", count: total, path: "/" },
    { name: "Personal", filter: "personal", count: counts.get("personal") ?? 0, path: "/personal" },
  ]
  for (const [name, scope] of Object.entries(env.projects).sort(([a], [b]) => order.compare(a, b))) {
    const trees = env.checkouts?.filter((t) => t.project === name) ?? []
    const parent = {
      name,
      scope,
      project: name,
      filter: "project:" + name,
      count: counts.get(scope) ?? 0,
      path: "/" + name,
      tree: trees.find((t) => !t.key),
    }
    places.push(parent)
    for (const tree of trees.filter((t) => t.key).sort((a, b) => order.compare(a.name, b.name))) {
      places.push({
        ...parent,
        tree,
        name: tree.name,
        path: parent.path + "@" + tree.key,
        filter: parent.filter + "@" + tree.key,
      })
    }
  }
  return places
}

export function placeFor(url: string, places: Place[]) {
  const [path = "", query] = url.split("?")
  const segment = path.split("/")[1]
  const params = new URLSearchParams(query)
  const name = segment === "settings" ? params.get("project") || params.get("scope") : segment
  return places.find((p) => p.path === "/" + (name || "")) ?? places[0]!
}

export function atPlace(model: Library, place?: Place): Library {
  if (!place?.filter) return { ...model, apps: model.apps.filter((a) => !a.worktree) }
  const apps = model.apps.filter((a) => {
    if (a.id === HOME_ID) return false
    if (place.filter === "personal") return a.id.startsWith("personal/")
    if (a.id.split("/")[0] !== place.scope) return false
    return !a.checkout || (a.worktree?.key ?? "") === (place.tree?.key ?? "")
  })
  const allowed = new Set(apps.map((a) => a.id))
  const visible = (v: View) => (v.app ? allowed.has(v.app.id) : v.url.startsWith(place.path + "/"))
  return { ...model, apps, pinned: model.pinned.filter(visible), recent: model.recent.filter(visible) }
}

export function selection(frame: Frame, env: Environment) {
  const { project, scope, view } = frame
  if (
    Object.keys(frame).some((key) => !["project", "scope", "view"].includes(key)) ||
    (view !== undefined && view !== "settings") ||
    (scope !== undefined && scope !== "personal") ||
    (project !== undefined && (scope !== undefined || typeof project !== "string" || !project))
  )
    return { error: "Unsupported view" } as const
  const filter = project ? "project:" + project : scope || ""
  const places = directory(env)
  const place = places.find((p) => p.filter === filter)
  if (!place) return { error: project?.includes("@") ? "Worktree unavailable" : "Project unavailable" } as const
  const apps = withWorktrees(env.apps, env.checkouts).sort(
    (a, b) => order.compare(a.project || "", b.project || "") || order.compare(a.title, b.title)
  )
  const global = library(apps, env.records)
  return {
    title: view === "settings" ? "Settings" : filter ? place.name : "Home",
    filter,
    places,
    global,
    model: atPlace(global, place),
  }
}

type Navigation = {
  model: Library
  place: Place
  places: Place[]
  query: string
  scope?: Baba
}

// Sidebar search spans all registered locations. Clearing it restores the selected place.
export function navigationChoices({ model, place, places, query, scope }: Navigation) {
  const searching = !!query.trim()
  const global = searching && !scope
  const here = atPlace(model, place)
  const local = global || (scope && !place.filter) ? model : here
  const near = global && place.filter ? new Set(here.apps.map((a) => a.id)) : undefined
  const groups = choices(local, query, scope, near)
  if (global) {
    const matches = places.flatMap((p) => {
      const score = p.project ? rank(query, p.name, p.project, p.tree?.branch) : undefined
      return score === undefined ? [] : [{ p, score }]
    })
    if (matches.length) {
      matches.sort((a, b) => a.score - b.score)
      const best = matches[0]!.score
      const at = groups.findIndex((g) => g.rank >= best)
      groups.splice(at < 0 ? groups.length : at, 0, {
        title: "Projects and worktrees",
        rank: best,
        items: matches.map(({ p }) => ({
          type: "view",
          view: { ...model.view(p.path), title: p.tree?.key ? p.project + " / " + p.name : p.name },
        })),
      })
    }
  } else if (!searching && !scope && place.tree?.key) {
    const group = groups.find((g) => g.title === "Babas")
    if (group) {
      const shared = group.items.filter((i) => i.type === "baba" && !i.app.checkout)
      group.items = group.items.filter((i) => i.type === "baba" && i.app.checkout)
      group.title = "In this worktree"
      if (shared.length)
        groups.splice(groups.indexOf(group) + 1, 0, { title: "Across " + place.project, items: shared, rank: 0 })
    }
  }
  // Babas that share both a name and a place need their package to be told apart.
  const named = Map.groupBy(local.apps, (app) => [app.title, app.project, app.worktree?.key].join("\n"))
  const twins = new Set([...named.values()].flatMap((apps) => (apps.length > 1 ? apps.map((app) => app.id) : [])))
  return { groups: groups.filter((g) => g.items.length), global, twins }
}
