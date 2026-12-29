// Tab-local framing URLs in activation order. Home stays outside the closable list.
import { applicationPath } from "./view-path.ts"

export type OpenBabas = { home: string; urls: string[] }

export function restoreOpen(raw: string | null): OpenBabas {
  const empty = { home: "/", urls: [] }
  try {
    const saved = JSON.parse(raw ?? "null")
    if (!Array.isArray(saved?.urls)) return empty
    const safe = (value: unknown): value is string =>
      typeof value === "string" && /^\/(?!\/)/.test(value) && !/[\\#\s]/.test(value)
    const home = safe(saved.home) && applicationPath(saved.home) === "/" ? saved.home : "/"
    const urls = new Map<string, string>()
    for (const url of saved.urls) {
      if (!safe(url)) continue
      const path = url.split("?")[0]!
      if (applicationPath(path) !== "/") urls.set(path, url)
    }
    return { home, urls: [...urls.values()] }
  } catch {
    return empty
  }
}

export function activate(stack: OpenBabas, url: string): OpenBabas {
  const path = url.split("?")[0]!
  if (applicationPath(path) === "/") {
    if (path === "/settings" || stack.home === path) return stack
    return { ...stack, home: path }
  }
  if (stack.urls.at(-1) === url) return stack
  return { ...stack, urls: [...stack.urls.filter((item) => item.split("?")[0] !== path), url] }
}
