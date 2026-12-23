// The rules of the palette: what it lists at each level, in which order, what is selected first, and what typing keeps

import type { ApiBabaSummary, ApiHomeSummary, ApiPlaceResponse, ApiWorktree } from "../../sdk/contracts/index.ts"
import { babaAbout, babaName, changedAt, isAwake, listBabas } from "./babas.ts"
import { homeOfUrl, isPathQuery, placeLabel, type Place } from "./homes.ts"
import type { SkillEntry } from "./skill-entry.ts"
import { sequenceOf } from "./words.ts"

/** Where the palette stands: at the baba in view and what is around it, inside one home, or at the voss with every home. */
export type Level = { readonly kind: "around" } | { readonly kind: "home"; readonly slug: string } | { readonly kind: "voss" }

/** Everything the palette can list, and what this tab knows of the babas. */
export interface PaletteWorld {
  readonly homes: readonly ApiHomeSummary[]
  /** Checkouts of the homes' repositories that no home was opened in yet. */
  readonly worktrees: readonly ApiWorktree[]
  /** The babas of every home. */
  readonly babas: readonly ApiBabaSummary[]
  /** By the slug of the home. */
  readonly firmware: ReadonlyMap<string, readonly SkillEntry[]>
  /** The home this tab shows. Null on the voss's own page. */
  readonly ownSlug: string | null
  readonly inViewId: string | null
  /** The baba that was in view before that one, or last when none is. */
  readonly previousId: string | null
  /** When the person last had the baba in view, or 0. */
  readonly usedAt: (babaId: string) => number
  /** Opened in this tab, and perhaps still asleep in what the voss reports. */
  readonly openingIds: ReadonlySet<string>
  readonly vossName: string
}

interface RowBase {
  readonly key: string
  /** How far the row is set in under the one that holds it. */
  readonly depth?: number
}

export type PaletteRow = RowBase &
  (
    | { readonly kind: "baba"; readonly baba: ApiBabaSummary; readonly slug: string; readonly from?: string }
    | { readonly kind: "firmware"; readonly entry: SkillEntry; readonly slug: string; readonly from?: string }
    | { readonly kind: "home"; readonly home: ApiHomeSummary; readonly running: number }
    | { readonly kind: "worktree"; readonly worktree: ApiWorktree }
    | { readonly kind: "folder"; readonly place: ApiPlaceResponse }
    | { readonly kind: "file"; readonly place: ApiPlaceResponse; readonly slug: string; readonly from?: string }
    | { readonly kind: "voss" }
  )

export interface PaletteGroup {
  readonly key: string
  readonly label?: string
  readonly rows: readonly PaletteRow[]
  /** Rows left out. Typing finds them. */
  readonly more?: number
}

/** Around a baba, a longer list of what is not running is cut here, so that the homes stay near. */
const SHOWN = 5

const AROUND: Level = { kind: "around" }
const VOSS: Level = { kind: "voss" }

/** Where the palette opens: around what is in view, or at the voss when nothing is. `inside` is a home that was just picked. */
export function firstLevel(nothingInView: boolean, ownSlug: string | null, inside: string | null): Level {
  if (!nothingInView && ownSlug) {
    return AROUND
  }

  return ownSlug && inside === ownSlug ? { kind: "home", slug: ownSlug } : VOSS
}

/** One level up, or the same one at the top. */
export function levelUp(level: Level): Level {
  return level.kind === "voss" ? level : VOSS
}

/** The home a baba would be made in, when the person gives the path of a firmware file. */
export function homeForFile(world: Pick<PaletteWorld, "ownSlug">, level: Level): string | null {
  return level.kind === "home" ? level.slug : world.ownSlug
}

const time = (at: string): number => Date.parse(at) || 0
const isRunning = (world: PaletteWorld, baba: ApiBabaSummary): boolean =>
  isAwake(baba) || Boolean(baba.runsElsewhere) || world.openingIds.has(baba.babaId)

