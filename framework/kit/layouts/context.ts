// Internal layout contexts shared between Frame.* and Sidebar.* so Sidebar.Item auto-closes narrow drawers on
// selection, adapts cleanly between tree and flat list modes, and frames auto-follow `:root[data-side]` without prop drilling.
import { createContext, useContext, useEffect, useState } from "react"

export type FrameChrome = {
  closeDrawer: () => void
  narrow: boolean
  side: "left" | "right"
}

export const FrameChromeContext = createContext<FrameChrome>({
  closeDrawer: () => {},
  narrow: false,
  side: "left",
})

export const useFrameChrome = () => useContext(FrameChromeContext)

export type SidebarMode = "tree" | "list"

export const SidebarModeContext = createContext<SidebarMode>("tree")

export const useSidebarMode = () => useContext(SidebarModeContext)

const readDocumentSide = (): "left" | "right" =>
  typeof document !== "undefined" && document.documentElement?.dataset?.side === "right" ? "right" : "left"

/** Reads `:root[data-side]` (SSR-safe) and observes attribute mutations when the shell updates sidebar side. */
export function useDocumentSide(): "left" | "right" {
  const [side, setSide] = useState<"left" | "right">(readDocumentSide)

  useEffect(() => {
    if (typeof document === "undefined" || !document.documentElement) return
    setSide(readDocumentSide())
    if (typeof MutationObserver === "undefined") return

    const observer = new MutationObserver(() => setSide(readDocumentSide()))

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-side"] })

    return () => observer.disconnect()
  }, [])

  return side
}
