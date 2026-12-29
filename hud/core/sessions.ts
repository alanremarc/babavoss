// What a list says of a session: its label, what keeps it from running, and whether someone changed it unseen

import type { SessionSummary, SkillSummary } from "../contracts/index.ts"

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

/** The title without the program's name, which always stands before it: "Order Scan: Acme" of `orderscan` is "Acme". */
function ownTitle(title: string, skill: string): string {
  if (plain(title) === plain(skill)) return ""
  const [first = "", ...rest] = title.split(/\s*[:–—|·]\s+|\s+-\s+/)
  if (rest.length === 0 || plain(first) !== plain(skill)) return title

  return title.slice(first.length).replace(/^[\s:–—|·-]+/, "")
}

/** What tells a session from the others of its program. Empty when nothing does. */
export function labelOf(session: SessionSummary): string {
  return ownTitle(session.title.trim(), session.skill) || (session.name === session.skill ? "" : session.name)
}

/** What a session is called where it stands beside its avatar. Never empty. */
export const titleOf = (session: SessionSummary): string => labelOf(session) || session.name

/** Why a session cannot be used, or null. `skills` are those of its place, once they are known. */
export function troubleOf(session: SessionSummary, skills: readonly SkillSummary[] | undefined): string | null {
  if (skills) {
    const skill = skills.find((candidate) => candidate.name === session.skill)
    if (!skill) return "Program missing"
    if (skill.broken) return "Program broken"
  }

  return session.status === "error" ? "Cannot run" : null
}

/** The gen this browser last showed of each session, by id. */
export type Seen = Readonly<Record<string, number>>

export const isUnseen = (session: SessionSummary, seen: Seen): boolean => session.gen > (seen[session.sessionId] ?? -1)

/** Marks sessions as shown at their gen. Gives back the same object when nothing changes. */
export function markSeen(seen: Seen, sessions: readonly SessionSummary[]): Seen {
  const news = sessions.filter((session) => isUnseen(session, seen))

  return news.length === 0
    ? seen
    : { ...seen, ...Object.fromEntries(news.map((session) => [session.sessionId, session.gen])) }
}

/** Without the sessions that are gone. */
export function pruneSeen(seen: Seen, sessions: readonly SessionSummary[]): Seen {
  const existing = new Set(sessions.map((session) => session.sessionId))
  const kept = Object.entries(seen).filter(([id]) => existing.has(id))

  return kept.length === Object.keys(seen).length ? seen : Object.fromEntries(kept)
}

export const openIds = (sessions: readonly SessionSummary[]): ReadonlySet<string> =>
  new Set(sessions.filter((session) => !session.closed).map((session) => session.sessionId))

/** By program, then the oldest first, so that a list stays as the person knows it. */
export const byProgramThenAge = (a: SessionSummary, b: SessionSummary): number =>
  a.skill.localeCompare(b.skill) ||
  Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
  a.sessionId.localeCompare(b.sessionId)

/** The session of a program that was last used in a place. */
export function lastUsed(sessions: readonly SessionSummary[], recent: readonly string[]): SessionSummary | undefined {
  const rankOf = (session: SessionSummary): number => {
    const at = recent.indexOf(session.sessionId)

    return at === -1 ? recent.length : at
  }

  return [...sessions].sort((a, b) => rankOf(a) - rankOf(b) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0]
}