/** The babas of a home, the one used last on top. Those the person never saw follow, the newest change first. */
function babasOf(world: PaletteWorld, slug: string): readonly ApiBabaSummary[] {
  const used = (baba: ApiBabaSummary): number => (baba.babaId === world.inViewId ? Infinity : world.usedAt(baba.babaId))
  const all = world.babas.filter((baba) => homeOfUrl(baba.studioUrl) === slug)

  return [...listBabas(all, world.openingIds)].sort((a, b) => {
    const [first, second] = [used(a), used(b)]

    return first === second ? time(changedAt(b)) - time(changedAt(a)) : second - first
  })
}

const homeUsedAt = (world: PaletteWorld, home: ApiHomeSummary): number =>
  Math.max(time(home.lastSeenAt), ...world.babas.filter((baba) => homeOfUrl(baba.studioUrl) === home.slug).map((baba) => world.usedAt(baba.babaId)))

interface HomeAt {
  readonly home: ApiHomeSummary
  /** A worktree whose repository stands above it. */
  readonly nested: boolean
}

/** The home used last on top. The homes of one repository stay together: its main checkout first, then its worktrees. */
export function homesInOrder(world: PaletteWorld): readonly HomeAt[] {
  const used = new Map(world.homes.map((home) => [home, homeUsedAt(world, home)]))
  const newest = (homes: readonly ApiHomeSummary[]): number => Math.max(...homes.map((home) => used.get(home)!))
  const byRepo = Map.groupBy(world.homes, (home) => home.repoRoot || home.path)

  return [...byRepo.values()]
    .sort((a, b) => newest(b) - newest(a))
    .flatMap((homes) => {
      const sorted = [...homes].sort((a, b) => Number(a.isWorktree ?? false) - Number(b.isWorktree ?? false) || used.get(b)! - used.get(a)!)

      return sorted.map((home, i) => ({ home, nested: i > 0 && !sorted[0]!.isWorktree }))
    })
}

const babaRow = (baba: ApiBabaSummary, slug: string): PaletteRow => ({ kind: "baba", key: `baba:${baba.babaId}`, baba, slug })
const firmwareRow = (entry: SkillEntry, slug: string): PaletteRow => ({ kind: "firmware", key: `new:${slug}:${entry.skill}`, entry, slug })
const worktreeRow = (worktree: ApiWorktree): PaletteRow => ({ kind: "worktree", key: `worktree:${worktree.path}`, worktree })
const vossRow: PaletteRow = { kind: "voss", key: "voss" }

function homeRow(world: PaletteWorld, home: ApiHomeSummary): PaletteRow {
  const running = babasOf(world, home.slug).filter((baba) => isRunning(world, baba)).length

  return { kind: "home", key: `home:${home.slug}`, home, running }
}

const cut = (rows: readonly PaletteRow[], at: number): Pick<PaletteGroup, "rows" | "more"> =>
  // One row left out would only be replaced by the line that says so.
  rows.length <= at + 1 ? { rows } : { rows: rows.slice(0, at), more: rows.length - at }

/** What one home holds: its babas, its firmware, and the other checkouts of its repository. */
function insideHome(world: PaletteWorld, slug: string, shown: number): readonly PaletteGroup[] {
  const home = world.homes.find((h) => h.slug === slug)
  const babas = babasOf(world, slug)
  const repo = home?.repoRoot
  const checkouts = homesInOrder(world).filter(({ home: h }) => repo && h.repoRoot === repo && h.slug !== slug)
  const unopened = world.worktrees.filter((at) => at.repoRoot === repo)
  const waiting = cut(unopened.map(worktreeRow), shown)

  return [
    { key: "running", label: "Running", rows: babas.filter((baba) => isRunning(world, baba)).map((baba) => babaRow(baba, slug)) },
    { key: "asleep", label: "Asleep", ...cut(babas.filter((baba) => !isRunning(world, baba)).map((baba) => babaRow(baba, slug)), shown) },
    {
      key: "new",
      label: "New baba",
      rows: (world.firmware.get(slug) ?? []).filter((entry) => entry.opensBabas).map((entry) => firmwareRow(entry, slug)),
    },
    {
      key: "worktrees",
      label: "Worktrees",
      ...waiting,
      rows: [...checkouts.map(({ home: h }) => homeRow(world, h)), ...waiting.rows],
    },
  ]
}

