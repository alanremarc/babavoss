// The way from the first object of a baba down to the open one, as the address tells it.
import { update, useDescription, useFrame } from "../adapters/baba.ts"
import type { Patch } from "../contracts/sdk.ts"

export interface Step<View> {
  /** The fields of the address that name this object. The first level has none. */
  fields?: readonly string[]
  /** Whether it is on the way. By default it is when all its fields are filled. */
  open?: boolean
  /**
   * Makes it what stands beside the side of the level above while nothing is chosen there, such as an overview. In a
   * narrow place the person opens it like any other object, so it needs a field and a row in the side.
   */
  home?: boolean
  /**
   * Keeps its work loaded from one object to the next, for a page that runs, such as an app or a player. Without it each
   * object starts fresh.
   */
  keep?: boolean
  /** Other fields that end with it, such as a search. */
  leave?: Patch
  /** Ends an object that the baba keeps to itself and not in the address. */
  close?: () => void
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

/** `roomy` says that there is place for the side and something beside it. */
export function usePath<View extends Named>(levels: readonly Step<View>[], roomy: boolean) {
  const frame = useFrame()
  const path = levels.filter(({ open, fields = [] }) => open ?? fields.every((field) => !!frame[field]?.length))
  const next = levels[levels.indexOf(path.at(-1)!) + 1]
  if (roomy && next?.home) path.push(next)
  const last = path.length - 1
  const shown = path.map((level) => level.show())
  const now = shown[last]!
  const top = shown[0] ?? levels[0]!.show()
  // Before the object is read, its screen goes by the name of the baba.
  useDescription(frame, { title: now.name || now.title || top.title })

  /** Takes a level and all below it out of the address, also one that is not open yet because its object is still read. */
  function leave(at: number): Patch {
    const above = new Set(path.slice(0, at).flatMap(({ fields = [] }) => fields))
    const below = levels.slice(levels.indexOf(path[at]!)).flatMap(({ fields = [] }) => fields)
    return Object.assign(
      Object.fromEntries(below.filter((field) => !above.has(field)).map((field) => [field, null])),
      ...path.slice(at).map(({ leave }) => leave)
    )
  }
  /** Goes up, so that a level and all below it end. */
  function end(at: number, to?: Patch) {
    path.slice(at).forEach(({ close }) => close?.())
    update({ ...leave(at), ...to })
  }
  /** The way from one level to the one above. */
  function backFrom(at: number) {
    if (at <= 0) return undefined
    const level = path[at]!
    // An object that was opened by its address alone still has a list around it.
    const list = path[at - 1] === levels[0] ? level.list : undefined
    // What stands there before anything is chosen has nothing to leave.
    const chosen = Object.keys(leave(at)).some((field) => frame[field]?.length)
    if (!list && !chosen && !path.slice(at).some(({ close }) => close)) return undefined
    const up = shown[at - 1]!
    return {
      label: list?.title || up.short || up.title || top.title,
      onClick: () => end(at, list?.at),
    }
  }
  /** Tells one object from another, down to a level. */
  const place = (at: number, kept = false) =>
    JSON.stringify(
      path
        .slice(0, at + 1)
        .flatMap(({ fields = [], keep }) => fields.map((field) => [field, kept && keep ? "" : frame[field]]))
    )
  return { shown, now, last, end, backFrom, place }
}
