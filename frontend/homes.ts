// Pure home rules: the URL segment that names one, how it is labelled, and the rows of the voss's sheet

/** The address of a place inside a home. Places start with "/", and "/" is the list of its babas. */
export function homePath(slug: string, place = "/"): string {
  return `/${encodeURIComponent(slug)}${place === "/" ? "" : place}`
}

/** The reverse of `homePath`: what the shell sees, with the home segment removed. */
export function placeOf(slug: string, url: string): string {
  const base = homePath(slug)
  const rest = url.startsWith(base) ? url.slice(base.length) : ""

  return rest.startsWith("/") && rest.length > 1 ? rest : "/"
}

/** The home a Studio address leads into: its first segment. Null for the voss's own page, or for no address at all. */
export function homeOfUrl(url: string): string | null {
  try {
    const first = new URL(url, "http://localhost").pathname.split("/").find(Boolean)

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

/** The two parts of a home's name: what it is a copy of, and for a git worktree the branch it is on. */
export function placeParts(place: Place): { readonly name: string; readonly branch?: string } {
  if (place.isWorktree && place.repoRoot) {
    return { name: lastSegment(place.repoRoot), branch: place.branch || place.name }
  }

  return { name: place.displayPath === "~" ? "home" : place.name }
}

/** Names a home in plain text, on its own, without the surrounding list a worktree would need to make sense. */
export function placeLabel(place: Place): string {
  const { name, branch } = placeParts(place)

  return branch ? `${name} / ${branch}` : name
}

export interface PlaceRow<P extends Place> {
  readonly place: P
  /** A git worktree listed right under the repository it belongs to, so its branch alone names it. */
  readonly nested: boolean
}

/**
 * Rows of homes by name, each worktree under its repository. The order never depends on use, so a home stays
 * where the person last saw it. A query keeps only the rows that match every word, so the first row is always a match.
 */
export function placeRows<P extends Place>(places: readonly P[], query = ""): readonly PlaceRow<P>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (place: P): boolean => {
    const text = `${placeLabel(place)} ${place.name} ${place.displayPath ?? place.path}`.toLowerCase()

    return words.every((word) => text.includes(word))
  }
  const sorted = [...places].sort((a, b) => placeLabel(a).localeCompare(placeLabel(b)))
  const repos = new Map(sorted.filter((p) => !p.isWorktree).map((p) => [p.path, p]))
  const repoOf = (place: P): P | undefined =>
    place.isWorktree && place.repoRoot ? repos.get(place.repoRoot) : undefined

  return sorted
    .filter((p) => !repoOf(p))
    .flatMap((top) => {
      const topShown = matches(top)
      const worktrees = sorted.filter((p) => repoOf(p) === top && matches(p))

      return [
        ...(topShown ? [{ place: top, nested: false }] : []),
        ...worktrees.map((place) => ({ place, nested: topShown })),
      ]
    })
}

/** Text that names a folder rather than searches for one. */
export function isPathQuery(query: string): boolean {
  return /^(\/|~|\.\.?\/)/.test(query.trim())
}

/** What the field says while a folder is open: the short path, ending in "/" so its content is listed. */
export function folderQuery(path: string, userHomeDir: string): string {
  const short = path === userHomeDir || path.startsWith(`${userHomeDir}/`) ? `~${path.slice(userHomeDir.length)}` : path

  return short.endsWith("/") ? short : `${short}/`
}
