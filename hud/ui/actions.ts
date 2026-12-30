// The actions on what is open: declared once, and answered by their keys.
import { useEffect, useRef } from "react"
import { useKeys } from "./keys.ts"
import type { MenuAction } from "./menu.tsx"
import { perform } from "./perform.tsx"

const flat = (actions: readonly MenuAction[]): MenuAction[] => actions.flatMap((a) => (a.items ? flat(a.items) : [a]))

const declared = new Set<{ readonly current: readonly MenuAction[] }>()
/** Puts actions into the search for as long as what they belong to is on the page. */
export function useDeclared(actions: readonly MenuAction[]) {
  const latest = useRef(actions)
  latest.current = actions
  useEffect(() => {
    declared.add(latest)
    return () => void declared.delete(latest)
  }, [])
}
/** An action under the name that says it all, such as "Size, Compact". */
export interface DeclaredAction {
  name: string
  action: MenuAction
}
const named = (actions: readonly MenuAction[], under = ""): DeclaredAction[] =>
  actions.flatMap((action) => {
    const name = under + action.label
    return action.items ? named(action.items, name + ", ") : [{ name, action }]
  })
/** What can be done on the page now. The object comes before the page around it, which declares its actions earlier. */
export function declaredActions(): DeclaredAction[] {
  const all = [...declared].reverse().flatMap((own) => named(own.current))
  // What is off without a reason has nothing to say here.
  return all.filter(
    ({ name, action }, i) => action.disabled !== true && all.findIndex((other) => other.name === name) === i
  )
}

/**
 * Gives the actions on the open object their keys. It returns them, so that the same list stands in a `Menu`, and each
 * of them in an `Action`: `<Action {...replay} />`. The search with Ctrl+Shift+P finds them too.
 */
export function useActions<const T extends readonly MenuAction[]>(actions: T): T {
  /** A key that is held or pressed twice starts work that takes a while once. */
  const running = useRef(new Set<string>())
  function start(action: MenuAction) {
    if (running.current.has(action.label)) return
    const work = perform(action)
    if (!work) return
    running.current.add(action.label)
    void work.finally(() => running.current.delete(action.label))
  }
  const keys: Record<string, (() => void) | undefined> = {}
  for (const action of flat(actions))
    if (action.shortcut) keys[action.shortcut] = action.disabled ? undefined : () => start(action)
  useKeys(keys)
  useDeclared(actions)
  return actions
}
