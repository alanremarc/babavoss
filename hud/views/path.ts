// The way from the first object of a baba down to the open one, as the address tells it.
import { update, useDescription, useFrame } from "../adapters/baba.ts"
import type { Patch } from "../contracts/sdk.ts"

export interface Step<View> {
  /** The fields of the address that name this object. The first level has none. */
  fields?: readonly string[]
  /** Whether it is on the way. By default it is when all its fields are filled. */
  open?: boolean
  /** Other fields that end with it, such as a search. */
  leave?: Patch
  /** The list it belongs to. Back leads there when the object was opened by its address alone. */
  list?: { title: string; at: Patch }
  /** Called for the screen, and for the title that Back names. */
  show: () => View
}
export interface Named {
  title: string
  /** A fuller name for the HUD and pins, where nothing around it says what it belongs to. */
  name?: string
  /** A shorter name for Back, such as `#16`, when the title is a sentence. */
  short?: string
}

export function usePath<View extends Named>(levels: readonly Step<View>[]) {
  const frame = useFrame()
  const path = levels.filter(({ open, fields = [] }) => open ?? fields.every((field) => !!frame[field]?.length))
  const last = path.length - 1
  const shown = path.map((level) => level.show())
  const now = shown[last]!
  const top = shown[0] ?? levels[0]!.show()
  // Before the object is read, its screen goes by the name of the baba.
  useDescription(frame, { title: now.name || now.title || top.title })

  /** Takes a level and all below it out of the address. */
  function leave(at: number): Patch {
    return Object.assign(
      {},
      ...path.slice(at).map(({ fields = [], leave }) => ({
        ...Object.fromEntries(fields.map((field) => [field, null])),
        ...leave,
      }))
    )
  }
  /** The way from one level to the one above. */
  function backFrom(at: number) {
    if (at <= 0) return undefined
    const level = path[at]!
    // An object that was opened by its address alone still has a list around it.
    const list = path[at - 1] === levels[0] ? level.list : undefined
    const up = shown[at - 1]!
    return {
      label: list?.title || up.short || up.title || top.title,
      onClick: () => update({ ...leave(at), ...list?.at }),
    }
  }
  /** Tells one object from another, down to a level. */
  const place = (at: number) =>
    JSON.stringify(path.slice(0, at + 1).flatMap(({ fields = [] }) => fields.map((field) => [field, frame[field]])))
  return { shown, now, last, leave, backFrom, place }
}
