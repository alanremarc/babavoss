// Tab-local framing URLs in a stable order. Home stays outside the closable list.
import { applicationPath } from "./view-path.ts"

export type OpenView = { url: string; used: number }
export type OpenBabas = { home: string; views: OpenView[]; current?: string }

const pathOf = (url: string) => url.split("?")[0]!
const safe = (value: unknown): value is string =>
  typeof value === "string" && /^\/(?!\/)/.test(value) && !/[\\#\s]/.test(value)

export function restoreOpen(raw: string | null): OpenBabas {
  const empty = { home: "/", views: [] }
  try {
    const saved = JSON.parse(raw ?? "null")
    if (!Array.isArray(saved?.views)) return empty
    const home = safe(saved.home) && applicationPath(saved.home) === "/" ? saved.home : "/"
    const views = new Map<string, OpenView>()
    for (const view of saved.views) {
      if (!safe(view?.url) || !Number.isFinite(view.used) || applicationPath(pathOf(view.url)) === "/") continue
      views.set(view.url, { url: view.url, used: view.used })
    }
    return views.has(saved.current)
      ? { home, views: [...views.values()], current: saved.current }
      : { home, views: [...views.values()] }
  } catch {
    return empty
  }
}

/** The view used last, whether or not it is on screen now. */
export function lastOpen(stack: OpenBabas) {
  return stack.views.reduce<OpenView | undefined>(
    (last, view) => (last && last.used > view.used ? last : view),
    undefined
  )
}

/**
 * Moving around inside a baba keeps its entry. Opening another view of it from elsewhere adds one,
 * except for the plain address, which returns to the entry that is already there.
 */
export function activate(stack: OpenBabas, url: string): OpenBabas {
  const path = pathOf(url)
  if (applicationPath(path) === "/") {
    const home = path === "/settings" ? stack.home : path
    return home === stack.home && !stack.current ? stack : { home, views: stack.views }
  }
  if (stack.current === url) return stack
  const used = (lastOpen(stack)?.used ?? 0) + 1
  const open = stack.views.find((view) => view.url === url)
  const inside = stack.views.find((view) => view.url === stack.current && pathOf(view.url) === path)
  const same = { home: stack.home, views: stack.views.filter((view) => pathOf(view.url) === path) }
  const replaced = open ?? inside ?? (url === path ? lastOpen(same) : undefined)
  const next = { url, used }
  const views = replaced ? stack.views.map((view) => (view === replaced ? next : view)) : [...stack.views, next]
  return { ...stack, views, current: url }
}

export function close(stack: OpenBabas, url: string): OpenBabas {
  const views = stack.views.filter((view) => view.url !== url)
  return stack.current === url ? { home: stack.home, views } : { ...stack, views }
}
