// A home as Studio lists it: the part of an address that names it, its name, its letters and colour, and the rows of the voss's sheet

import type { FsDirectoryEntry } from "../../sdk/contracts/index.ts"
import { matcherOf, plural } from "./words.ts"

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

interface PlaceRow<P extends Place> {
  readonly place: P
  /** A git worktree listed right under the repository it belongs to, so its branch alone names it. */
  readonly nested: boolean
}

/**
 * Rows of homes by name, each worktree under its repository. The order never depends on use, so a home stays
 * where the person last saw it. A query keeps only the rows that match every word, so the first row is always a match.
 */
export function placeRows<P extends Place>(places: readonly P[], query = ""): readonly PlaceRow<P>[] {
  const typed = matcherOf(query)
  const matches = (place: P): boolean => typed(`${placeLabel(place)} ${place.name} ${place.displayPath ?? place.path}`)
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

/** What is known of a folder that looks like a home: where it is, and how many skills it has. */
export function folderDetail(entry: FsDirectoryEntry): string {
  const skills = entry.babaCount || entry.skillCount

  return skills > 0 ? `${entry.displayPath} · ${plural(skills, "skill")}` : entry.displayPath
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
