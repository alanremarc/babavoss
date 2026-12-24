// The palette's rules: which rows its four sections hold, in which order, and which row is selected first

import type { SessionSummary, SkillSummary, WorkdirInfo } from "../contracts/index.ts"
import { previousSessionId } from "./recents.ts"

export type PaletteSectionId = "active" | "idle" | "worktrees" | "search"

export type PaletteRow =
  | {
      readonly kind: "session"
      readonly key: string
      readonly session: SessionSummary
      readonly isCurrent: boolean
      /** Name of the session's workdir, when it is not the palette's own. */
      readonly from?: string
    }
  /** Creates a session of the skill in `workdir`. */
  | { readonly kind: "skill"; readonly key: string; readonly skill: SkillSummary; readonly workdir?: string }
  /** Moves the palette to the workdir. */
  | { readonly kind: "workdir"; readonly key: string; readonly workdir: WorkdirInfo; readonly activeSessions: number }

export interface PaletteSection {
  readonly id: PaletteSectionId
  readonly label: string
  readonly rows: readonly PaletteRow[]
  /** Rows left out. Typing finds them. */
  readonly more: number
}

export interface PaletteInput {
  readonly sessions: readonly SessionSummary[]
  readonly skills: readonly SkillSummary[]
  readonly workdirs: readonly WorkdirInfo[]
  /** The other worktrees of the workdirs' repositories. */
  readonly worktrees: readonly WorkdirInfo[]
  /** Path of the workdir the palette is at. Without one, sessions of every workdir are listed. */
  readonly workdir?: string
  /** The person moved to `workdir` inside the palette, so only its own sessions belong there. */
  readonly moved?: boolean
  /** The session in view. */
  readonly currentId?: string
  /** Session ids, the newest first. */
  readonly recent: readonly string[]
  readonly query: string
  /** What the daemon's full-text search found for `query`. */
  readonly matches?: readonly SessionSummary[]
}

export interface Palette {
  /** Without empty sections. */
  readonly sections: readonly PaletteSection[]
  /** Key of the row that is selected before anyone moves. */
  readonly selectedKey: string | null
}

/** Without a query, longer lists are cut here. */
const SHOWN = 6

type Matcher = (...texts: readonly (string | undefined)[]) => boolean

/** Matches when every typed word occurs somewhere in the texts. */
function matcherOf(query: string): Matcher {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)

  return (...texts) => {
    const text = texts.filter(Boolean).join(" ").toLowerCase()

    return words.every((word) => text.includes(word))
  }
}

const startsWith = (name: string, query: string): boolean => name.toLowerCase().startsWith(query.toLowerCase())

