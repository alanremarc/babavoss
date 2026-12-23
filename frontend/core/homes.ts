// A home as Studio lists it: the part of an address that names it, its name and branch, and its letters and colour

/** The address of a place inside a home. Places start with "/", and "/" is the list of its babas. */
export function homePath(slug: string, place = "/"): string {
  return `/${encodeURIComponent(slug)}${place === "/" ? "" : place}`
}

/** The reverse of `homePath`: the place inside the home that an address names. */
export function placeOf(slug: string, url: string): string {
  const base = homePath(slug)
  const rest = url.startsWith(base) ? url.slice(base.length) : ""

  return rest.startsWith("/") && rest.length > 1 ? rest : "/"
}

/** The path of an address the voss gave, for a link inside this Studio. */
export function pathOfUrl(url: string): string {
  return new URL(url, "http://localhost").pathname
}

/** The home a Studio address leads into: its first segment. Null for the voss's own page, or for no address at all. */
export function homeOfUrl(url: string): string | null {
  try {
    const first = pathOfUrl(url).split("/").find(Boolean)

    return first ? decodeURIComponent(first) : null
  } catch {
    return null
  }
}

function lastSegment(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path
}

/** A folder that is, or can become, a home. */
export interface Place {
  readonly name: string
  readonly path: string
  readonly displayPath?: string
  readonly isWorktree?: boolean
  readonly branch?: string
  readonly repoRoot?: string
}

/** The two parts of a home's name: the folder or the repository it is a checkout of, and the branch. Without git there is none. */
export function placeParts(place: Place): { readonly name: string; readonly branch?: string } {
  if (place.isWorktree && place.repoRoot) {
    return { name: lastSegment(place.repoRoot), branch: place.branch || place.name }
  }

  return { name: place.displayPath === "~" ? "home" : place.name, ...(place.branch ? { branch: place.branch } : {}) }
}

/** Names a home in plain text. Only a worktree needs its branch to be told apart. */
export function placeLabel(place: Place): string {
  const { name, branch } = placeParts(place)

  return place.isWorktree && branch ? `${name} / ${branch}` : name
}

/** Text that is a path rather than a search. */
export function isPathQuery(query: string): boolean {
  return /^(\/|~(\/|$))/.test(query.trim())
}

/** The letters of a home's avatar: two at most. */
export function homeMonogram(name: string): string {
  const cleaned = name.trim()
  const tokens = cleaned
    .split(/[\s\-_/.()[\]]+/)
    .map((t) => t.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean)

  if (tokens.length >= 2) {
    return `${tokens[0]![0]!}${tokens[1]![0]!}`.toUpperCase()
  }

  const single = tokens[0] ?? cleaned
  const camelMatch = /^[a-z0-9]+([A-Z])/.exec(single)

  if (camelMatch) {
    return `${single[0]!}${camelMatch[1]!}`.toUpperCase()
  }

  return single.slice(0, 2).toUpperCase()
}

/** A hue that follows from a text alone, so the same branch wears the same colour everywhere. */
export function hueOf(text: string): number {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  }

  return (hash >>> 0) % 360
}