function aroundTheBaba(world: PaletteWorld, slug: string): readonly PaletteGroup[] {
  const repo = world.homes.find((h) => h.slug === slug)?.repoRoot
  const others = homesInOrder(world).filter(({ home }) => home.slug !== slug && !(repo && home.repoRoot === repo))

  return [
    ...insideHome(world, slug, SHOWN),
    { key: "homes", label: "Homes", rows: others.map(({ home, nested }) => ({ ...homeRow(world, home), depth: Number(nested) })) },
    { key: "voss", rows: [vossRow] },
  ]
}

function everyHome(world: PaletteWorld): readonly PaletteGroup[] {
  return [
    {
      key: "homes",
      label: "Homes",
      rows: homesInOrder(world).flatMap(({ home, nested }) => {
        const running = babasOf(world, home.slug).filter((baba) => isRunning(world, baba))

        return [
          { ...homeRow(world, home), depth: Number(nested) },
          ...running.map((baba) => ({ ...babaRow(baba, home.slug), depth: Number(nested) + 1 })),
        ]
      }),
    },
    { key: "voss", rows: [vossRow] },
  ]
}

type Matches = (row: PaletteRow) => boolean

/** What a row is found by. */
function matcherFor(query: string, vossName: string): Matches {
  const typed = sequenceOf(query)
  const isAddress = query.includes("/")
  // The short path only: the folder of the person begins the long path of nearly every home.
  const placeText = (place: Place): string => `${placeLabel(place)} ${place.name} ${place.branch ?? ""} ${place.displayPath ?? place.path}`

  return (row) => {
    switch (row.kind) {
      case "baba":
        return typed([babaName(row.baba), babaAbout(row.baba), row.baba.skill, isAddress ? row.baba.address : ""].join(" "))
      case "firmware":
        return typed(row.entry.skill)
      case "home":
        return typed(placeText(row.home))
      case "worktree":
        return typed(placeText(row.worktree))
      case "voss":
        return typed(vossName)
      default:
        return true
    }
  }
}

/** Everything that matches, in every home: the home of this tab first, then the worktrees of its repository, then the rest. */
function foundEverywhere(world: PaletteWorld, matches: Matches): readonly PaletteGroup[] {
  const own = world.homes.find((home) => home.slug === world.ownSlug)
  const isSibling = (place: { readonly repoRoot?: string }): boolean => Boolean(own?.repoRoot && place.repoRoot === own.repoRoot)
  const homes = homesInOrder(world).map(({ home }) => home)

  /** Running before asleep, then its firmware. In the tab's own home, a skill without firmware to run leads to its page. */
  const held = (home: ApiHomeSummary): readonly PaletteRow[] => {
    const babas = babasOf(world, home.slug)
    const entries = world.firmware.get(home.slug) ?? []

    return [
      ...[...babas.filter((baba) => isRunning(world, baba)), ...babas.filter((baba) => !isRunning(world, baba))].map((baba) => babaRow(baba, home.slug)),
      ...entries.filter((entry) => entry.opensBabas || home === own).map((entry) => firmwareRow(entry, home.slug)),
    ]
  }
  const elsewhere = (home: ApiHomeSummary): readonly PaletteRow[] => [
    homeRow(world, home),
    ...held(home).map((row) => ({ ...row, from: placeLabel(home) })),
  ]
  const unopened = (sibling: boolean): readonly PaletteRow[] => world.worktrees.filter((at) => isSibling(at) === sibling).map(worktreeRow)

  const groups: readonly PaletteGroup[] = [
    { key: "own", ...(own ? { label: placeLabel(own) } : {}), rows: own ? [...held(own), homeRow(world, own)] : [] },
    {
      key: "worktrees",
      label: "Worktrees",
      rows: own ? [...homes.filter((home) => home !== own && isSibling(home)).flatMap(elsewhere), ...unopened(true)] : [],
    },
    {
      key: "homes",
      label: own ? "Other homes" : "Homes",
      rows: [...homes.filter((home) => home !== own && !isSibling(home)).flatMap(elsewhere), ...unopened(false)],
    },
    { key: "voss", rows: [vossRow] },
  ]

  return groups.map((group) => ({ ...group, rows: group.rows.filter(matches) }))
}

