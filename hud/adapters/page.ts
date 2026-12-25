// Page adapter: the system color scheme, the root's appearance classes, the keyboard's platform, touch, and file downloads

import type { ColorScheme } from "../core/appearance.ts"

const DARK_QUERY = "(prefers-color-scheme: dark)"

export function prefersDark(): boolean {
  return matchMedia(DARK_QUERY).matches
}

export function subscribePrefersDark(onChange: () => void): () => void {
  const query = matchMedia(DARK_QUERY)
  query.addEventListener("change", onChange)

  return () => query.removeEventListener("change", onChange)
}

export function applyColorScheme(scheme: ColorScheme): void {
  const root = document.documentElement
  root.classList.toggle("dark", scheme === "dark")
  root.classList.toggle("light", scheme === "light")
}

/** Whether focus in a field would bring up a keyboard over half the page. */
export function isTouchFirst(): boolean {
  return matchMedia("(pointer: coarse)").matches
}

export function isApplePlatform(): boolean {
  return /mac|iphone|ipad/i.test(navigator.platform)
}

export function downloadJson(fileName: string, value: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }))
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
