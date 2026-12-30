// Which key press a written combination means, such as "mod+shift+p" or "[".

export interface Press {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/** `mod` is Ctrl, and Cmd on a Mac. Shift is only asked for when it is written, or when a letter needs to be without it. */
export function presses(combination: string, e: Press): boolean {
  const parts = combination.toLowerCase().split("+")
  // The last part is the key itself, which can be a plus.
  const last = parts.pop() || "+"
  const key = last === "space" ? " " : last
  const has = (part: string) => parts.includes(part)
  if (has("mod") !== (e.ctrlKey || e.metaKey) || has("alt") !== e.altKey) return false
  const letter = /^[a-z]$/.test(key)
  if (has("shift") ? !e.shiftKey : e.shiftKey && (letter || key.length > 1)) return false
  // Alt writes another sign on some keyboards, so the place of the key counts too.
  return e.key.toLowerCase() === key || (letter && e.altKey && e.code === "Key" + key.toUpperCase())
}
export const hasMod = (combination: string) => /(^|\+)mod\+/i.test(combination)

const signs: Record<string, string> = {
  space: "Space",
  enter: "↵",
  escape: "Esc",
  delete: "Del",
  backspace: "⌫",
  arrowleft: "←",
  arrowright: "→",
  arrowup: "↑",
  arrowdown: "↓",
}
/** What a written combination is called on a keyboard, such as "Ctrl Shift P". */
export function keyName(combination: string, mac = false): string {
  const parts = combination.length > 1 ? combination.split("+") : [combination]
  if (parts.length > 1 && !parts.at(-1)) parts.splice(-2, 2, "+")
  const names = parts.map((part) => {
    const key = part.toLowerCase()
    if (key === "mod") return mac ? "⌘" : "Ctrl"
    if (key === "alt") return mac ? "⌥" : "Alt"
    if (key === "shift") return mac ? "⇧" : "Shift"
    return signs[key] ?? (part.length === 1 ? part.toUpperCase() : part)
  })
  return names.join(mac ? "" : " ")
}
