// Home filters registered scopes without interpreting project names as file paths.
import { HOME_ID, type Baba, type LibraryRecord } from "../../contracts/library.ts"
import type { Frame } from "../../contracts/sdk.ts"
import { library } from "../../core/library.ts"

export type Environment = {
  projects: Record<string, string>
  apps: Baba[]
  records: LibraryRecord[]
}

const order = new Intl.Collator(undefined, { numeric: true })

export function selection(frame: Frame, env: Environment) {
  const { project, scope, view } = frame
  if (
    Object.keys(frame).some((key) => !["project", "scope", "view"].includes(key)) ||
    (view !== undefined && view !== "settings") ||
    (scope !== undefined && scope !== "personal") ||
    (project !== undefined && (scope !== undefined || typeof project !== "string" || !project))
  ) return { error: "Unsupported view" } as const
  if (project && !Object.hasOwn(env.projects, project)) return { error: "Project unavailable" } as const

  const selected = project ? env.projects[project] : scope
  const prefix = selected && selected + "/"
  const apps = prefix ? env.apps.filter((a) => a.id !== HOME_ID && a.id.startsWith(prefix)) : env.apps
  const rows = prefix
    ? env.records.filter((row) => row.key.startsWith("/" + (project || scope) + "/"))
    : env.records
  const name = project || (scope ? "Personal" : "Home")
  return {
    title: view === "settings" ? "Settings" : name,
    filter: project ? "project:" + project : scope || "",
    model: library(apps.toSorted((a, b) =>
      order.compare(a.project || "", b.project || "") || order.compare(a.title, b.title)
    ), rows),
  }
}

// The registry maps display names to scopes. The checkout uses "project" even when its folder has another name.
export function directory(env: Environment) {
  const counts = new Map<string, number>()
  let total = 0
  for (const app of env.apps) {
    if (app.id === HOME_ID) continue
    const scope = app.id.split("/")[0]!
    counts.set(scope, (counts.get(scope) ?? 0) + 1)
    total++
  }
  const projects = Object.entries(env.projects)
    .sort(([a], [b]) => order.compare(a, b))
    .map(([name, scope]) => ({
      name,
      filter: "project:" + name,
      count: counts.get(scope) ?? 0,
      path: "/" + name,
    }))
  return [
    { name: "All babas", filter: "", count: total, path: "/" },
    { name: "Personal", filter: "personal", count: counts.get("personal") ?? 0, path: "/personal" },
    ...projects,
  ]
}
