// Applies the Studio appearance settings to the document root and tracks the system color scheme

import { useEffect, useMemo, useState } from "react"
import type { StudioSettings } from "../../sdk/contracts/index.ts"

function applyRootSettings(s: StudioSettings, prefersDark: boolean): boolean {
  const dark = s.mode === "dark" || (s.mode !== "light" && prefersDark)
  const root = document.documentElement
  root.classList.toggle("dark", dark)
  root.classList.toggle("light", !dark)
  root.style.colorScheme = dark ? "dark" : "light"
  root.dataset.theme = s.theme
  root.style.setProperty("--theme-hue", String(s.hue))
  root.style.setProperty("--theme-tint", String(s.tint))
  root.style.setProperty("--theme-vivid", String(s.vivid))
  root.dataset.mode = dark ? "dark" : "light"
  root.dataset.side = s.side
  root.dataset.motion = s.motion
  root.dataset.scale = String(s.scale)
  root.style.setProperty("--scale", String(s.scale))

  return dark
}

/** Returns whether the document is dark after applying `settings`. */
export function useAppearance(settings: StudioSettings): boolean {
  const [prefersDark, setPrefersDark] = useState<boolean>(() =>
    typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)").matches : true,
  )

  useEffect(() => {
    if (typeof matchMedia !== "function") {
      return
    }
    const mq = matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => setPrefersDark(mq.matches)
    mq.addEventListener("change", onChange)

    return () => mq.removeEventListener("change", onChange)
  }, [])

  return useMemo(() => applyRootSettings(settings, prefersDark), [settings, prefersDark])
}
