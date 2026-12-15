// A face that rises from the control an agent used, as a pure function of the call heard and the marks the shown page
// carries: where the tab a call landed in is the one shown, the page is visible, and a control in view is tied to the very
// action called, the face rises from that control and fades, instead of the face on the tab. Only what was given matches:
// the route, the handle and every argument, no more and no fewer, so a call with an input the caller chose, or a call no
// control surely offers, raises no face here and the tab's face shows. The controls are those the page carries once it has
// drawn what the call changed: a control the call took away raises none, and the face never lands on what took its place.
// Nothing here is kept: it lives in the page.
import type { Args, Json } from "../../core/surface/view.ts"
import { isPerson } from "../../core/session.ts"
import { readMark, type Acted } from "../../ui/act.ts"
import { who } from "../src/members.ts"

/** How long a rising face lives, from the call to gone. */
export const LIFE = 700
/** How long it stays still at its peak before it rises and fades. */
export const STILL = 150
/** How far it rises, in px, while it fades. */
export const RISE_BY = 16
/** How big it is, in px: as big as a face on a tab. */
export const SIZE = 14
/** How long the shell waits for the page to draw what a call changed, before it takes the page as it stands. */
export const SETTLE = 150
/** One face per control and actor in this long: calls closer together raise none. */
export const ONCE_IN = 2000
/** How many faces rise on a tab at once. */
export const RISING_AT_ONCE = 2

/** A call as the shell hears it, with its route below the tab it landed in. */
export type Called = { tab: string; route: string; handle: string; args: Args; actor: string; refused?: string }
/** A control the shown page carries: its mark as written, and whether the person can see it now. */
export type Control = { mark: string; inView: boolean }
/** A face that rose: from which control, on which tab, for whom, and when. */
export type Risen = { tab: string; mark: string; name: string; at: number }
/** What the shell does with a call: a face rises from the control at `index`, it shows on the tab, or nothing new shows. */
export type Outcome = { kind: "rise"; index: number; risen: readonly Risen[] } | { kind: "tab" } | { kind: "none" }

/** One value against another as a call and a mark carry it: an agent passes text where a page may write a number or a yes. */
const alike = (called: Json | undefined, marked: Json | undefined): boolean => {
  if (called === undefined || marked === undefined) return called === marked
  if (typeof called === "string" && (typeof marked === "number" || typeof marked === "boolean")) return called === String(marked)
  if (typeof marked === "string" && (typeof called === "number" || typeof called === "boolean")) return marked === String(called)
  if (Array.isArray(called) || Array.isArray(marked)) {
    return Array.isArray(called) && Array.isArray(marked) && called.length === marked.length && called.every((it, i) => alike(it, marked[i]))
  }
  if (called && marked && typeof called === "object" && typeof marked === "object") return sameArgs(called as Args, marked as Args)

  return called === marked
}

/** The same arguments: the same keys, each alike; a key the call gives that the mark does not, or the reverse, is no match. */
const sameArgs = (called: Args, marked: Args): boolean => {
  const keys = Object.keys(called).filter((k) => called[k] !== undefined)
  const marks = Object.keys(marked).filter((k) => marked[k] !== undefined)

  return keys.length === marks.length && keys.every((k) => Object.hasOwn(marked, k) && alike(called[k], marked[k]))
}

/** Whether a mark names the action called: its route, its handle and its arguments. */
export const names = (mark: Acted, call: Pick<Called, "route" | "handle" | "args">): boolean =>
  mark.route === call.route && mark.handle === call.handle && sameArgs(call.args, mark.args)

/** Whether a mark as a page wrote it names the action called; one `act` did not write names none. */
export function namesCall(mark: string, call: Pick<Called, "route" | "handle" | "args">): boolean {
  const acted = readMark(mark)

  return acted !== null && names(acted, call)
}

/** The first control in view whose mark names the call, or undefined where none surely does. */
export function matched(controls: readonly Control[], call: Pick<Called, "route" | "handle" | "args">): number | undefined {
  const index = controls.findIndex((control) => control.inView && namesCall(control.mark, call))

  return index < 0 ? undefined : index
}

/** The faces still risen at `now`, kept as long as they still hold back another from the same actor and control. */
export const pruneRisen = (risen: readonly Risen[], now: number): readonly Risen[] => risen.filter((it) => now - it.at < ONCE_IN)

/**
 * What the shell does with a call heard at `now`. The person's own actions and refused calls show none. A face rises only on
 * the tab shown, with the page visible, from the first control in view that names the call. One that rose from the same
 * control for the same actor within `ONCE_IN` holds back another, and nothing new shows: it says that already. With
 * `RISING_AT_ONCE` faces still rising on the tab, the face shows on the tab, as it does where nothing matches.
 */
export function landed(
  risen: readonly Risen[],
  call: Called,
  page: { shown: string | undefined; visible: boolean; controls: readonly Control[] },
  now: number
): Outcome {
  if (call.refused !== undefined || isPerson(call.actor)) return { kind: "none" }
  if (call.tab !== page.shown || !page.visible) return { kind: "tab" }

  const index = matched(page.controls, call)

  if (index === undefined) return { kind: "tab" }

  const mark = page.controls[index]!.mark
  const name = who(call.actor)
  const live = pruneRisen(risen, now)

  if (live.some((it) => it.tab === call.tab && it.mark === mark && it.name === name)) return { kind: "none" }
  if (live.filter((it) => it.tab === call.tab && now - it.at < LIFE).length >= RISING_AT_ONCE) return { kind: "tab" }

  return { kind: "rise", index, risen: [...live, { tab: call.tab, mark, name, at: now }] }
}

/** Where a face rises from on a control's box: the middle of its leading square, so a row's face sits over its icon as a tab's does. */
export const anchorOf = (box: { x: number; y: number; width: number; height: number }) => {
  const side = Math.min(box.width, box.height)

  return { x: box.x + side / 2, y: box.y + box.height / 2 }
}
