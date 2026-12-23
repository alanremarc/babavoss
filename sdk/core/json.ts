// What the core does to values of a program: a copy as JSON, and a view whose actions are always a list

import type { BabaView } from "../contracts/index.ts"

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** A program written in plain JavaScript can leave `actions` out, which means none. */
export function withActions(view: BabaView): BabaView {
  const { actions } = view as Partial<BabaView>

  return actions ? view : { ...view, actions: [] }
}
