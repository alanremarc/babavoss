// The actions on what is open: declared once, and answered by their keys.
import { useRef } from "react"
import { useKeys } from "./keys.ts"
import type { MenuAction } from "./menu.tsx"
import { perform } from "./perform.tsx"

const flat = (actions: readonly MenuAction[]): MenuAction[] => actions.flatMap((a) => (a.items ? flat(a.items) : [a]))

/**
 * Gives the actions on the open object their keys. It returns them, so that the same list stands in a `Menu`, and each
 * of them in an `Action`: `<Action {...replay} />`.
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
  return actions
}
