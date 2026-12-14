// Who is acting on each tab, as a pure function of the calls heard: a face shows on the tab a call landed in, holds while its
// actor keeps acting there, and fades once they stop. One call alone says little, so its face is gone within a second. A
// second call there soon after says its actor is at work: from then on the face holds longer than an agent takes between two
// calls, each call only extends it, and a member at work shows one still face, never a blink. At most two faces on a tab, and
// a face that holds is never put out by another: a third actor shows once one of the two has stopped. The person's own
// actions and refused calls show none. Nothing here is kept: presence lives in the page.
import { isPerson } from "../../core/session.ts"
import { who } from "../src/members.ts"

/** How long a face fades in, to its peak. */
export const FADE_IN = 120
/** How long a face holds after a call that stands alone, before it fades. */
export const HOLD = 600
/** How long it holds after the last call of an actor at work there: longer than an agent takes between two calls. */
export const HOLD_AT_WORK = 5000
/** How soon a call must follow the actor's last one there to say they are at work. */
export const AT_WORK_WITHIN = 10000
/** How long a face fades out. */
export const FADE_OUT = 380
/** How opaque a face is at its peak. */
export const PEAK = 0.75
/** How many faces a tab shows at once. */
export const AT_ONCE = 2

/** One actor on one tab: its place there (0 first, 1 beside it), its last call there and how long its face holds after it. */
export type Seen = { name: string; place: number; last: number; hold: number }
/** The faces on each tab, by tab key, each in its place. */
export type Presence = Readonly<Record<string, readonly Seen[]>>
/** A call as the page hears it, with the tab it landed in. */
export type Heard = { tab: string; actor: string; refused?: string }
/** A face as the rail draws it: fading once its hold is over, gone at `gone`. */
export type Shown = { name: string; place: number; fading: boolean; gone: number }

const fadesAt = (seen: Seen) => seen.last + seen.hold
const goneAt = (seen: Seen) => fadesAt(seen) + FADE_OUT
// An actor is remembered past its face, for as long as its next call would say it is at work.
const forgottenAt = (seen: Seen) => seen.last + AT_WORK_WITHIN

/** The actors still remembered on each tab at `now`, drawn or lately gone; a tab with none is left out. */
export function prune(presence: Presence, now: number): Presence {
  const out: Record<string, readonly Seen[]> = {}

  for (const [tab, seen] of Object.entries(presence)) {
    const live = seen.filter((it) => forgottenAt(it) > now)

    if (live.length) out[tab] = live
  }

  return out
}

/** The presence once a call is heard at `now`: its actor's face shows on the tab, or the face already drawn there holds longer. */
export function heard(presence: Presence, call: Heard, now: number): Presence {
  if (call.refused !== undefined || isPerson(call.actor)) return presence

  const name = who(call.actor)
  const live = prune(presence, now)
  const before = live[call.tab] ?? []
  const drawn = before.filter((it) => goneAt(it) > now)
  const was = before.find((it) => it.name === name)

  // Each face keeps its place on the tab: one already drawn holds longer where it is, and a newcomer takes the first free place
  // or the place of a face already fading, so no face moves when another comes or goes. With both places held the newcomer
  // waits: putting out a face whose actor still acts would change the pair with every call.
  if (was && drawn.includes(was)) return { ...live, [call.tab]: before.map((it) => (it === was ? { ...it, last: now, hold: HOLD_AT_WORK } : it)) }

  const free = Array.from({ length: AT_ONCE }, (_, place) => place).find((place) => !drawn.some((it) => it.place === place))
  const stopped = free === undefined ? drawn.filter((it) => fadesAt(it) <= now).sort((a, b) => a.last - b.last)[0] : undefined
  const place = free ?? stopped?.place

  if (place === undefined) return live

  // Heard here lately, though its face is gone: its actor is at work, and this face holds.
  return { ...live, [call.tab]: [...before.filter((it) => it !== stopped && it !== was), { name, place, last: now, hold: was ? HOLD_AT_WORK : HOLD }] }
}

/** The faces a tab shows at `now`, each in its place. */
export const faces = (presence: Presence, tab: string, now: number): Shown[] =>
  (presence[tab] ?? []).filter((it) => goneAt(it) > now).map((it) => ({ name: it.name, place: it.place, fading: fadesAt(it) <= now, gone: goneAt(it) }))

/** When the next face starts to fade or is gone, so the page draws again then; undefined while no face is drawn. */
export function nextChange(presence: Presence, now: number): number | undefined {
  const times = Object.values(presence)
    .flat()
    .flatMap((it) => [fadesAt(it), goneAt(it)])
    .filter((t) => t > now)

  return times.length ? Math.min(...times) : undefined
}
