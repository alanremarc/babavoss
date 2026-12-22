// Pure rules of a baba as Studio lists it: its name, the order, its last change in words, and finding one by typing

import type { ApiBabaSummary, AuditActor, BabaChange } from "../sdk/contracts/index.ts"

/** The program's title, without the skill's own name in front of it. */
function plainTitle(baba: ApiBabaSummary): string {
  const raw = baba.title?.trim() ?? ""
  const escaped = baba.skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

  return raw.replace(new RegExp(`^${escaped}\\s*[:·—-]\\s*`, "i"), "").trim() || raw
}

/** What the baba is called while it has no name yet. */
export function unnamedLabel(baba: ApiBabaSummary): string {
  return plainTitle(baba) || baba.skill
}

/** What the baba is about now, as its face says it beside the pill: its program's title, or its skill until it has one. */
export function babaAbout(baba: ApiBabaSummary): string {
  return unnamedLabel(baba)
}

export function babaName(baba: ApiBabaSummary): string {
  return baba.name?.trim() || unnamedLabel(baba)
}

/** What the baba is about now, beside its name: its program's title, or its skill until it has one. */
export function babaSubject(baba: ApiBabaSummary): string | null {
  const subject = unnamedLabel(baba)

  return subject.toLowerCase() === babaName(baba).toLowerCase() ? null : subject
}

/** Who and what in one line. */
export function babaLabel(baba: ApiBabaSummary): string {
  return [babaName(baba), babaSubject(baba)].filter(Boolean).join(" · ")
}

export function isAwake(baba: ApiBabaSummary): boolean {
  return baba.runtime !== "closed"
}

/** Still open for the person: awake, or asleep only because the voss restarted. */
export function isOpen(baba: ApiBabaSummary): boolean {
  return isAwake(baba) || Boolean(baba.open)
}

/** When the baba changed last. One that never changed, or whose host does not say, counts from when it was last touched. */
export function changedAt(baba: ApiBabaSummary): string {
  return baba.change?.at ?? baba.updatedAt
}

/** The babas worth listing, newest change first. */
export function listBabas(babas: readonly ApiBabaSummary[], opening: ReadonlySet<string> = new Set()): readonly ApiBabaSummary[] {
  return babas
    .filter((baba) => isOpen(baba) || baba.hasSave || opening.has(baba.babaId))
    .sort((a, b) => Date.parse(changedAt(b)) - Date.parse(changedAt(a)) || a.babaId.localeCompare(b.babaId))
}

export const ACTOR_NAME: Readonly<Record<AuditActor, string>> = {
  person: "You",
  agent: "An agent",
  system: "The baba",
}

/** An action's name as words: `set_finding-status` and `setFindingStatus` both read "set finding status". */
export function readableAction(action: string): string {
  return action
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-\s]+/g, " ")
    .trim()
    .toLowerCase()
}

const PAST_WITHOUT_ED = new Set(
  "began brought built chose cut did drew found gave got held hid kept left let lost made met moved paid put ran read said sent set shut split took undid went woke won wrote".split(" "),
)

function startsWithPastVerb(text: string): boolean {
  const first = /^[A-Za-z]+(?=\s|$)/.exec(text)?.[0].toLowerCase() ?? ""

  return PAST_WITHOUT_ED.has(first) || (/[a-z]{2}ed$/.test(first) && !/(need|feed|seed|speed|embed)$/.test(first))
}

/**
 * Who changed the baba and how: "You kept piece #4". A summary that does not start with what was done, or an action
 * without a summary, follows a colon instead of being bent into a sentence.
 */
export function changeSentence(change: BabaChange): string {
  const who = ACTOR_NAME[change.by]
  const summary = change.summary?.trim().replace(/\s+/g, " ")
  if (!summary) {
    return `${who}: ${readableAction(change.action)}`
  }

  return startsWithPastVerb(summary) ? `${who} ${summary[0]!.toLowerCase()}${summary.slice(1)}` : `${who}: ${summary}`
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function timeAgo(iso: string, now = Date.now()): string {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) {
    return ""
  }
  const past = now - at
  if (past < MINUTE) {
    return "now"
  }
  if (past < HOUR) {
    return `${Math.floor(past / MINUTE)} min ago`
  }
  if (past < DAY) {
    return `${Math.floor(past / HOUR)} h ago`
  }
  if (past < 7 * DAY) {
    return `${Math.floor(past / DAY)} d ago`
  }
  const date = new Date(at)
  const sameYear = date.getFullYear() === new Date(now).getFullYear()

  return date.toLocaleDateString("en", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })
}

/** Keeps the babas whose row shows every word of the query. */
export function filterBabas(babas: readonly ApiBabaSummary[], query: string): readonly ApiBabaSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return babas
  }

  return babas.filter((baba) => {
    const text = `${babaLabel(baba)} ${baba.skill} ${baba.babaId} ${baba.change ? changeSentence(baba.change) : ""}`.toLowerCase()

    return words.every((word) => text.includes(word))
  })
}
