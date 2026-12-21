// Shared TabPill chip for the header tab strip and the babavoss skill list, with pixel avatar (`TabAvatar`) that opens the per-tab menu

import { useState, type ReactNode } from "react"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "babavoss/ui"
import type { ApiTaskSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { RING } from "./skills/parts.tsx"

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

function hashSeed(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }

  return hash >>> 0
}

function identiconCells(taskId: string): {
  readonly hue: number
  readonly cells: ReadonlyArray<readonly [number, number]>
} {
  const hash = hashSeed(taskId)
  const hue = hash % 360
  const cells: Array<readonly [number, number]> = []

  // 5x5 horizontally symmetric pixel pattern derived from deterministic hash bits.
  let bits = hash ^ hashSeed(`${taskId}:grid`)
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      bits = Math.imul(bits ^ (bits >>> 13), 2246822507) >>> 0
      if ((bits & 1) === 1) {
        cells.push([col + 1, row + 1])
        if (col < 2) {
          cells.push([5 - col, row + 1])
        }
      }
    }
  }

  // Ensure sparse hashes still render a distinct balanced glyph.
  if (cells.length < 6) {
    cells.push([3, 2], [3, 3], [3, 4], [2, 3], [4, 3])
  }

  return { hue, cells }
}

/** Deterministic square 5×5 symmetric pixel avatar derived from a tab's `taskId`: the one mark that identifies a tab. */
export function TabAvatar({
  taskId,
  muted = false,
  className,
}: {
  readonly taskId: string
  readonly muted?: boolean
  readonly className?: string
}) {
  const { hue, cells } = identiconCells(taskId)
  const bg = muted ? `oklch(0.28 0.015 ${hue})` : `oklch(0.28 0.055 ${hue})`
  const fg = muted ? `oklch(0.68 0.03 ${hue})` : `oklch(0.80 0.145 ${hue})`

  return (
    <svg
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      aria-hidden
      className={cn(
        "size-4 shrink-0 overflow-hidden rounded-[3px]",
        muted && "opacity-65",
        className,
      )}
      style={{ backgroundColor: bg }}
    >
      {cells.map(([x, y], i) => (
        <rect key={`${x}-${y}-${i}`} x={x} y={y} width={1} height={1} fill={fg} />
      ))}
    </svg>
  )
}

/** Shared pill-chip tab used in both the header tab strip and the babavoss skill list. */
export function TabPill({
  tab,
  active = false,
  variant = "chip",
  label: labelOverride,
  meta,
  menuItems,
  onSelect,
}: {
  readonly tab: ApiTaskSummary
  readonly active?: boolean
  /** `bar`: full-height task-bar tab. `row`: full-width flat menu row. `chip`: compact stashed chip. */
  readonly variant?: "chip" | "bar" | "row"
  /** Replaces the task title, e.g. with the skill name in the header strip. */
  readonly label?: string
  /** Optional muted right-side metadata shown on `row` tabs (e.g. gen or age). */
  readonly meta?: string
  /** Extra `DropdownMenuItem`s shown above the per-tab ones. */
  readonly menuItems?: ReactNode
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
  const [menuOpen, setMenuOpen] = useState(false)
  const bar = variant === "bar"
  const row = variant === "row"

  const setMenu = (open: boolean) => {
    setMenuOpen(open)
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

  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenu}>
      <div
        data-slot="tab-pill"
        data-task-id={tab.taskId}
        data-state={isClosing ? "closing" : isPending ? "opening" : isClosed ? "saved" : active ? "active" : "open"}
        aria-busy={isBusy || undefined}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!isBusy) {
            setMenu(true)
          }
        }}
        className={cn(
          "group/tab relative items-center transition-colors",
          bar
            ? "inline-flex h-full max-w-52 shrink-0 gap-2 rounded-none pr-3.5 pl-2.5 text-body"
            : row
              ? "flex h-7 w-full shrink-0 gap-1.5 rounded-none pr-2 pl-1.5 text-meta"
              : "inline-flex h-6 max-w-48 shrink-0 gap-1.5 rounded-[5px] pr-2 pl-1 text-meta",
          active
            ? "bg-foreground/[0.08] text-foreground"
            : isClosed
              ? "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
              : "text-foreground/70 hover:bg-foreground/[0.05] hover:text-foreground",
          isBusy && "baba-shimmer pointer-events-none text-muted-foreground",
        )}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`${label} tab menu`}
            disabled={isBusy}
            className={cn(
              "relative z-10 grid shrink-0 cursor-pointer place-items-center outline-none transition-shadow hover:ring-2 hover:ring-foreground/20 data-[state=open]:ring-2 data-[state=open]:ring-foreground/30",
              bar ? "size-5 rounded-[4px]" : "size-4 rounded-[3px]",
              RING,
            )}
          >
            <TabAvatar
              taskId={tab.taskId}
              muted={isClosed || isBusy}
              className={bar ? "size-5 rounded-[4px]" : undefined}
            />
          </button>
        </DropdownMenuTrigger>

        <button
          type="button"
          role={bar ? "tab" : undefined}
          aria-selected={bar ? active : undefined}
          title={labelOverride && taskTitle !== tab.taskId ? `${label} · ${taskTitle} (${tab.taskId})` : `${label} (${tab.taskId})`}
          onClick={() => onSelect(tab.taskId)}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onAuxClick={(e) => {
            if (e.button === 1) {
              e.preventDefault()
              handleDismiss()
            }
          }}
          // The `after` layer stretches the hit area over the whole tab; only the avatar sits above it.
          className={cn(
            "flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset",
            row && "self-stretch",
            !bar && !row && "after:rounded-[5px]",
          )}
        >
          {(isUnread || tab.runtime === "headless") && (
            <span
              aria-hidden
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                isUnread ? "bg-primary" : "bg-info",
              )}
            />
          )}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {row && meta && (
            <span className="ml-auto shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">
              {meta}
            </span>
          )}
        </button>
      </div>

      {/* Opens upward for tabs in the bottom task bar, downward for Start Menu rows; flush with the tab's left edge. */}
      <DropdownMenuContent
        side={bar ? "top" : "bottom"}
        align="start"
        sideOffset={bar ? 10 : row ? 6 : 4}
        alignOffset={bar ? -10 : row ? -6 : -4}
        className="min-w-48"
      >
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
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
