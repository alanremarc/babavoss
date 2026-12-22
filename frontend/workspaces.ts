// Pure workspace rules: the URL segment that names one, how it is labelled, and the picker's rows

/** The address of a place inside a workspace. Places start with "/", and "/" is its skills page. */
export function workspacePath(slug: string, place = "/"): string {
  return `/${encodeURIComponent(slug)}${place === "/" ? "" : place}`
}

/** The reverse of `workspacePath`: what the shell sees, with the workspace segment removed. */
export function placeOf(slug: string, url: string): string {
  const base = workspacePath(slug)
  const rest = url.startsWith(base) ? url.slice(base.length) : ""

  return rest.startsWith("/") && rest.length > 1 ? rest : "/"
}

function lastSegment(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path
}

/** A folder that is, or can become, a workspace. */
export interface Place {
  readonly name: string
  readonly path: string
  readonly displayPath?: string
  readonly isWorktree?: boolean
  readonly branch?: string
  readonly repoRoot?: string
}

/** The two parts of a workspace's name: what it is a copy of, and for a git worktree the branch it is on. */
export function placeParts(place: Place): { readonly name: string; readonly branch?: string } {
  if (place.isWorktree && place.repoRoot) {
    return { name: lastSegment(place.repoRoot), branch: place.branch || place.name }
  }

  return { name: place.displayPath === "~" ? "home" : place.name }
}

/** Names a workspace in plain text, on its own, without the surrounding list a worktree would need to make sense. */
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
 * Rows of the picker by name, each worktree under its repository. The order never depends on use, so a workspace stays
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
export function folderQuery(path: string, homeDir: string): string {
  const short = path === homeDir || path.startsWith(`${homeDir}/`) ? `~${path.slice(homeDir.length)}` : path

  return short.endsWith("/") ? short : `${short}/`
}
