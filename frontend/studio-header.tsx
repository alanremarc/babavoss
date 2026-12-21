// Studio header task strip: square home menu button followed by cross-workspace collapsible task groups (workspace avatar + task tabs)

import { FolderOpenIcon, PanelLeftIcon, PlusIcon } from "lucide-react"
import {
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenuItem,
} from "babavoss/ui"
import type { ApiTaskSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { TabPill } from "./tab-pill.tsx"
import { WorkspaceAvatar } from "./workspace-icon.tsx"
import { MoreHorizontalIcon } from "lucide-react"

export interface StripTab {
  readonly task: ApiTaskSummary
  readonly title: string
}

export interface StripWorkspaceGroup {
  readonly key: string
  readonly projectDir: string
  readonly projectSlug?: string
  readonly name: string
  readonly icon?: string
  readonly iconColor?: string
  readonly iconFgColor?: string
  readonly tabs: readonly StripTab[]
}

export function StudioHeader({
  shellActive,
  groups,
  collapsedGroups,
  activeTaskId,
  onSelectShell,
  onToggleGroup,
  onOpenWorkspace,
  onSelectTab,
  onNewTab,
  onShowInBabavoss,
  onClearSelection,
}: {
  readonly shellActive: boolean
  readonly groups: readonly StripWorkspaceGroup[]
  readonly collapsedGroups: ReadonlySet<string>
  readonly activeTaskId: string | null
  readonly onSelectShell: () => void
  readonly onToggleGroup: (groupKey: string) => void
  readonly onOpenWorkspace: (projectSlug?: string) => void
  readonly onSelectTab: (taskId: string, projectSlug?: string) => void
  readonly onNewTab: (skill: string, projectSlug?: string) => void
  readonly onShowInBabavoss: (skill: string, projectSlug?: string) => void
  readonly onClearSelection: () => void
}) {
  const { pendingPermissions, activeProject, unreadTasks } = useStudio()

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
        aria-label="Desktop"
        title={shellActive ? "Desktop" : activeProject ? `Desktop · ${activeProject.name}` : "Desktop"}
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
        <MoreHorizontalIcon className="size-[18px]" aria-hidden />
        {pendingPermissions.length > 0 && (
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
        {groups.map((group) => {
          const collapsed = collapsedGroups.has(group.key)
          const hasActive = group.tabs.some(({ task }) => task.taskId === activeTaskId)
          const hasUnread = group.tabs.some(({ task }) => unreadTasks.has(task.taskId))
          const tabCount = group.tabs.length
          const tip = `${group.name} · ${tabCount} ${tabCount === 1 ? "task" : "tasks"} · click to ${collapsed ? "expand" : "collapse"}`

          return (
            <div
              key={group.key}
              data-slot="strip-group"
              data-workspace={group.projectSlug ?? group.key}
              data-collapsed={collapsed ? "true" : "false"}
              className="flex h-full shrink-0 items-stretch border-r border-border-subtle"
            >
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    aria-label={`${group.name} tasks (${tabCount})`}
                    title={tip}
                    onClick={() => onToggleGroup(group.key)}
                    className={cn(
                      "relative inline-flex h-full min-w-10 shrink-0 cursor-pointer items-center justify-center gap-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      collapsed ? "px-2.5" : "w-10",
                      collapsed && hasActive
                        ? "bg-foreground/[0.08] text-foreground"
                        : "bg-foreground/[0.025] text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                    )}
                  >
                    <WorkspaceAvatar
                      name={group.name}
                      icon={group.icon}
                      color={group.iconColor}
                      iconColor={group.iconFgColor}
                      size="sm"
                      className={cn(
                        "size-5 rounded-[4px] text-[9px] [&_svg]:size-3",
                        !hasActive && !collapsed && "opacity-85",
                      )}
                    />
                    {collapsed && (
                      <span className="inline-flex items-center gap-1 font-mono text-badge tabular-nums">
                        {hasUnread && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
                        {tabCount}
                      </span>
                    )}
                  </button>
                </ContextMenuTrigger>
                <ContextMenuContent className="min-w-44">
                  <ContextMenuItem onSelect={() => onToggleGroup(group.key)}>
                    {collapsed ? "Expand group" : "Collapse group"}
                  </ContextMenuItem>
                  {group.projectSlug && (
                    <ContextMenuItem onSelect={() => onOpenWorkspace(group.projectSlug)}>
                      <FolderOpenIcon aria-hidden />
                      Show {group.name}
                    </ContextMenuItem>
                  )}
                </ContextMenuContent>
              </ContextMenu>

              {!collapsed &&
                group.tabs.map(({ task, title }) => (
                  <TabPill
                    key={task.taskId}
                    tab={task}
                    active={task.taskId === activeTaskId}
                    variant="bar"
                    label={title}
                    onSelect={(id) => onSelectTab(id, group.projectSlug)}
                    menuItems={
                      <>
                        <DropdownMenuItem onSelect={() => onShowInBabavoss(task.skill, group.projectSlug)}>
                          <PanelLeftIcon aria-hidden />
                          Show in babavoss
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onNewTab(task.skill, group.projectSlug)}>
                          <PlusIcon aria-hidden />
                          New {task.skill} tab
                        </DropdownMenuItem>
                      </>
                    }
                  />
                ))}
            </div>
          )
        })}
      </div>
    </footer>
  )
}
