// Stable persistent Studio header shared across Skills, Audit, Settings, and Permissions slices with portaled breadcrumbs/tools and fixed trailing slice icons

import { createContext, useContext, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { ActivityIcon, BookOpenIcon, SlidersHorizontalIcon } from "lucide-react"
import { cn, Tooltip, TooltipContent, TooltipTrigger } from "babavoss/ui"
import { useStudio } from "./context.tsx"
import { RING } from "./skills/parts.tsx"
import { WorkspaceHeaderPicker } from "./workspace-switcher.tsx"

export type StudioSlice = "skills" | "audit" | "settings"

interface StudioHeaderSlots {
  readonly navEl: HTMLDivElement | null
  readonly toolsEl: HTMLDivElement | null
}

export const StudioHeaderContext = createContext<StudioHeaderSlots>({
  navEl: null,
  toolsEl: null,
})

/** Portals a Studio slice's breadcrumb/title and contextual tools into the persistent StudioHeader. */
export function StudioHeaderPortal({
  nav,
  tools,
}: {
  readonly nav?: ReactNode
  readonly tools?: ReactNode
}) {
  const { navEl, toolsEl } = useContext(StudioHeaderContext)

  return (
    <>
      {nav && navEl ? createPortal(nav, navEl) : null}
      {tools && toolsEl ? createPortal(tools, toolsEl) : null}
    </>
  )
}

export function StudioHeader({
  activeSlice,
  onNavEl,
  onToolsEl,
}: {
  readonly activeSlice: StudioSlice
  readonly onNavEl: (el: HTMLDivElement | null) => void
  readonly onToolsEl: (el: HTMLDivElement | null) => void
}) {
  const { pendingPermissions, navigate } = useStudio()

  const sliceBtn = (
    slice: StudioSlice,
    label: string,
    to: string,
    icon: ReactNode,
    alertDot = false,
  ) => {
    const active = activeSlice === slice

    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-current={active ? "page" : undefined}
            data-studio-slice={slice}
            onClick={() => navigate(to)}
            className={cn(
              "relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-md transition-colors [&_svg:not([class*='size-'])]:size-3.5",
              active
                ? "bg-foreground/[0.08] text-foreground"
                : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
              RING,
            )}
          >
            {icon}
            {alertDot && (
              <span
                aria-hidden
                className="pointer-events-none absolute top-1 right-1 size-1.5 animate-pulse rounded-full bg-destructive ring-2 ring-background"
              />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
    )
  }

  return (
    <header
      role="toolbar"
      aria-label="Studio navigation"
      data-slot="studio-header"
      className="flex h-bar shrink-0 items-center gap-1 border-b border-border-subtle bg-background px-2.5"
    >
      <div className="flex min-w-0 items-center gap-1">
        <WorkspaceHeaderPicker />
        <div ref={onNavEl} className="flex min-w-0 items-center gap-1" />
      </div>

      <div className="flex-1" />

      <div ref={onToolsEl} className="peer flex shrink-0 items-center gap-1.5 empty:hidden" />
      <span aria-hidden className="mx-1 hidden h-3.5 w-px bg-border-subtle peer-[&:not(:empty)]:block" />

      <div className="flex shrink-0 items-center gap-1">
        {sliceBtn("skills", "Skills", "/", <BookOpenIcon aria-hidden />)}
        {sliceBtn("audit", "Audit", "/audit", <ActivityIcon aria-hidden />)}
        {sliceBtn(
          "settings",
          "Settings",
          "/settings",
          <SlidersHorizontalIcon aria-hidden />,
          pendingPermissions.length > 0,
        )}
      </div>
    </header>
  )
}
