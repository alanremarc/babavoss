// Shell keyboard shortcuts: fixed `mod+k` (next open tab) and `mod+j` (previous open tab), yielding to text inputs.
import { useEffect, useRef } from "react"

export type CommandId = "next" | "previous"

export type KeyEventLike = {
  key: string
  code?: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
/** Platform modifier label for keyboard shortcut hints (`⌘` on macOS, `Ctrl+` elsewhere). */
export const modKey = mac ? "⌘" : "Ctrl+"
export const ALLOW_SHORTCUTS_MARK = "data-allow-shortcuts"

export type Focused = { tagName: string; type?: string; isContentEditable?: boolean; marked: (name: string) => boolean }

const TYPELESS = new Set(["button", "checkbox", "radio", "submit", "reset", "range", "color", "file", "image"])

/** Whether shortcuts give way to a focused text-entry field. */
export function yields(focused: Focused | undefined): boolean {
  if (!focused) return false
  if (focused.marked(ALLOW_SHORTCUTS_MARK)) return false

  const tag = focused.tagName.toUpperCase()

  return (
    (tag === "INPUT" && !TYPELESS.has((focused.type ?? "text").toLowerCase())) ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    focused.isContentEditable === true
  )
}

/** Matches a keyboard event to `next` (`mod+k`) or `previous` (`mod+j`). */
export function commandOf(event: KeyEventLike, isMac = mac): CommandId | undefined {
  const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey

  if (!mod || event.altKey || event.shiftKey) return undefined
  if (event.code === "KeyK" || event.key.toLowerCase() === "k") return "next"
  if (event.code === "KeyJ" || event.key.toLowerCase() === "j") return "previous"

  return undefined
}

const focusedOf = (element: Element | null): Focused | undefined =>
  element
    ? {
        tagName: element.tagName,
        type: (element as HTMLInputElement).type,
        isContentEditable: (element as HTMLElement).isContentEditable,
        marked: (name) => !!element.closest(`[${name}]`),
      }
    : undefined

/** Listens for tab-switching shortcuts across the page. */
export function useShortcuts(run: Partial<Record<CommandId, () => void>>, disabled = false) {
  const latest = useRef({ run, disabled })

  latest.current = { run, disabled }
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (latest.current.disabled) return

      const command = commandOf(event, mac)
      const fn = command && latest.current.run[command]

      if (!fn || yields(focusedOf(document.activeElement))) return
      event.preventDefault()
      event.stopPropagation()
      fn()
    }

    window.addEventListener("keydown", press, { capture: true })

    return () => window.removeEventListener("keydown", press, { capture: true })
  }, [])
}
