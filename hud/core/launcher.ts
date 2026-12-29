// The launcher's rules: what home lists of a place, what a search finds, and which row is selected first

import type { SessionSummary, SkillSummary } from "../contracts/index.ts"
import { ANYWHERE } from "./places.ts"
import type { Place } from "./places.ts"
import { previousSessionId } from "./recents.ts"
import { byProgramThenAge, labelOf, openIds } from "./sessions.ts"

export type LauncherRow =
  | { readonly kind: "session"; readonly key: string; readonly session: SessionSummary; readonly place: Place }
  /** Starts a session of the program in the place. */
  | { readonly kind: "start"; readonly key: string; readonly skill: SkillSummary; readonly place: Place }
  /** Shows the place. */
  | { readonly kind: "place"; readonly key: string; readonly place: Place }

export interface LauncherGroup {
  readonly id: "back" | "sessions" | "start" | "others" | "closed" | "places"
  /** Empty for the group that needs none. */
  readonly label: string
  readonly rows: readonly LauncherRow[]
}

export interface Launcher {
  /** Without empty groups. */
  readonly groups: readonly LauncherGroup[]
  /** Key of the row that is selected before anyone moves. */
  readonly selectedKey: string | null
}

export type SkillsIn = ReadonlyMap<string, readonly SkillSummary[]>

export interface LauncherInput {
  readonly places: readonly Place[]
  readonly sessions: readonly SessionSummary[]
  /** Programs by the key of a place, as far as they were looked up. */
  readonly skillsIn: SkillsIn
  readonly place: Place | undefined
  /** The session in view. */
  readonly currentId?: string | undefined
  /** Session ids, the last used first. */
  readonly recent: readonly string[]
  readonly query: string
  /** Lists the closed sessions of the place too. */
  readonly showsClosed?: boolean
  /** What the daemon's full-text search found for `query`. */
  readonly matches?: readonly SessionSummary[]
}

/** A search lists no more programs and places than this. Another letter finds the rest. */
const MAX_FOUND = 8

const wordsOf = (query: string): readonly string[] => query.toLowerCase().split(/\s+/).filter(Boolean)
const textOf = (...parts: readonly (string | undefined)[]): string => parts.filter(Boolean).join(" ").toLowerCase()
const hasAll = (text: string, words: readonly string[]): boolean => words.every((word) => text.includes(word))

const sessionRow = (session: SessionSummary, place: Place): LauncherRow => ({
  kind: "session",
  key: `session:${session.sessionId}`,
  session,
  place,
})
const startRow = (skill: SkillSummary, place: Place): LauncherRow => ({
  kind: "start",
  key: `start:${place.key}:${skill.name}`,
  skill,
  place,
})

const isAt = (session: SessionSummary, place: Place): boolean => (session.workdir ?? ANYWHERE) === place.key

/** The open sessions of a place. */
export function sessionsAt(sessions: readonly SessionSummary[], place: Place): readonly SessionSummary[] {
  return sessions.filter((session) => !session.closed && isAt(session, place)).sort(byProgramThenAge)
}

