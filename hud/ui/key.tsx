// A key as it is written on the keyboard.
import { keyName } from "../core/presses.ts"

const mac = /Mac|iP(hone|ad)/.test(navigator.platform)
export const nameOfKey = (combination: string) => keyName(combination, mac)

/** The key that does the same as what it stands beside. */
export function Key({ of, className }: { of: string; className?: string }) {
  return <kbd className={className}>{nameOfKey(of)}</kbd>
}
