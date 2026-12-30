// Keep each isolated React root in sync with the desktop palette.
import { useSyncExternalStore } from "react"

const desktop = () => matchMedia("(prefers-color-scheme: dark)")

export function followAppearance(root: HTMLElement = document.documentElement) {
  const dark = desktop()
  function apply() {
    root.setAttribute("data-changing-theme", "")
    root.classList.toggle("dark", dark.matches)
    requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute("data-changing-theme")))
  }
  apply()
  dark.addEventListener("change", apply)
}

/**
 * The palette of the desktop, for what CSS cannot reach: a canvas, a map, a package that takes a theme by name.
 * It changes after the variables of the theme did, so an effect that depends on it reads the new colors.
 */
export function usePalette(): "light" | "dark" {
  return useSyncExternalStore(
    (changed) => {
      const dark = desktop()
      dark.addEventListener("change", changed)
      return () => dark.removeEventListener("change", changed)
    },
    () => (desktop().matches ? "dark" : "light")
  )
}
