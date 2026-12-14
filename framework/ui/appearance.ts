// Applies the person's appearance and page conventions live from embedded settings and `/_/settings.json`.
import { useEffect, useLayoutEffect, useMemo, useState } from "react"
import { sessionMount } from "../kit/mount.ts"
import { varsOf, type Theme } from "../kit/theme.ts"
import {
  attributesOf,
  conventionsOf,
  nameOf,
  numbersOf,
  resolveMode,
  settingsOf,
  type Appearance,
  type Conventions,
  type Mode,
  type Settings,
} from "./conventions.ts"

const SETTINGS_ID = "babavoss-settings"
const CHANGED = "babavoss:settings"

/** The settings the page was served with. */
export const given = (): Settings => {
  if (typeof document === "undefined") return settingsOf(undefined)
  try {
    return settingsOf(JSON.parse(document.getElementById(SETTINGS_ID)?.textContent || "null"))
  } catch {
    return settingsOf(undefined)
  }
}

type SettingsChange = Partial<Settings>
export const announce = (change: SettingsChange) => window.dispatchEvent(new CustomEvent<SettingsChange>(CHANGED, { detail: change }))

/** Paints a theme's CSS custom properties onto `root`. */
export function paintTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(varsOf(theme))) root.style.setProperty(name, value)
}

/** Applies the resolved mode and theme preset to the page root. */
export function applyAppearance(appearance: Appearance, mode: Mode): void {
  const root = document.documentElement

  root.classList.toggle("dark", mode === "dark")
  root.dataset.theme = nameOf(appearance.theme)
  root.style.colorScheme = mode
  paintTheme(numbersOf(appearance.theme), root)
}

/** Sets page conventions as `data-*` attributes and `--*` CSS custom properties on `root`. */
export function applyConventions(conventions: Conventions, root: HTMLElement = document.documentElement): void {
  const { data, vars } = attributesOf(conventions)

  for (const [name, value] of Object.entries(data)) root.dataset[name] = value
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
}

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => (typeof matchMedia === "function" ? matchMedia(query).matches : false))

  useEffect(() => {
    if (typeof matchMedia !== "function") return

    const media = matchMedia(query)
    const change = () => setMatches(media.matches)

    change()
    media.addEventListener("change", change)

    return () => media.removeEventListener("change", change)
  }, [query])

  return matches
}

/** Live settings, resolved color mode, and conventions for the Host page. */
export function useSettings(): { settings: Settings; mode: Mode; conventions: Conventions } {
  const [settings, setSettings] = useState(given)
  const systemDark = useMedia("(prefers-color-scheme: dark)")
  const reduced = useMedia("(prefers-reduced-motion: reduce)")
  const mode = resolveMode(settings.appearance, systemDark)
  const conventions = useMemo(() => conventionsOf(settings, { dark: systemDark, reduced }), [settings, systemDark, reduced])

  useEffect(() => {
    const told = (event: Event) => setSettings((cur) => ({ ...cur, ...(event as CustomEvent<SettingsChange>).detail }))
    const refresh = () => {
      if (document.hidden) return
      void fetch(`${sessionMount()}/_/settings.json`, { headers: { accept: "application/json" } })
        .then((r) => (r.ok ? r.json() : undefined))
        .then((value: unknown) => {
          if (value !== undefined) setSettings(settingsOf(value))
        })
        .catch(() => {})
    }

    window.addEventListener(CHANGED, told)
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)

    return () => {
      window.removeEventListener(CHANGED, told)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [])

  useEffect(() => applyAppearance(settings.appearance, mode), [settings.appearance, mode])
  useLayoutEffect(() => applyConventions(conventions), [conventions])

  return { settings, mode, conventions }
}

export type { Appearance, Conventions, Mode, Settings }
