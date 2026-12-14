// A control tied to the action it offers: one call gives its handler and its mark, the route, handle and arguments of
// that action, so two rows that call one route with different arguments are told apart, and the mark never goes stale.
import type { Args, Json } from "../core/surface/index.ts"
import { ACT_MARK } from "../kit/act.ts"
import type { Answer } from "./client.ts"

/** What `act` gives a control: spread it on a button, or on any kit part that draws a control or a row. */
export type Act = { onClick: () => Promise<Answer>; [ACT_MARK]: string }

/** The action a mark names: the route below the tab, the handle and the arguments, as the page calls it. */
export type Acted = { route: string; handle: string; args: Args }

/** One value in one spelling: an object's keys in order, so the same arguments always give the same mark. */
const settled = (value: Json): Json => {
  if (Array.isArray(value)) return value.map(settled)
  if (!value || typeof value !== "object") return value

  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((k) => [k, settled(value[k]!)])
  )
}

/** The mark of an action: `["/route","handle",{args}]`, its arguments' keys in order. */
export const actMark = (route: string, handle: string, args: Args = {}): string => JSON.stringify([route, handle, settled(args)])

/** The action a mark names, or null where it names none. */
export function readMark(mark: string): Acted | null {
  try {
    const [route, handle, args] = JSON.parse(mark) as unknown[]

    if (typeof route !== "string" || typeof handle !== "string" || !args || typeof args !== "object" || Array.isArray(args)) return null

    return { route, handle, args: args as Args }
  } catch {
    return null
  }
}
