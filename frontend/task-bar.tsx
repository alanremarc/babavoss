// Floating task bar of one workspace: at rest a pill with the workspace's and the current task's avatar, unfolding to every open task

import { useEffect, useRef, useState } from "react"
import { ActivityIcon, CopyIcon, LogOutIcon, PanelLeftIcon, PlusIcon, SettingsIcon } from "lucide-react"
import { cn, DropdownMenuItem, DropdownMenuSeparator } from "babavoss/ui"
import type { ApiProjectSummary, ApiTaskSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { WorkspaceAvatar } from "./icons.tsx"
import { RightClickMenu } from "./right-click-menu.tsx"
import { RING } from "./skills/parts.tsx"
import { TabPill, Unfold } from "./tab-pill.tsx"
import { placeLabel } from "./workspaces.ts"

export interface StripTab {
  readonly task: ApiTaskSummary
  readonly title: string
}

/** Long enough to cross back over the edge by accident without the bar folding. */
const FOLD_DELAY_MS = 250

/** Open while the pointer or keyboard focus is in the bar, or while one of its menus is open. */
function useUnfolded() {
  const ref = useRef<HTMLDivElement | null>(null)
  const foldTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [pointed, setPointed] = useState(false)
  const [focused, setFocused] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const unfolded = pointed || focused || menuOpen

  const point = (inside: boolean) => {
    clearTimeout(foldTimer.current)
    if (inside) {
      setPointed(true)
    } else {
      foldTimer.current = setTimeout(() => setPointed(false), FOLD_DELAY_MS)
    }
  }

  useEffect(() => () => clearTimeout(foldTimer.current), [])

  // A finger never leaves, so a touch elsewhere folds the bar. A touch in a task's frame only shows as lost focus.
  useEffect(() => {
    if (!pointed) {
      return
    }
    const onOutside = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && !ref.current?.contains(e.target as Node)) {
        setPointed(false)
      }
    }
    const onBlur = () => {
      if (!ref.current?.matches(":hover")) {
        setPointed(false)
      }
    }
    document.addEventListener("pointerdown", onOutside)
    window.addEventListener("blur", onBlur)

    return () => {
      document.removeEventListener("pointerdown", onOutside)
      window.removeEventListener("blur", onBlur)
    }
  }, [pointed])

  return { ref, unfolded, point, setFocused, setMenuOpen }
}

export function TaskBar({
  homeActive,
  tabs,
  activeTaskId,
  workspace,
  callsElsewhere,
  onSelectHome,
  onSelectTab,
  onNewTab,
  onShowSkill,
  onExit,
}: {
  readonly homeActive: boolean
  readonly tabs: readonly StripTab[]
  readonly activeTaskId: string | null
  readonly workspace: ApiProjectSummary
  /** Host calls waiting for the person in other workspaces. */
  readonly callsElsewhere: number
  readonly onSelectHome: () => void
  readonly onSelectTab: (taskId: string) => void
  readonly onNewTab: (skill: string) => void
  readonly onShowSkill: (skill: string) => void
  readonly onExit: () => void
}) {
  const { heldCalls, unreadTasks, navigate, notify } = useStudio()
  const { ref, unfolded, point, setFocused, setMenuOpen } = useUnfolded()
  const label = placeLabel(workspace)
  const callWaits = heldCalls.length > 0 || callsElsewhere > 0
  const foldedUnread = !unfolded && tabs.some(({ task }) => task.taskId !== activeTaskId && unreadTasks.has(task.taskId))

  return (
    <div
      ref={ref}
      role="tablist"
      aria-label="Studio tasks"
      data-slot="task-bar"
      data-state={unfolded ? "unfolded" : "folded"}
      onPointerEnter={(e) => e.pointerType === "mouse" && point(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && point(false)}
      onFocus={(e) => e.currentTarget.contains(e.target) && e.target.matches(":focus-visible") && setFocused(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
      // Without a hover to unfold it, the first touch only unfolds.
      onClickCapture={(e) => {
        if (!unfolded && (e.nativeEvent as PointerEvent).pointerType === "touch") {
          e.preventDefault()
          e.stopPropagation()
          point(true)
        }
      }}
      className="no-scrollbar absolute bottom-3 left-3 z-30 flex h-8 max-w-[calc(100%-1.5rem)] items-center overflow-x-auto rounded-full bg-popover p-1 shadow-popover"
    >
      <RightClickMenu
        side="top"
        sideOffset={10}
        onOpenChange={setMenuOpen}
        className="relative shrink-0"
        menu={
          <>
            <DropdownMenuItem onSelect={() => navigate("/audit")}>
              <ActivityIcon aria-hidden />
              Audit
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate("/settings")}>
              <SettingsIcon aria-hidden />
              Settings
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                void navigator.clipboard?.writeText(workspace.path)
                notify(`Copied ${workspace.path}`)
              }}
            >
              <CopyIcon aria-hidden />
              Copy path
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onExit}>
              <LogOutIcon aria-hidden />
              Exit to workspaces
            </DropdownMenuItem>
          </>
        }
      >
        <button
          type="button"
          role="tab"
          aria-selected={homeActive}
          aria-label={`${label}, home`}
          aria-keyshortcuts="Shift+F10"
          title={`${label} · Home (⌘K)`}
          data-slot="home-tab"
          onClick={onSelectHome}
          className={cn("block cursor-pointer rounded-full", RING, "focus-visible:ring-inset")}
        >
          <WorkspaceAvatar
            name={label}
            className={cn(
              "size-6 rounded-full text-[9px] transition-colors",
              homeActive && unfolded ? "bg-foreground/[0.18]" : "hover:bg-foreground/[0.14]",
            )}
          />
          {(callWaits || foldedUnread) && (
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute top-0 right-0 size-1.5 rounded-full ring-2 ring-popover",
                callWaits ? "animate-pulse bg-destructive" : "bg-primary",
              )}
            />
          )}
        </button>
      </RightClickMenu>

      {tabs.map(({ task, title }) => {
        const active = task.taskId === activeTaskId

        return (
          <Unfold key={task.taskId} open={unfolded || active}>
            {/* The gap folds with its tab, so hidden tabs leave none behind. */}
            <span aria-hidden className="w-1 shrink-0" />
            <TabPill
              tab={task}
              active={active}
              variant="bar"
              folded={!unfolded}
              label={title}
              onSelect={onSelectTab}
              onMenuOpenChange={setMenuOpen}
              menuItems={
                <>
                  <DropdownMenuItem onSelect={() => onShowSkill(task.skill)}>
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
          </Unfold>
        )
      })}
    </div>
  )
}
