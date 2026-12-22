// Task bar of one workspace: the workspace's own tab, shown as its avatar, then one tab per open task

import { PanelLeftIcon, PlusIcon } from "lucide-react"
import { cn, DropdownMenuItem } from "babavoss/ui"
import type { ApiProjectSummary, ApiTaskSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { WorkspaceAvatar } from "./icons.tsx"
import { TabPill } from "./tab-pill.tsx"
import { placeLabel } from "./workspaces.ts"

export interface StripTab {
  readonly task: ApiTaskSummary
  readonly title: string
}

export function StudioHeader({
  shellActive,
  tabs,
  activeTaskId,
  workspace,
  callsElsewhere,
  onSelectShell,
  onSelectTab,
  onNewTab,
  onShowInBabavoss,
  onClearSelection,
}: {
  readonly shellActive: boolean
  readonly tabs: readonly StripTab[]
  readonly activeTaskId: string | null
  readonly workspace: ApiProjectSummary
  /** Host calls waiting for the person in other workspaces. */
  readonly callsElsewhere: number
  readonly onSelectShell: () => void
  readonly onSelectTab: (taskId: string) => void
  readonly onNewTab: (skill: string) => void
  readonly onShowInBabavoss: (skill: string) => void
  readonly onClearSelection: () => void
}) {
  const { heldCalls } = useStudio()
  const label = placeLabel(workspace)

  return (
    <footer
      role="tablist"
      aria-label="Studio tasks"
      data-slot="studio-header"
      className="relative z-30 flex h-10 min-h-10 shrink-0 items-stretch border-t border-border-subtle bg-background"
    >
      <button
        type="button"
        aria-pressed={shellActive}
        aria-label={`${label}, home`}
        title={`${label} · Home (⌘K)`}
        data-slot="shell-tab"
        data-state={shellActive ? "active" : "idle"}
        onClick={onSelectShell}
        className={cn(
          "relative grid w-10 shrink-0 cursor-pointer place-items-center border-r border-border-subtle outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          shellActive
            ? "bg-foreground/[0.08] text-foreground"
            : "text-foreground/70 hover:bg-foreground/[0.05] hover:text-foreground",
        )}
      >
        <WorkspaceAvatar name={label} className="size-5 rounded-[4px] text-[9px]" />
        {(heldCalls.length > 0 || callsElsewhere > 0) && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-2 right-2 size-1.5 animate-pulse rounded-full bg-destructive ring-2 ring-background"
          />
        )}
      </button>

      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClearSelection()
          }
        }}
        className="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto"
      >
        {tabs.map(({ task, title }) => (
          <TabPill
            key={task.taskId}
            tab={task}
            active={task.taskId === activeTaskId}
            variant="bar"
            label={title}
            onSelect={onSelectTab}
            menuItems={
              <>
                <DropdownMenuItem onSelect={() => onShowInBabavoss(task.skill)}>
                  <PanelLeftIcon aria-hidden />
                  Show in babavoss
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onNewTab(task.skill)}>
                  <PlusIcon aria-hidden />
                  New {task.skill} tab
                </DropdownMenuItem>
              </>
            }
          />
        ))}
      </div>
    </footer>
  )
}
