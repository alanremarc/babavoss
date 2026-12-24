// The rules of the palette: what it lists at each level, in which order, what is selected first, and what typing keeps

import type { ApiBabaSummary, ApiFolder, ApiPlaceResponse } from "../../sdk/contracts/index.ts"
import { babaAbout, babaName, changedAt, isAwake, listBabas } from "./babas.ts"
import { folderAt, folderLabel, isPathQuery } from "./folders.ts"
import type { SkillEntry } from "./skill-entry.ts"
import { sequenceOf } from "./words.ts"

/** Where the palette stands: at the baba in view and what is around it, inside one folder, or at the voss with every folder. */
export type Level = { readonly kind: "around" } | { readonly kind: "folder"; readonly path: string } | { readonly kind: "voss" }

/** Everything the palette can list, and what this tab knows of the babas. */
export interface PaletteWorld {
  /** Those that babas point at, and the one this tab is about. */
  readonly folders: readonly ApiFolder[]
  /** The other checkouts of their repositories, which no baba points at. */
  readonly worktrees: readonly ApiFolder[]
  /** Every baba of the voss. */
  readonly babas: readonly ApiBabaSummary[]
  /** By the path of the folder. */
  readonly firmware: ReadonlyMap<string, readonly SkillEntry[]>
  /** The path of the folder this tab is about: the one its baba points at. Null on a page of the voss. */
  readonly here: string | null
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

/** `into` is the path of the folder a new baba would point at, and `from` names the folder of a row that stands apart from it. */
export type PaletteRow = RowBase &
  (
    | { readonly kind: "baba"; readonly baba: ApiBabaSummary; readonly from?: string }
    | { readonly kind: "firmware"; readonly entry: SkillEntry; readonly into: string; readonly from?: string }
    | { readonly kind: "folder"; readonly folder: ApiFolder; readonly babas: number; readonly running: number }
    | { readonly kind: "file"; readonly place: ApiPlaceResponse; readonly into: string; readonly from: string }
    | { readonly kind: "voss" }
  )

export interface PaletteGroup {
  readonly key: string
  readonly label?: string
  readonly rows: readonly PaletteRow[]
  /** Rows left out. Typing finds them. */
  readonly more?: number
}

/** Around a baba, a longer list of what is not running is cut here, so that the folders stay near. */
const SHOWN = 5

const AROUND: Level = { kind: "around" }
const VOSS: Level = { kind: "voss" }

/** Where the palette opens over what is in view: around it, or at the voss when it is about no folder. */
export function firstLevel(here: string | null): Level {
  return here ? AROUND : VOSS
}

/** The level of the page that is the palette alone. `folder` is the one its address names. */
export function pageLevel(folder: string | null): Level {
  return folder ? { kind: "folder", path: folder } : VOSS
}

/** The folder a new baba would point at, when the person gives the path of a firmware file. */
export function folderForFile(world: Pick<PaletteWorld, "here">, level: Level): string | null {
  return level.kind === "folder" ? level.path : world.here
}

const time = (at: string): number => Date.parse(at) || 0
const isRunning = (world: PaletteWorld, baba: ApiBabaSummary): boolean =>
  isAwake(baba) || Boolean(baba.runsElsewhere) || world.openingIds.has(baba.babaId)

/** The babas that point at a folder, the one used last on top. Those the person never saw follow, the newest change first. */
function babasOf(world: PaletteWorld, path: string): readonly ApiBabaSummary[] {
  const used = (baba: ApiBabaSummary): number => (baba.babaId === world.inViewId ? Infinity : world.usedAt(baba.babaId))
  const all = world.babas.filter((baba) => baba.homeDir === path)

  return [...listBabas(all, world.openingIds)].sort((a, b) => {
    const [first, second] = [used(a), used(b)]

    return first === second ? time(changedAt(b)) - time(changedAt(a)) : second - first
  })
}

/** When a baba of the folder was last used or changed. */
const folderUsedAt = (world: PaletteWorld, { path }: ApiFolder): number =>
  Math.max(0, ...world.babas.filter((baba) => baba.homeDir === path).map((baba) => Math.max(world.usedAt(baba.babaId), time(changedAt(baba)))))

interface FolderInOrder {
  readonly folder: ApiFolder
  /** A worktree whose repository stands above it. */
  readonly nested: boolean
}

/** The folder used last on top. Those of one repository stay together: its main checkout first, then its worktrees. */
function foldersInOrder(world: PaletteWorld): readonly FolderInOrder[] {
  const used = new Map(world.folders.map((folder) => [folder, folderUsedAt(world, folder)]))
  const newest = (folders: readonly ApiFolder[]): number => Math.max(...folders.map((folder) => used.get(folder)!))
  const byRepo = Map.groupBy(world.folders, (folder) => folder.repoRoot || folder.path)

  return [...byRepo.values()]
    .sort((a, b) => newest(b) - newest(a))
    .flatMap((folders) => {
      const sorted = [...folders].sort((a, b) => Number(a.isWorktree ?? false) - Number(b.isWorktree ?? false) || used.get(b)! - used.get(a)!)

      return sorted.map((folder, i) => ({ folder, nested: i > 0 && !sorted[0]!.isWorktree }))
    })
}

const babaRow = (baba: ApiBabaSummary): PaletteRow => ({ kind: "baba", key: `baba:${baba.babaId}`, baba })
const firmwareRow = (entry: SkillEntry, into: string): PaletteRow => ({ kind: "firmware", key: `new:${into}:${entry.skill}`, entry, into })
const vossRow: PaletteRow = { kind: "voss", key: "voss" }

function folderRow(world: PaletteWorld, folder: ApiFolder): PaletteRow {
  const babas = babasOf(world, folder.path)

  return { kind: "folder", key: `folder:${folder.path}`, folder, babas: babas.length, running: babas.filter((baba) => isRunning(world, baba)).length }
}

const cut = (rows: readonly PaletteRow[], at: number): Pick<PaletteGroup, "rows" | "more"> =>
  // One row left out would only be replaced by the line that says so.
  rows.length <= at + 1 ? { rows } : { rows: rows.slice(0, at), more: rows.length - at }

/** The repository of the folder at a path, when it is in one. */
const repoOf = (world: PaletteWorld, path: string | null): string | undefined =>
  path ? folderAt([...world.folders, ...world.worktrees], path).repoRoot : undefined

/** What points at one folder and what can start there, then the other checkouts of its repository. */
function insideFolder(world: PaletteWorld, path: string, shown: number): readonly PaletteGroup[] {
  const babas = babasOf(world, path)
  const repo = repoOf(world, path)
  const isCheckout = (folder: ApiFolder): boolean => Boolean(repo && folder.repoRoot === repo && folder.path !== path)
  const waiting = cut(world.worktrees.filter(isCheckout).map((folder) => folderRow(world, folder)), shown)

  return [
    { key: "running", label: "Running", rows: babas.filter((baba) => isRunning(world, baba)).map(babaRow) },
    { key: "asleep", label: "Asleep", ...cut(babas.filter((baba) => !isRunning(world, baba)).map(babaRow), shown) },
    {
      key: "new",
      label: "New baba",
      rows: (world.firmware.get(path) ?? []).filter((entry) => entry.opensBabas).map((entry) => firmwareRow(entry, path)),
    },
    {
      key: "worktrees",
      label: "Worktrees",
      ...waiting,
      rows: [...foldersInOrder(world).filter(({ folder }) => isCheckout(folder)).map(({ folder }) => folderRow(world, folder)), ...waiting.rows],
    },
  ]
}

function aroundTheBaba(world: PaletteWorld, here: string): readonly PaletteGroup[] {
  const repo = repoOf(world, here)
  const others = foldersInOrder(world).filter(({ folder }) => folder.path !== here && !(repo && folder.repoRoot === repo))

  return [
    ...insideFolder(world, here, SHOWN),
    { key: "folders", label: "Other folders", rows: others.map(({ folder, nested }) => ({ ...folderRow(world, folder), depth: Number(nested) })) },
    { key: "voss", rows: [vossRow] },
  ]
}

function everyFolder(world: PaletteWorld): readonly PaletteGroup[] {
  return [
    {
      key: "folders",
      label: "Folders",
      rows: foldersInOrder(world).flatMap(({ folder, nested }) => [
        { ...folderRow(world, folder), depth: Number(nested) },
        ...babasOf(world, folder.path)
          .filter((baba) => isRunning(world, baba))
          .map((baba) => ({ ...babaRow(baba), depth: Number(nested) + 1 })),
      ]),
    },
    { key: "voss", rows: [vossRow] },
  ]
}

type Matches = (row: PaletteRow) => boolean

/** What a row is found by. */
function matcherFor(query: string, vossName: string): Matches {
  const typed = sequenceOf(query)
  const isAddress = query.includes("/")

  return (row) => {
    switch (row.kind) {
      case "baba":
        return typed([babaName(row.baba), babaAbout(row.baba), row.baba.skill, isAddress ? row.baba.address : ""].join(" "))
      case "firmware":
        return typed(row.entry.skill)
      case "folder": {
        const { folder } = row

        // The short path only: the person's own folder begins the long path of nearly every other.
        return typed(`${folderLabel(folder)} ${folder.name} ${folder.branch ?? ""} ${folder.displayPath}`)
      }
      case "voss":
        return typed(vossName)
      default:
        return true
    }
  }
}

/** Everything that matches, in every folder: the one this tab is about first, then the worktrees of its repository, then the rest. */
function foundEverywhere(world: PaletteWorld, matches: Matches): readonly PaletteGroup[] {
  const own = world.here ? folderAt(world.folders, world.here) : undefined
  const isSibling = (folder: ApiFolder): boolean => Boolean(own?.repoRoot && folder.repoRoot === own.repoRoot)
  const others = foldersInOrder(world)
    .map(({ folder }) => folder)
    .filter((folder) => folder.path !== own?.path)

  /** Running before asleep, then its firmware. In the tab's own folder, a skill without firmware to run leads to its page. */
  const held = ({ path }: ApiFolder): readonly PaletteRow[] => {
    const babas = babasOf(world, path)
    const entries = world.firmware.get(path) ?? []

    return [
      ...[...babas.filter((baba) => isRunning(world, baba)), ...babas.filter((baba) => !isRunning(world, baba))].map(babaRow),
      ...entries.filter((entry) => entry.opensBabas || path === own?.path).map((entry) => firmwareRow(entry, path)),
    ]
  }
  const elsewhere = (folder: ApiFolder): readonly PaletteRow[] => [
    folderRow(world, folder),
    ...held(folder).map((row) => ({ ...row, from: folderLabel(folder) })),
  ]
  const waiting = (sibling: boolean): readonly PaletteRow[] =>
    world.worktrees.filter((folder) => isSibling(folder) === sibling).map((folder) => folderRow(world, folder))

  const groups: readonly PaletteGroup[] = [
    { key: "own", ...(own ? { label: folderLabel(own) } : {}), rows: own ? [...held(own), folderRow(world, own)] : [] },
    { key: "worktrees", label: "Worktrees", rows: own ? [...others.filter(isSibling).flatMap(elsewhere), ...waiting(true)] : [] },
    {
      key: "folders",
      label: own ? "Other folders" : "Folders",
      rows: [...others.filter((folder) => !isSibling(folder)).flatMap(elsewhere), ...waiting(false)],
    },
    { key: "voss", rows: [vossRow] },
  ]

  return groups.map((group) => ({ ...group, rows: group.rows.filter(matches) }))
}

/** What a typed path offers: the folder it leads to with what it holds, or a baba from the file, and the folders whose path begins like that. */
function atPath(world: PaletteWorld, level: Level, query: string, place: ApiPlaceResponse | null): readonly PaletteGroup[] {
  const typed = query.trim().toLowerCase()
  const into = folderForFile(world, level)
  const folder = place?.kind === "folder" ? folderAt([...world.folders, ...world.worktrees, place], place.path) : null
  const begins = world.folders.filter(
    ({ path, displayPath }) => path !== folder?.path && [path, displayPath].some((text) => text.toLowerCase().startsWith(typed)),
  )
  const file: readonly PaletteRow[] =
    place?.kind === "firmware" && into
      ? [{ kind: "file", key: `file:${place.path}`, place, into, from: folderLabel(folderAt([...world.folders, ...world.worktrees], into)) }]
      : []

  return [
    { key: "place", rows: folder ? [folderRow(world, folder)] : file },
    ...(folder ? insideFolder(world, folder.path, SHOWN).filter((group) => group.key !== "worktrees") : []),
    { key: "folders", label: "Folders", rows: begins.map((other) => folderRow(world, other)) },
  ]
}

/** What the palette lists. No group is empty. `place` is what the typed path leads to, once the voss answered. */
export function paletteGroups(world: PaletteWorld, level: Level, query: string, place: ApiPlaceResponse | null = null): readonly PaletteGroup[] {
  const typed = query.trim()
  let groups: readonly PaletteGroup[]
  if (isPathQuery(typed)) {
    groups = atPath(world, level, typed, place)
  } else if (level.kind === "folder") {
    const matches = matcherFor(typed, world.vossName)
    groups = insideFolder(world, level.path, Infinity).map((group) => ({ ...group, rows: group.rows.filter(matches) }))
  } else if (typed) {
    groups = foundEverywhere(world, matcherFor(typed, world.vossName))
  } else {
    groups = level.kind === "around" && world.here ? aroundTheBaba(world, world.here) : everyFolder(world)
  }

  return groups.filter((group) => group.rows.length > 0)
}

export const rowsOf = (groups: readonly PaletteGroup[]): readonly PaletteRow[] => groups.flatMap((group) => group.rows)

/**
 * The row selected before the person moves. Among the babas of a folder it is the one seen before the one in view, so that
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