/** What a typed path offers: the place it leads to, and the homes whose path begins like that. */
function atPath(world: PaletteWorld, level: Level, query: string, place: ApiPlaceResponse | null): readonly PaletteGroup[] {
  const known = place?.kind === "folder" ? world.homes.find((home) => home.path === place.path) : undefined
  const slug = homeForFile(world, level)
  const typed = query.trim().toLowerCase()
  const begins = world.homes.filter(
    (home) => home !== known && [home.path, home.displayPath ?? ""].some((path) => path.toLowerCase().startsWith(typed)),
  )
  const target = world.homes.find((home) => home.slug === slug)
  const row: PaletteRow | null = known
    ? homeRow(world, known)
    : place?.kind === "folder"
      ? { kind: "folder", key: `place:${place.path}`, place }
      : place?.kind === "firmware" && slug
        ? { kind: "file", key: `place:${place.path}`, place, slug, ...(target ? { from: placeLabel(target) } : {}) }
        : null

  return [
    { key: "place", rows: row ? [row] : [] },
    { key: "homes", label: "Homes", rows: begins.map((home) => homeRow(world, home)) },
  ]
}

/** What the palette lists. No group is empty. `place` is what the typed path leads to, once the voss answered. */
export function paletteGroups(world: PaletteWorld, level: Level, query: string, place: ApiPlaceResponse | null = null): readonly PaletteGroup[] {
  const typed = query.trim()
  let groups: readonly PaletteGroup[]
  if (isPathQuery(typed)) {
    groups = atPath(world, level, typed, place)
  } else if (level.kind === "home") {
    const matches = matcherFor(typed, world.vossName)
    groups = insideHome(world, level.slug, Infinity).map((group) => ({ ...group, rows: group.rows.filter(matches) }))
  } else if (typed) {
    groups = foundEverywhere(world, matcherFor(typed, world.vossName))
  } else {
    groups = level.kind === "around" && world.ownSlug ? aroundTheBaba(world, world.ownSlug) : everyHome(world)
  }

  return groups.filter((group) => group.rows.length > 0)
}

export const rowsOf = (groups: readonly PaletteGroup[]): readonly PaletteRow[] => groups.flatMap((group) => group.rows)

/**
 * The row selected before the person moves. Among the babas of a home it is the one seen before the one in view, so that
 * the key and Enter lead back and forth. Everywhere else it is the first row.
 */
export function firstSelected(world: PaletteWorld, level: Level, query: string, groups: readonly PaletteGroup[]): string | null {
  const first = rowsOf(groups)[0]?.key ?? null
  if (query.trim() || level.kind === "voss") {
    return first
  }
  const running = groups.find((group) => group.key === "running")?.rows ?? []
  const other = running.find((row) => row.key === `baba:${world.previousId}`) ?? running.find((row) => row.key !== `baba:${world.inViewId}`)

  // With only the baba in view running it is selected, so that the same keys never make a new one by accident.
  return other?.key ?? first
}

/** The row an arrow key leads to, around the ends. */
export function stepRow(rows: readonly PaletteRow[], selected: string | null, step: 1 | -1): string | null {
  const at = rows.findIndex((row) => row.key === selected)

  return rows[at < 0 ? 0 : (at + step + rows.length) % rows.length]?.key ?? null
}
