// Single gliding hover sneak-peek card for rail skill icons with lazy snapshot history, restore, save, reset, and promptware link

import { useEffect, useState, type ReactNode } from "react"
import { BookOpenIcon, BookmarkPlusIcon, HistoryIcon, RotateCcwIcon, Trash2Icon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { PageSnapshotMeta, PageRuntimeKind } from "../sdk/contracts/index.ts"
import { RING } from "./skills/parts.tsx"

export interface PeekSkillData {
  readonly skill: string
  readonly title: string
  readonly description: string
  readonly icon: ReactNode
  readonly runtime: PageRuntimeKind
  readonly hasSave: boolean
  readonly gen: number
  readonly updatedAt?: string
  readonly snapshotCount: number
  readonly snapshots?: readonly PageSnapshotMeta[]
}

function formatAge(iso?: string): string {
  if (!iso) {
    return ""
  }
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) {
    return ""
  }
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (sec < 45) {
    return "just now"
  }
  const mins = Math.floor(sec / 60)
  if (mins < 60) {
    return `${mins}m ago`
  }
  const hours = Math.floor(mins / 60)
  if (hours < 24) {
    return `${hours}h ago`
  }
  const days = Math.floor(hours / 24)
  if (days < 14) {
    return `${days}d ago`
  }

  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

export function SkillSneakPeek({
  data,
  anchorY,
  side,
  reducedMotion,
  visible,
  onMouseEnter,
  onMouseLeave,
  onOpenPromptware,
  onLoadSnapshots,
  onSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onReset,
}: {
  readonly data: PeekSkillData | null
  readonly anchorY: number
  readonly side: "left" | "right"
  readonly reducedMotion: boolean
  readonly visible: boolean
  readonly onMouseEnter: () => void
  readonly onMouseLeave: () => void
  readonly onOpenPromptware: (skill: string) => void
  readonly onLoadSnapshots: (skill: string) => void
  readonly onSaveSnapshot: (skill: string) => void
  readonly onRestoreSnapshot: (skill: string, snapshotId: string) => void
  readonly onDeleteSnapshot: (skill: string, snapshotId: string) => void
  readonly onReset: (skill: string) => void
}) {
  const [expandedSkill, setExpandedSkill] = useState<string | null>(null)

  useEffect(() => {
    if (!visible) {
      setExpandedSkill(null)
    }
  }, [visible])

  if (!data) {
    return null
  }

  const expanded = expandedSkill === data.skill
  const isLive = data.runtime !== "closed"
  const canMutateState = isLive || data.hasSave
  const age = formatAge(data.updatedAt)
  const clampedY = Math.max(8, Math.min(anchorY - 12, typeof window !== "undefined" ? window.innerHeight - (expanded ? 280 : 160) : anchorY))
  const statusLabel =
    data.runtime === "browser"
      ? "open"
      : data.runtime === "headless"
        ? "headless"
        : data.hasSave
          ? age
            ? `saved · ${age}`
            : "saved"
          : "clean"
  const statusTone =
    data.runtime === "browser"
      ? "text-primary bg-primary/12"
      : data.runtime === "headless"
        ? "text-info bg-info/12"
        : data.hasSave
          ? "text-muted-foreground bg-foreground/[0.06]"
          : "text-subtle-foreground bg-well"

  const snapshots = data.snapshots ?? []
  const count = data.snapshots ? snapshots.length : data.snapshotCount

  return (
    <div
      role="region"
      aria-label={`${data.skill} quick preview`}
      data-slot="skill-sneak-peek"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        transform: `translate3d(0, ${Math.round(clampedY)}px, 0)`,
      }}
      className={cn(
        "fixed top-0 z-40 w-68",
        side === "right" ? "right-11 pr-2" : "left-11 pl-2",
        visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        !reducedMotion && "transition-[transform,opacity] duration-150 ease-out",
      )}
    >
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-popover p-2.5 text-popover-foreground shadow-popover">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden
              className={cn(
                "inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-well [&_svg]:size-3",
                data.runtime === "browser" ? "text-primary" : data.runtime === "headless" ? "text-info" : "text-muted-foreground",
              )}
            >
              {data.icon}
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-body font-medium leading-tight text-foreground">{data.skill}</span>
              {(isLive || data.hasSave) && (
                <span className="truncate font-mono text-badge leading-tight text-subtle-foreground tabular-nums">
                  {data.title && data.title.toLowerCase() !== data.skill.toLowerCase() ? `${data.title} · ` : ""}
                  gen {data.gen}
                </span>
              )}
            </div>
          </div>
          <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 font-mono text-badge leading-none tabular-nums", statusTone)}>
            {statusLabel}
          </span>
        </div>

        {data.description && (
          <p className="line-clamp-2 text-meta leading-snug text-muted-foreground">{data.description}</p>
        )}

        <div className="flex items-center gap-1 border-t border-border-subtle pt-1.5">
          <button
            type="button"
            onClick={() => onOpenPromptware(data.skill)}
            className={cn(
              "inline-flex h-6 cursor-pointer items-center gap-1 rounded-sm px-1.5 text-badge text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              RING,
            )}
          >
            <BookOpenIcon className="size-3" aria-hidden />
            <span>Promptware</span>
          </button>

          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => {
              if (expanded) {
                setExpandedSkill(null)
              } else {
                setExpandedSkill(data.skill)
                onLoadSnapshots(data.skill)
              }
            }}
            className={cn(
              "inline-flex h-6 cursor-pointer items-center gap-1 rounded-sm px-1.5 text-badge transition-colors hover:bg-accent hover:text-foreground",
              expanded ? "bg-accent text-foreground" : "text-muted-foreground",
              RING,
            )}
          >
            <HistoryIcon className="size-3" aria-hidden />
            <span>Snapshots</span>
            {count > 0 && <span className="font-mono tabular-nums opacity-75">{count}</span>}
          </button>

          {canMutateState && (
            <button
              type="button"
              title="Reset to clean state (auto-snapshots current state first)"
              onClick={() => onReset(data.skill)}
              className={cn(
                "ml-auto inline-flex h-6 cursor-pointer items-center gap-1 rounded-sm px-1.5 text-badge text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                RING,
              )}
            >
              <RotateCcwIcon className="size-3" aria-hidden />
              <span>Reset</span>
            </button>
          )}
        </div>

        {expanded && (
          <div className="flex flex-col gap-1 border-t border-border-subtle pt-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-badge font-medium text-subtle-foreground">History</span>
              {canMutateState && (
                <button
                  type="button"
                  onClick={() => onSaveSnapshot(data.skill)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 text-badge text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                    RING,
                  )}
                >
                  <BookmarkPlusIcon className="size-3" aria-hidden />
                  <span>Save</span>
                </button>
              )}
            </div>

            {snapshots.length === 0 ? (
              <p className="px-1 py-1 text-badge text-subtle-foreground">No snapshots yet</p>
            ) : (
              <div className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
                {snapshots.map((snap) => (
                  <div key={snap.id} className="group/snap flex items-center gap-1 rounded-sm pr-1 hover:bg-accent/70">
                    <button
                      type="button"
                      onClick={() => onRestoreSnapshot(data.skill, snap.id)}
                      className={cn("flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm px-1.5 py-1 text-start", RING)}
                    >
                      <span className="min-w-0 flex-1 truncate text-badge text-foreground">
                        {snap.label || snap.title || `gen ${snap.gen}`}
                      </span>
                      {snap.auto && <span className="shrink-0 font-mono text-badge text-subtle-foreground">auto</span>}
                      <span className="shrink-0 font-mono text-badge text-muted-foreground tabular-nums">
                        {formatAge(snap.createdAt) || `g${snap.gen}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete snapshot ${snap.id}`}
                      onClick={() => onDeleteSnapshot(data.skill, snap.id)}
                      className={cn(
                        "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover/snap:opacity-100 focus-visible:opacity-100",
                        RING,
                      )}
                    >
                      <Trash2Icon className="size-2.5" aria-hidden />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
