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
import type { ApiPageSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { RING } from "./skills/parts.tsx"

export function cleanTabTitle(tab: ApiPageSummary): string {
  const raw = tab.title?.trim()
  if (!raw) {
    return tab.pageId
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

function identiconCells(pageId: string): {
  readonly hue: number
  readonly cells: ReadonlyArray<readonly [number, number]>
} {
  const hash = hashSeed(pageId)
  const hue = hash % 360
  const cells: Array<readonly [number, number]> = []

  // 5x5 horizontally symmetric pixel pattern derived from deterministic hash bits.
  let bits = hash ^ hashSeed(`${pageId}:grid`)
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

/** Deterministic circular 5×5 symmetric pixel avatar derived from a tab's `pageId`: the one mark that identifies a tab. */
export function TabAvatar({
  pageId,
  muted = false,
  className,
}: {
  readonly pageId: string
  readonly muted?: boolean
  readonly className?: string
}) {
  const { hue, cells } = identiconCells(pageId)
  const bg = muted ? `oklch(0.28 0.015 ${hue})` : `oklch(0.28 0.055 ${hue})`
  const fg = muted ? `oklch(0.68 0.03 ${hue})` : `oklch(0.80 0.145 ${hue})`

  return (
    <svg
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      aria-hidden
      className={cn(
        "size-4 shrink-0 overflow-hidden rounded-full",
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
  menuItems,
  onSelect,
}: {
  readonly tab: ApiPageSummary
  readonly active?: boolean
  /** `bar`: a square, full-height task-bar tab for the header strip. `chip`: a small pill for the stash. */
  readonly variant?: "chip" | "bar"
  /** Replaces the page title, e.g. with the skill name in the header strip. */
  readonly label?: string
  /** Extra `DropdownMenuItem`s shown above the per-tab ones. */
  readonly menuItems?: ReactNode
  readonly onSelect: (pageId: string) => void
}) {
  const {
    unreadPages,
    pendingTabIds,
    closingTabIds,
    snapshotsByPageId,
    loadSnapshots,
    requestSaveSnapshot,
    restoreSnapshot,
    deleteSnapshot,
    resetPage,
    reloadPage,
    closePage,
    deletePage,
    notify,
  } = useStudio()

  const isClosed = tab.runtime === "closed"
  const isPending = pendingTabIds.has(tab.pageId)
  const isClosing = closingTabIds.has(tab.pageId)
  const isBusy = isPending || isClosing
  const isUnread = unreadPages.has(tab.pageId)
  const pageTitle = cleanTabTitle(tab)
  const label = labelOverride ?? pageTitle
  const snapshots = snapshotsByPageId[tab.pageId] ?? []
  const snapshotCount = snapshotsByPageId[tab.pageId] ? snapshots.length : (tab.snapshotCount ?? 0)
  const [menuOpen, setMenuOpen] = useState(false)
  const bar = variant === "bar"

  const setMenu = (open: boolean) => {
    setMenuOpen(open)
    if (open) {
      void loadSnapshots(tab.pageId)
    }
  }

  const handleDismiss = () => {
    if (isClosed) {
      void deletePage(tab.pageId)
    } else {
      void closePage(tab.pageId)
    }
  }

  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenu}>
      <div
        data-slot="tab-pill"
        data-page-id={tab.pageId}
        data-state={isClosing ? "closing" : isPending ? "opening" : isClosed ? "saved" : active ? "active" : "open"}
        aria-busy={isBusy || undefined}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!isBusy) {
            setMenu(true)
          }
        }}
        className={cn(
          "group/tab relative inline-flex max-w-48 shrink-0 items-center gap-1.5 text-meta transition-colors",
          bar ? "h-full px-2.5" : "h-6 rounded-full pr-2 pl-1",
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
              "relative z-10 grid size-4 shrink-0 cursor-pointer place-items-center rounded-full outline-none transition-shadow hover:ring-2 hover:ring-foreground/20 data-[state=open]:ring-2 data-[state=open]:ring-foreground/30",
              RING,
            )}
          >
            <TabAvatar pageId={tab.pageId} muted={isClosed || isBusy} />
          </button>
        </DropdownMenuTrigger>

        <button
          type="button"
          role={bar ? "tab" : undefined}
          aria-selected={bar ? active : undefined}
          title={labelOverride && pageTitle !== tab.pageId ? `${label} · ${pageTitle} (${tab.pageId})` : `${label} (${tab.pageId})`}
          onClick={() => onSelect(tab.pageId)}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onAuxClick={(e) => {
            if (e.button === 1) {
              e.preventDefault()
              handleDismiss()
            }
          }}
          // The `after` layer stretches the hit area over the whole tab; only the avatar sits above it.
          className={cn(
            "flex min-w-0 cursor-pointer items-center gap-1.5 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset",
            !bar && "after:rounded-full",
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
          <span className="truncate">{label}</span>
        </button>
      </div>

      {/* Strictly below the tab and flush with its left edge; the kit shifts it inward when it would leave the viewport. */}
      <DropdownMenuContent side="bottom" align="start" sideOffset={10} alignOffset={bar ? -10 : -4} className="min-w-48">
        {menuItems}
        {menuItems && <DropdownMenuSeparator />}
        {!isClosed && (
          <DropdownMenuItem onSelect={() => requestSaveSnapshot(tab.pageId)}>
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
                  onSelect={() => void restoreSnapshot(tab.pageId, snap.id)}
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
                      void deleteSnapshot(tab.pageId, snap.id)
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
        <DropdownMenuItem onSelect={() => void resetPage(tab.pageId)}>
          <RotateCcwIcon aria-hidden />
          Reset (clean)
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {!isClosed && (
          <DropdownMenuItem onSelect={() => void reloadPage(tab.pageId)}>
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
            void navigator.clipboard?.writeText(tab.pageId)
            notify(`Copied ${tab.pageId}`)
          }}
        >
          <CopyIcon aria-hidden />
          Copy pageId
        </DropdownMenuItem>
        {!isClosed && (
          <DropdownMenuItem onSelect={() => void closePage(tab.pageId)}>
            <XIcon aria-hidden />
            Close tab
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => void deletePage(tab.pageId)}
        >
          <Trash2Icon aria-hidden />
          Delete saved state
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
