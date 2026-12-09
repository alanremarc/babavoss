// Internal layout contexts shared between Frame.* and Sidebar.* so Sidebar.Item auto-closes narrow drawers on
// selection and adapts cleanly between tree and flat list modes without author-side prop drilling.
import { createContext, useContext } from "react"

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
