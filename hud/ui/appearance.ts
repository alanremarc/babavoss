// Keep each isolated React root in sync with the desktop palette.
export function followAppearance() {
  const dark = matchMedia("(prefers-color-scheme: dark)")
  const root = document.documentElement
  function apply() {
    root.setAttribute("data-changing-theme", "")
    root.classList.toggle("dark", dark.matches)
    requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute("data-changing-theme")))
  }
  apply()
  dark.addEventListener("change", apply)
}
