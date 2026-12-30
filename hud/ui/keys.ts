// Keys of a view, from anywhere in it.
import { useEffect, useRef } from "react"
import { moving, still } from "../core/moves.ts"
import { hasMod, presses } from "../core/presses.ts"

const fields = "input:not([type=checkbox], [type=radio], [type=range]), textarea, select, [contenteditable=true]"
/**
 * Answers keys of the whole view, such as `{ j: next, "mod+p": find, "alt+z": wrap }`. A key without `mod` is silent while
 * the person types, and all are while a menu or a dialog is open. A key whose function is missing does nothing. Name it
 * in the `shortcut` of the button that does the same.
 */
export function useKeys(keys: Readonly<Record<string, (() => void) | false | undefined>>) {
  const latest = useRef(keys)
  latest.current = keys
  useEffect(() => {
    // A second press counts from what the first one opened, so it waits until that is there.
    let queue: Promise<void> | undefined
    function go(combination: string) {
      if (!queue && !moving()) return void (latest.current[combination] || undefined)?.()
      const own = (queue ?? Promise.resolve()).then(still).then(() => {
        if (queue === own) queue = undefined
        ;(latest.current[combination] || undefined)?.()
      })
      queue = own
    }
    function press(e: KeyboardEvent) {
      if (e.isComposing) return
      const target = e.target instanceof Element ? e.target : undefined
      if (document.querySelector("[role=menu], [role=dialog][data-state=open]")) return
      const typing = !!target?.matches(fields)
      for (const [combination, run] of Object.entries(latest.current)) {
        if (!run || !presses(combination, e) || (typing && !hasMod(combination))) continue
        e.preventDefault()
        // A tree would also jump to the name that starts with the letter.
        e.stopPropagation()
        go(combination)
        return
      }
    }
    window.addEventListener("keydown", press, true)
    return () => window.removeEventListener("keydown", press, true)
  }, [])
}
