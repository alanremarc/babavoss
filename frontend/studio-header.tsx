// Studio header tab strip: the babavoss logo as the fixed home tab, then one tab per live page (pixel avatar + skill name)

import { PanelLeftIcon, PlusIcon } from "lucide-react"
import { cn, DropdownMenuItem } from "babavoss/ui"
import type { ApiPageSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { TabPill } from "./tab-pill.tsx"
import { BabavossLogo } from "./workspace-switcher.tsx"

export interface StripTab {
  readonly page: ApiPageSummary
  readonly title: string
}

export function StudioHeader({
  shellActive,
  tabs,
  activePageId,
  onSelectShell,
  onSelectTab,
  onNewTab,
  onShowInBabavoss,
}: {
  readonly shellActive: boolean
  readonly tabs: readonly StripTab[]
  readonly activePageId: string | null
  readonly onSelectShell: () => void
  readonly onSelectTab: (pageId: string) => void
  readonly onNewTab: (skill: string) => void
  readonly onShowInBabavoss: (skill: string) => void
}) {
  const { pendingPermissions, activeProject } = useStudio()

  return (
    <header
      role="tablist"
      aria-label="Studio tabs"
      data-slot="studio-header"
      className="relative z-30 flex h-7 shrink-0 items-stretch border-b border-border-subtle bg-background"
    >
      <button
        type="button"
        role="tab"
        aria-selected={shellActive}
        aria-label="babavoss home"
        title={activeProject ? `babavoss · ${activeProject.name}` : "babavoss"}
        data-slot="shell-tab"
        data-state={shellActive ? "active" : "idle"}
        onClick={onSelectShell}
        className={cn(
          "relative grid w-10 shrink-0 cursor-pointer place-items-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          shellActive
            ? "bg-foreground/[0.08] text-foreground"
            : "text-foreground/70 hover:bg-foreground/[0.05] hover:text-foreground",
        )}
      >
        <BabavossLogo className="size-5" />
        {pendingPermissions.length > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1 right-1.5 size-1.5 animate-pulse rounded-full bg-destructive ring-2 ring-background"
          />
        )}
      </button>

      <div className="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto">
        {tabs.map(({ page, title }) => (
          <TabPill
            key={page.pageId}
            tab={page}
            active={page.pageId === activePageId}
            variant="bar"
            label={title}
            onSelect={onSelectTab}
            menuItems={
              <>
                <DropdownMenuItem onSelect={() => onShowInBabavoss(page.skill)}>
                  <PanelLeftIcon aria-hidden />
                  Show in babavoss
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onNewTab(page.skill)}>
                  <PlusIcon aria-hidden />
                  New {page.skill} tab
                </DropdownMenuItem>
              </>
            }
          />
        ))}
      </div>
    </header>
  )
}