/** While typing, a name that begins like the query comes before any other match. */
function sessionSorter(recent: readonly string[], currentId: string | undefined, query: string) {
  const rankOf = (session: SessionSummary): number => {
    if (session.sessionId === currentId) return -1
    const at = recent.indexOf(session.sessionId)

    return at === -1 ? recent.length : at
  }

  return (a: SessionSummary, b: SessionSummary): number =>
    (query ? Number(startsWith(b.name, query)) - Number(startsWith(a.name, query)) : 0) ||
    rankOf(a) - rankOf(b) || (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
}

const byMainThenBranch = (a: WorkdirInfo, b: WorkdirInfo): number =>
  Number(a.isWorktree ?? false) - Number(b.isWorktree ?? false) ||
  (a.branch ?? a.name).localeCompare(b.branch ?? b.name)

/** A path typed in full that is no known workdir yet. */
function typedWorkdir(query: string, known: readonly WorkdirInfo[]): readonly WorkdirInfo[] {
  if (!query.startsWith("/")) return []
  const path = query.replace(/\/+$/, "")
  const name = path.slice(path.lastIndexOf("/") + 1)

  return name && !known.some((workdir) => workdir.path === path) ? [{ path, name, displayPath: path }] : []
}

export function buildPalette(input: PaletteInput): Palette {
  const { sessions, workdir, currentId, recent } = input
  const query = input.query.trim()
  const matches = matcherOf(query)
  const known = [...new Map([...input.worktrees, ...input.workdirs].map((info) => [info.path, info])).values()]
  const here = known.find((info) => info.path === workdir)
  const previousId = previousSessionId(recent, currentId, new Set(sessions.map((session) => session.sessionId)))

  // The previous session is listed from any workdir, so that the toggle works between two of them.
  const isHere = (session: SessionSummary): boolean =>
    !workdir || !session.workdir || session.workdir === workdir || (!query && !input.moved && session.sessionId === previousId)
  const matchesSession = (session: SessionSummary): boolean => matches(session.name, session.title, session.skill)
  const sorter = sessionSorter(recent, currentId, query)
  const listed = sessions.filter((session) => isHere(session) && matchesSession(session)).sort(sorter)
  const elsewhere = query ? sessions.filter((session) => !isHere(session) && matchesSession(session)).sort(sorter) : []

  const nameOf = (path: string): string =>
    known.find((info) => info.path === path)?.name ?? path.slice(path.lastIndexOf("/") + 1)
  const sessionRow = (session: SessionSummary): PaletteRow => ({
    kind: "session",
    key: `session:${session.sessionId}`,
    session,
    isCurrent: session.sessionId === currentId,
    ...(session.workdir && session.workdir !== workdir ? { from: nameOf(session.workdir) } : {}),
  })
  const skillRow = (skill: SkillSummary): PaletteRow => ({
    kind: "skill",
    key: `skill:${skill.name}`,
    skill,
    ...(workdir ? { workdir } : {}),
  })
  const workdirRow = (info: WorkdirInfo): PaletteRow => ({
    kind: "workdir",
    key: `workdir:${info.path}`,
    workdir: info,
    activeSessions: sessions.filter((session) => session.status === "active" && session.workdir === info.path).length,
  })
  /** A list cut to a few rows. One row too many is shown: the line that counts it would be as tall. */
  const cut = (rows: readonly PaletteRow[]): Pick<PaletteSection, "rows" | "more"> =>
    query || rows.length <= SHOWN + 1 ? { rows, more: 0 } : { rows: rows.slice(0, SHOWN), more: rows.length - SHOWN }

  // 1. Active sessions in the workdir
  const active = listed.filter((session) => session.status === "active")

  // 2. Sessions without a VM, then the skills to start new ones from
  const idle = cut(listed.filter((session) => session.status !== "active").map(sessionRow))
  const skills = input.skills.filter((skill) => matches(skill.name, skill.description)).map(skillRow)

  // 3. Worktrees by repository, the workdir's own first. Without a query, only that one when there is one.
  const repos = Map.groupBy(
    known.filter((info) => info.repoRoot && !info.missing),
    (info) => info.repoRoot ?? "",
  )
  const siblings = [...repos]
    .filter(([root, infos]) => infos.length > 1 && (query || !here?.repoRoot || root === here.repoRoot))
    .sort(([a], [b]) => Number(b === here?.repoRoot) - Number(a === here?.repoRoot) || a.localeCompare(b))
    .flatMap(([, infos]) => infos.sort(byMainThenBranch))
    .filter((info) => info.path !== workdir)
  const inSiblings = new Set(siblings.map((info) => info.path))
  const matchesWorkdir = (info: WorkdirInfo): boolean => matches(info.name, info.branch, info.displayPath)

  // 4. Matches in other workdirs, and the other workdirs themselves
  const shown = new Set(listed.map((session) => session.sessionId))
  const found = new Map(
    [...elsewhere, ...(query ? (input.matches ?? []) : [])]
      .filter((session) => !shown.has(session.sessionId))
      .map((session) => [session.sessionId, session]),
  )
  const others = input.workdirs.filter((info) => info.path !== workdir && !inSiblings.has(info.path) && !info.missing)

  const sections: readonly PaletteSection[] = [
    { id: "active", label: "Active", rows: active.map(sessionRow), more: 0 },
    { id: "idle", label: "Idle sessions and skills", rows: [...idle.rows, ...skills], more: idle.more },
    { id: "worktrees", label: "Worktrees", ...cut(siblings.filter(matchesWorkdir).map(workdirRow)) },
    {
      id: "search",
      label: query ? "Matches everywhere" : "Other workdirs",
      ...cut([
        ...[...found.values()].map(sessionRow),
        ...[...others.filter(matchesWorkdir), ...typedWorkdir(query, known)].map(workdirRow),
      ]),
    },
  ]
  const filled = sections.filter((section) => section.rows.length > 0)

  return { sections: filled, selectedKey: firstSelected(filled, query, previousId) }
}

const nameOfRow = (row: PaletteRow): string =>
  row.kind === "session" ? row.session.name : row.kind === "skill" ? row.skill.name : row.workdir.name

/** While typing, the first name that begins like the query, else the first match. Before that, the previous session. */
function firstSelected(
  sections: readonly PaletteSection[],
  query: string,
  previousId: string | undefined,
): string | null {
  const rows = selectableRows(sections)
  const best = query
    ? rows.find((row) => startsWith(nameOfRow(row), query))
    : (rows.find((row) => row.key === `session:${previousId}`) ??
      rows.find((row) => row.kind === "session" && !row.isCurrent))

  // Alone, the session in view is the first row and stays selected: the toggle must never create a session by accident.
  return (best ?? rows[0])?.key ?? null
}

/** A skill whose program cannot load is listed with the reason, but cannot be chosen. */
export function isSelectable(row: PaletteRow): boolean {
  return row.kind !== "skill" || !row.skill.broken
}

export function selectableRows(sections: readonly PaletteSection[]): readonly PaletteRow[] {
  return sections.flatMap((section) => section.rows).filter(isSelectable)
}

/** The row an arrow key leads to, around the ends. */
export function stepRow(rows: readonly PaletteRow[], selectedKey: string | null, step: 1 | -1): string | null {
  const at = rows.findIndex((row) => row.key === selectedKey)
  const next = at === -1 ? (step === 1 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length

  return rows[next]?.key ?? null
}