/** The closed sessions of a place, the last changed first. */
export function closedAt(sessions: readonly SessionSummary[], place: Place): readonly SessionSummary[] {
  return sessions
    .filter((session) => session.closed && isAt(session, place))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

export interface Programs {
  /** Those in use in the place, and its own ones. */
  readonly near: readonly SkillSummary[]
  readonly others: readonly SkillSummary[]
}

/** Every program of a place, whether or not it has sessions there. A place whose directory is gone can start none. */
export function programsAt(place: Place, sessions: readonly SessionSummary[], skillsIn: SkillsIn): Programs {
  const skills = place.isMissing ? [] : (skillsIn.get(place.key) ?? [])
  const used = new Set(sessionsAt(sessions, place).map((session) => session.skill))
  const isNear = (skill: SkillSummary): boolean => skill.local || used.has(skill.name)

  return { near: skills.filter(isNear), others: skills.filter((skill) => !isNear(skill)) }
}

export function buildLauncher(input: LauncherInput): Launcher {
  const query = input.query.trim()
  const groups = (query ? searchGroups(input, wordsOf(query)) : placeGroups(input)).filter(
    (group) => group.rows.length > 0
  )

  return { groups, selectedKey: firstSelected(groups, input, query) }
}

function placeGroups({
  places,
  sessions,
  skillsIn,
  place,
  currentId,
  recent,
  showsClosed,
}: LauncherInput): readonly LauncherGroup[] {
  if (!place) return []
  const here = sessionsAt(sessions, place)
  const { near, others } = programsAt(place, sessions, skillsIn)

  // The way back is in the list of its own place. From another one it stands above, and only while the person is where they came from.
  const current = sessions.find((session) => session.sessionId === currentId)
  const isHome = !current || (current.workdir ?? ANYWHERE) === place.key
  const previous = isHome ? previousOf(sessions, recent, currentId) : undefined
  const from = places.find((candidate) => candidate.key === (previous?.workdir ?? ANYWHERE))
  const back = previous && from && from.key !== place.key ? [sessionRow(previous, from)] : []

  return [
    { id: "back", label: "Back to", rows: back },
    { id: "sessions", label: back.length > 0 ? "Here" : "", rows: here.map((session) => sessionRow(session, place)) },
    { id: "start", label: "Start", rows: near.map((skill) => startRow(skill, place)) },
    {
      id: "others",
      label: near.length > 0 ? "More programs" : "Start",
      rows: others.map((skill) => startRow(skill, place)),
    },
    {
      id: "closed",
      label: "Closed",
      rows: showsClosed ? closedAt(sessions, place).map((session) => sessionRow(session, place)) : [],
    },
  ]
}

function searchGroups(input: LauncherInput, words: readonly string[]): readonly LauncherGroup[] {
  const { places, sessions, skillsIn } = input
  const placeAt = new Map(places.map((place) => [place.key, place]))
  /** How many of the words begin one of the names, which is what people mean first. */
  const score = (...names: readonly (string | undefined)[]): number => {
    const parts = textOf(...names).split(/[\s/]+/)

    return words.filter((word) => parts.some((part) => part.startsWith(word))).length
  }
  const best = <T>(items: readonly T[], scoreOf: (item: T) => number): readonly T[] =>
    items
      .map((item) => [scoreOf(item), item] as const)
      .sort(([a], [b]) => b - a)
      .map(([, item]) => item)

  const rows = [...sessions].sort(byProgramThenAge).flatMap((session) => {
    const place = placeAt.get(session.workdir ?? ANYWHERE)

    return place ? [sessionRow(session, place)] : []
  })
  const named = rows.filter(
    (row) =>
      row.kind === "session" &&
      hasAll(textOf(row.place.name, row.place.branch, row.session.skill, row.session.name, row.session.title), words)
  )
  const found = best(named, (row) =>
    row.kind === "session"
      ? score(row.place.name, row.place.branch, row.session.skill, row.session.name, labelOf(row.session))
      : 0
  )
  const foundKeys = new Set(found.map((row) => row.key))
  const matchedKeys = new Set((input.matches ?? []).map((match) => `session:${match.sessionId}`))
  const inState = [...matchedKeys].flatMap((key) => (foundKeys.has(key) ? [] : rows.filter((row) => row.key === key)))

  const matched = [...found, ...inState]
  const isClosed = (row: LauncherRow): boolean => row.kind === "session" && row.session.closed === true

  // A program is offered where the person is, and in the places the words name: a repository means its main checkout.
  const isNamed = (place: Place): boolean =>
    words.some((word) => (place.branch && place.isLinked ? place.branch : place.name).toLowerCase().includes(word))
  const starts = places
    .filter((place) => place.key === input.place?.key || isNamed(place))
    .flatMap((place) => {
      const { near, others } = programsAt(place, sessions, skillsIn)

      return [...near, ...others].map((skill) => ({ place, skill }))
    })
    .filter(({ place, skill }) => !skill.broken && hasAll(textOf(place.name, place.branch, skill.name), words))
  const foundPlaces = places.filter((place) =>
    hasAll(textOf(place.name, place.branch, place.displayPath, place.key), words)
  )

  return [
    { id: "sessions", label: "", rows: matched.filter((row) => !isClosed(row)) },
    {
      id: "start",
      label: "Start",
      rows: best(starts, ({ place, skill }) => score(place.name, place.branch, skill.name))
        .slice(0, MAX_FOUND)
        .map(({ place, skill }) => startRow(skill, place)),
    },
    { id: "closed", label: "Closed", rows: matched.filter(isClosed) },
    {
      id: "places",
      label: "Places",
      rows: best(foundPlaces, (place) => score(place.name, place.branch))
        .slice(0, MAX_FOUND)
        .map((place) => ({ kind: "place", key: `place:${place.key}`, place })),
    },
  ]
}

function previousOf(
  sessions: readonly SessionSummary[],
  recent: readonly string[],
  currentId: string | undefined
): SessionSummary | undefined {
  const id = previousSessionId(recent, currentId, openIds(sessions))

  return sessions.find((session) => session.sessionId === id)
}

/** The previous session, so that the home key and Enter toggle between two. While typing, the first match. */
function firstSelected(groups: readonly LauncherGroup[], input: LauncherInput, query: string): string | null {
  const rows = selectableRows(groups)
  const previous = previousOf(input.sessions, input.recent, input.currentId)
  const first = query
    ? undefined
    : (rows.find((row) => row.kind === "session" && row.session.sessionId === previous?.sessionId) ??
      rows.find((row) => row.kind === "session" && !row.session.closed && row.session.sessionId !== input.currentId))

  // Alone, the session in view is the first row and stays selected: the toggle must never start one by accident.
  return (first ?? rows[0])?.key ?? null
}

/** A program that cannot load is listed with the reason, but cannot be chosen. */
export function isSelectable(row: LauncherRow): boolean {
  return row.kind !== "start" || !row.skill.broken
}

export function selectableRows(groups: readonly LauncherGroup[]): readonly LauncherRow[] {
  return groups.flatMap((group) => group.rows).filter(isSelectable)
}

/** The row an arrow key leads to, around the ends. */
export function stepRow(rows: readonly LauncherRow[], selectedKey: string | null, step: 1 | -1): string | null {
  const at = rows.findIndex((row) => row.key === selectedKey)
  const next = at === -1 ? (step === 1 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length

  return rows[next]?.key ?? null
}

/** The absolute path someone typed to open a directory no session has worked in, or null. */
export function typedPath(query: string, places: readonly Place[]): string | null {
  const path = query.trim().replace(/\/+$/, "")

  return path.startsWith("/") && !places.some((place) => place.key === path) ? path : null
}
