// One task as a tab: a pill in the task bar or a row in the skills list. A click selects it, a right click opens its menu

import type { ReactNode } from "react"
import {
  BookmarkPlusIcon,
  CopyIcon,
  ExternalLinkIcon,
  HistoryIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import {
  cn,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "babavoss/ui"
import type { ApiTaskSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { RightClickMenu } from "./right-click-menu.tsx"
import { RING } from "./skills/parts.tsx"
import { TaskAvatar } from "./task-avatar.tsx"

export function cleanTabTitle(tab: ApiTaskSummary): string {
  const raw = tab.title?.trim()
  if (!raw) {
    return tab.taskId
  }
  const escaped = tab.skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const stripped = raw.replace(new RegExp(`^${escaped}\\s*[:·—-]\\s*`, "i"), "").trim()

  return stripped || raw
}

function formatSnapAge(iso?: string): string {
  if (!iso) {
    return ""
  }
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) {
    return ""
  }
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (sec < 45) {
    return "now"
  }
  const mins = Math.floor(sec / 60)
  if (mins < 60) {
    return `${mins}m`
  }
  const hours = Math.floor(mins / 60)
  if (hours < 24) {
    return `${hours}h`
  }
  const days = Math.floor(hours / 24)

  return `${days}d`
}

/** Animates its content between no width and its own width, both of which stay in the page for the keyboard to reach. */
export function Unfold({ open, children }: { readonly open: boolean; readonly children: ReactNode }) {
  return (
    <span
      className={cn(
        "grid min-w-0 shrink-0 transition-[grid-template-columns,opacity] duration-200 ease-out motion-reduce:transition-none",
        open ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0",
      )}
    >
      <span className="flex min-w-0 overflow-hidden">{children}</span>
    </span>
  )
}

export function TabPill({
  tab,
  active = false,
  variant,
  label: labelOverride,
  meta,
  menuItems,
  folded = false,
  onMenuOpenChange,
  onSelect,
}: {
  readonly tab: ApiTaskSummary
  readonly active?: boolean
  /** `bar`: task-bar pill. `row`: full-width flat row. */
  readonly variant: "bar" | "row"
  /** Replaces the task title, e.g. with the skill name in the task bar. */
  readonly label?: string
  /** Optional muted right-side metadata shown on `row` tabs (e.g. gen or age). */
  readonly meta?: string
  /** Extra `DropdownMenuItem`s shown above the per-tab ones. */
  readonly menuItems?: ReactNode
  /** Shows a `bar` tab as its avatar alone. */
  readonly folded?: boolean
  readonly onMenuOpenChange?: (open: boolean) => void
  readonly onSelect: (taskId: string) => void
}) {
  const {
    unreadTasks,
    pendingTabIds,
    closingTabIds,
    snapshotsByTaskId,
    loadSnapshots,
    requestSaveSnapshot,
    restoreSnapshot,
    deleteSnapshot,
    resetTask,
    reloadTask,
    closeTask,
    deleteTask,
    notify,
  } = useStudio()

  const isClosed = tab.runtime === "closed" && !tab.open
  const isPending = pendingTabIds.has(tab.taskId)
  const isClosing = closingTabIds.has(tab.taskId)
  const isBusy = isPending || isClosing
  const isUnread = unreadTasks.has(tab.taskId)
  const taskTitle = cleanTabTitle(tab)
  const label = labelOverride ?? taskTitle
  const snapshots = snapshotsByTaskId[tab.taskId] ?? []
  const snapshotCount = snapshotsByTaskId[tab.taskId] ? snapshots.length : (tab.snapshotCount ?? 0)
  const bar = variant === "bar"

  const onMenu = (open: boolean) => {
    onMenuOpenChange?.(open)
    if (open) {
      void loadSnapshots(tab.taskId)
    }
  }

  const handleDismiss = () => {
    if (isClosed) {
      void deleteTask(tab.taskId)
    } else {
      void closeTask(tab.taskId)
    }
  }

  const dot =
    isUnread || tab.runtime === "headless" ? (
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          isUnread ? "bg-primary" : "bg-info",
          bar && "absolute top-0 right-0 ring-2 ring-popover",
        )}
      />
    ) : null

  const menu = (
    <>
      {menuItems}
      {menuItems && <DropdownMenuSeparator />}
      {!isClosed && (
        <DropdownMenuItem onSelect={() => requestSaveSnapshot(tab.taskId)}>
          <BookmarkPlusIcon aria-hidden />
          Save snapshot…
        </DropdownMenuItem>
      )}
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <HistoryIcon aria-hidden />
          Snapshots
          {snapshotCount > 0 && (
            <span className="ml-auto pl-2 font-mono text-badge text-muted-foreground tabular-nums">
              {snapshotCount}
            </span>
          )}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-h-64 min-w-56 overflow-y-auto">
          {snapshots.length === 0 ? (
            <DropdownMenuItem disabled>No snapshots yet</DropdownMenuItem>
          ) : (
            snapshots.map((snap) => (
              <DropdownMenuItem
                key={snap.id}
                onSelect={() => void restoreSnapshot(tab.taskId, snap.id)}
                className="group/snap gap-2"
              >
                <span className="min-w-0 flex-1 truncate">
                  {snap.label || snap.title || `gen ${snap.gen}`}
                </span>
                {snap.auto && (
                  <span className="shrink-0 font-mono text-badge text-subtle-foreground">
                    auto
                  </span>
                )}
                <span className="shrink-0 font-mono text-badge text-muted-foreground tabular-nums">
                  {formatSnapAge(snap.createdAt)}
                </span>
                <button
                  type="button"
                  aria-label={`Delete snapshot ${snap.id}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    void deleteSnapshot(tab.taskId, snap.id)
                  }}
                  className={cn(
                    "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover/snap:opacity-100 focus-visible:opacity-100",
                    RING,
                  )}
                >
                  <Trash2Icon className="size-2.5" aria-hidden />
                </button>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuItem onSelect={() => void resetTask(tab.taskId)}>
        <RotateCcwIcon aria-hidden />
        Reset (clean)
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {!isClosed && (
        <DropdownMenuItem onSelect={() => void reloadTask(tab.taskId)}>
          <RefreshCwIcon aria-hidden />
          Reload tab
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => window.open(tab.url, "_blank", "noopener")}>
        <ExternalLinkIcon aria-hidden />
        Pop out
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          void navigator.clipboard?.writeText(tab.taskId)
          notify(`Copied ${tab.taskId}`)
        }}
      >
        <CopyIcon aria-hidden />
        Copy taskId
      </DropdownMenuItem>
      {!isClosed && (
        <DropdownMenuItem onSelect={() => void closeTask(tab.taskId)}>
          <XIcon aria-hidden />
          Close tab
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        onSelect={() => void deleteTask(tab.taskId)}
      >
        <Trash2Icon aria-hidden />
        Delete saved state
      </DropdownMenuItem>
    </>
  )

  return (
    <RightClickMenu
      menu={menu}
      side={bar ? "top" : "bottom"}
      sideOffset={bar ? 10 : 2}
      disabled={isBusy}
      onOpenChange={onMenu}
      data-slot="tab-pill"
      data-task-id={tab.taskId}
      data-state={isClosing ? "closing" : isPending ? "opening" : isClosed ? "saved" : active ? "active" : "open"}
      aria-busy={isBusy || undefined}
      className={cn(
        "relative flex shrink-0 transition-colors",
        bar ? "h-6 max-w-48 rounded-full text-meta" : "h-7 w-full rounded-md text-meta",
        active
          ? cn("text-foreground", !folded && "bg-foreground/[0.1]")
          : cn(
              isClosed ? "text-muted-foreground" : "text-foreground/70",
              "hover:bg-foreground/[0.06] hover:text-foreground data-menu-open:bg-foreground/[0.06] data-menu-open:text-foreground",
            ),
        isBusy && "baba-shimmer pointer-events-none text-muted-foreground",
      )}
    >
      <button
        type="button"
        role={bar ? "tab" : undefined}
        aria-label={label}
        aria-selected={bar ? active : undefined}
        aria-keyshortcuts="Shift+F10"
        title={labelOverride && taskTitle !== tab.taskId ? `${label} · ${taskTitle} (${tab.taskId})` : `${label} (${tab.taskId})`}
        onClick={() => onSelect(tab.taskId)}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault()
            handleDismiss()
          }
        }}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          bar ? "rounded-full" : "gap-1.5 rounded-md pr-2 pl-1.5",
        )}
      >
        <span className="relative shrink-0">
          <TaskAvatar taskId={tab.taskId} muted={isClosed || isBusy} className={bar ? "size-6" : "size-4"} />
          {bar && dot}
        </span>
        {bar ? (
          <Unfold open={!folded}>
            <span className="truncate pr-2.5 pl-1.5">{label}</span>
          </Unfold>
        ) : (
          <>
            {dot}
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {meta && <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">{meta}</span>}
          </>
        )}
      </button>
    </RightClickMenu>
  )
}
