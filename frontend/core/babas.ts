// A baba as Studio lists it: its name, its status and last change in words, and the order

import type { ApiBabaSummary, AuditActor, BabaChange } from "../../sdk/contracts/index.ts"

/** The program's title, without the skill's own name in front of it. */
function plainTitle(baba: ApiBabaSummary): string {
  const raw = baba.title?.trim() ?? ""
  const escaped = baba.skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

  return raw.replace(new RegExp(`^${escaped}\\s*[:·—-]\\s*`, "i"), "").trim() || raw
}

/** What the baba is about now: its program's title, or its skill until it has one. It stands in for a missing name. */
export function babaAbout(baba: ApiBabaSummary): string {
  return plainTitle(baba) || baba.skill
}

export function babaName(baba: ApiBabaSummary): string {
  return baba.name?.trim() || babaAbout(baba)
}

/** What the baba is about, beside its name. Null where the name says it already. */
export function babaSubject(baba: ApiBabaSummary): string | null {
  const subject = babaAbout(baba)

  return subject.toLowerCase() === babaName(baba).toLowerCase() ? null : subject
}

export function isAwake(baba: ApiBabaSummary): boolean {
  return baba.status !== "asleep"
}

/** Still open for the person: awake, or asleep only because the voss restarted. */
export function isOpen(baba: ApiBabaSummary): boolean {
  return isAwake(baba) || Boolean(baba.open)
}

/** When the baba changed last. One that never changed counts from when it was last touched. */
export function changedAt(baba: ApiBabaSummary): string {
  return baba.change?.at ?? baba.updatedAt
}

/** Newest change first. */
const byChange = (a: ApiBabaSummary, b: ApiBabaSummary): number =>
  Date.parse(changedAt(b)) - Date.parse(changedAt(a)) || a.babaId.localeCompare(b.babaId)

/** The babas worth listing, newest change first. */
export function listBabas(babas: readonly ApiBabaSummary[], opening: ReadonlySet<string> = new Set()): readonly ApiBabaSummary[] {
  return babas.filter((baba) => isOpen(baba) || baba.saved || opening.has(baba.babaId)).sort(byChange)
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

/** The state of a baba in a word or two. */
export function statusOf(baba: ApiBabaSummary): string {
  return baba.runsElsewhere ? "Awake in another voss" : isAwake(baba) ? "Awake" : "Asleep"
}

/** What changed in a baba last, in words. */
export function changeOf(baba: ApiBabaSummary): string {
  return baba.change ? changeSentence(baba.change) : baba.gen === 0 ? "Nothing changed yet" : ""
}

/** Who a baba is in words, for whoever cannot see its pill or wants more than it shows. */
export function babaHint(baba: ApiBabaSummary): string {
  return [babaName(baba), `${baba.skill} · ${statusOf(baba)}`, changeOf(baba)].filter(Boolean).join("\n")
}
