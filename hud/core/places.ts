// Places: the workdirs sessions work in, named by repository and branch, in an order that use never changes

import type { SessionSummary, WorkdirInfo } from "../contracts/index.ts"

export interface Place {
  /** Path of the workdir, or empty for sessions without one. */
  readonly key: string
  /** Name of the repository or directory, with the path below the checkout when the workdir lies deeper. */
  readonly name: string
  /** Set only when the repository has several checkouts, because it says nothing otherwise. */
  readonly branch?: string
  readonly displayPath: string
  /** What the checkouts of one repository have in common. */
  readonly repo: string
  /** Hue of the repository's mark, in degrees. */
  readonly hue: number | null
  /** A linked worktree, not the main checkout. */
  readonly isLinked: boolean
  /** The directory is gone. Its sessions are not. */
  readonly isMissing: boolean
  /** Listed without searching: it has open sessions, is a main checkout, or was chosen. */
  readonly isListed: boolean
}

export interface PlacesInput {
  readonly workdirs: readonly WorkdirInfo[]
  /** The other checkouts of the workdirs' repositories. */
  readonly worktrees: readonly WorkdirInfo[]
  readonly sessions: readonly SessionSummary[]
  /** Path of the workdir the person last chose. */
  readonly chosen?: string | undefined
}

/** The place of sessions without a workdir. */
export const ANYWHERE = ""

/** Far enough apart to tell neighbors from each other. The name beside a mark says the rest. */
const HUES = [255, 155, 70, 320, 200, 25, 285, 110] as const

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)
const parentName = (path: string): string => baseName(path.slice(0, path.lastIndexOf("/")))

function hashOf(text: string): number {
  let hash = 2166136261
  for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619) >>> 0

  return hash
}

/** Each repository keeps the hue of its path, unless one before it has the same. */
function huesOf(repos: readonly string[]): ReadonlyMap<string, number> {
  const hues = new Map<string, number>()
  const free = new Set<number>(HUES)
  for (const repo of repos) {
    if (free.size === 0) for (const hue of HUES) free.add(hue)
    let at = hashOf(repo) % HUES.length
    while (!free.has(HUES[at] ?? 0)) at = (at + 1) % HUES.length
    const hue = HUES[at] ?? 0
    free.delete(hue)
    hues.set(repo, hue)
  }

  return hues
}

export function placesOf({ workdirs, worktrees, sessions, chosen }: PlacesInput): readonly Place[] {
  const used = new Set(sessions.map((session) => session.workdir ?? ANYWHERE))
  const open = new Set(sessions.filter((session) => !session.closed).map((session) => session.workdir ?? ANYWHERE))
  const infos = [...new Map([...worktrees, ...workdirs].map((info) => [info.path, info])).values()].filter(
    (info) => !info.missing || used.has(info.path)
  )
  const repoOf = (info: WorkdirInfo): string => info.repoRoot || info.path

  /** The checkout a workdir lies in: itself, unless it is a directory further down. */
  const checkoutOf = (info: WorkdirInfo): string => {
    if (!info.repoRoot) return info.path
    if (!info.isWorktree) return info.repoRoot
    const tops = infos.filter(
      (other) => other.isWorktree && other.repoRoot === info.repoRoot && info.path.startsWith(`${other.path}/`)
    )

    return tops.reduce((top, other) => (other.path.length < top.length ? other.path : top), info.path)
  }
  const checkouts = Map.groupBy(infos, repoOf)
  const hasBranches = (repo: string): boolean => new Set((checkouts.get(repo) ?? []).map(checkoutOf)).size > 1

  // Two repositories with one name are told apart by the directory they are in.
  const names = Map.groupBy(checkouts.keys(), baseName)
  const nameOf = (repo: string): string => {
    const name = baseName(repo).replace(/\.git$/, "") || repo

    return (names.get(baseName(repo))?.length ?? 0) > 1 ? `${parentName(repo)}/${name}` : name
  }

  const drafts = infos.map((info) => {
    const repo = repoOf(info)
    const below = info.path.slice(checkoutOf(info).length)

    return {
      key: info.path,
      name: nameOf(repo) + below,
      ...(hasBranches(repo) && !below ? { branch: info.branch || info.name } : {}),
      displayPath: info.displayPath,
      repo,
      isLinked: info.isWorktree ?? false,
      isMissing: info.missing ?? false,
      isListed: open.has(info.path) || info.path === chosen || (!info.isWorktree && !below),
    }
  })
  drafts.sort(
    (a, b) =>
      nameOf(a.repo).localeCompare(nameOf(b.repo)) ||
      a.repo.localeCompare(b.repo) ||
      Number(a.isLinked) - Number(b.isLinked) ||
      a.name.localeCompare(b.name) ||
      (a.branch ?? "").localeCompare(b.branch ?? "") ||
      a.key.localeCompare(b.key)
  )
  const hues = huesOf([...new Set(drafts.map((place) => place.repo))])
  const places: readonly Place[] = drafts.map((place) => ({ ...place, hue: hues.get(place.repo) ?? null }))
  if (!used.has(ANYWHERE) && places.length > 0) return places

  return [
    ...places,
    {
      key: ANYWHERE,
      name: "Anywhere",
      displayPath: "",
      repo: ANYWHERE,
      hue: null,
      isLinked: false,
      isMissing: false,
      isListed: open.has(ANYWHERE) || places.length === 0,
    },
  ]
}

/** The place in one line of text. */
export const placeText = (place: Place): string => (place.branch ? `${place.name} ${place.branch}` : place.name)
