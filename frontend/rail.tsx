// Rail-first 44px Activity Bar: Workspace switcher, reorderable UI skills with gliding Sneak Peek + snapshot ContextMenu, bottom tools, and Host status dot

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import {
  BookOpenIcon,
  BookmarkPlusIcon,
  ExternalLinkIcon,
  LogOutIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCcwIcon,
} from "lucide-react"
import {
  Button,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "babavoss/ui"
import type { PageRuntimeKind, PageSnapshotMeta } from "../sdk/contracts/index.ts"
import { SkillSneakPeek, type PeekSkillData } from "./skill-peek.tsx"
import { WorkspaceRailHomeButton } from "./workspace-switcher.tsx"

export interface RailSkillEntry {
  readonly id: string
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
  readonly unread?: boolean
  readonly popoutUrl?: string
  readonly onOpenUI: () => void
  readonly onOpenPromptware: () => void
  readonly onLoadSnapshots: () => void
  readonly onSaveSnapshot: (label?: string) => void
  readonly onRestoreSnapshot: (snapshotId: string) => void
  readonly onDeleteSnapshot: (snapshotId: string) => void
  readonly onReset: () => void
  readonly onReload?: () => void
  readonly onSleep?: () => void
}

function moved(order: readonly string[], id: string, to: number): string[] {
  if (!order.includes(id)) {
    return [...order]
  }
  const rest = order.filter((item) => item !== id)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)

  return rest
}

function formatSnapAge(iso: string): string {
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

export function Rail({
  items,
  activeSkillId,
  studioActive,
  side,
  reducedMotion,
  onReorder,
  onNavigate,
}: {
  readonly items: readonly RailSkillEntry[]
  readonly activeSkillId: string
  readonly studioActive: boolean
  readonly side: "left" | "right"
  readonly reducedMotion: boolean
  readonly onReorder: (ids: string[]) => void
  readonly onNavigate: (to: string) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: string; shifts: Record<string, number> } | null>(null)
  const gestureRef = useRef<{ abort: () => void; swallow: boolean }>({ abort: () => {}, swallow: false })
  const [peekSkill, setPeekSkill] = useState<string | null>(null)
  const [peekY, setPeekY] = useState(0)
  const [peekVisible, setPeekVisible] = useState(false)
  const closePeekTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [saveDialogSkill, setSaveDialogSkill] = useState<string | null>(null)
  const [saveLabel, setSaveLabel] = useState("")

  const itemIdsKey = items.map((i) => i.id).join("\n")

  useEffect(() => () => gestureRef.current.abort(), [itemIdsKey])
  useEffect(() => () => {
    if (closePeekTimerRef.current) {
      clearTimeout(closePeekTimerRef.current)
    }
  }, [])

  const cancelPeekClose = () => {
    if (closePeekTimerRef.current) {
      clearTimeout(closePeekTimerRef.current)
      closePeekTimerRef.current = undefined
    }
  }

  const hidePeekImmediate = () => {
    cancelPeekClose()
    setPeekVisible(false)
  }

  const schedulePeekClose = () => {
    cancelPeekClose()
    closePeekTimerRef.current = setTimeout(() => {
      setPeekVisible(false)
    }, 120)
  }

  const showPeekFor = (item: RailSkillEntry, target: HTMLElement) => {
    if (drag) {
      return
    }
    cancelPeekClose()
    const rect = target.getBoundingClientRect()
    setPeekSkill(item.skill)
    setPeekY(rect.top)
    setPeekVisible(true)
  }

  const activePeekItem = peekSkill ? items.find((i) => i.skill === peekSkill) ?? null : null
  const peekData: PeekSkillData | null = activePeekItem
    ? {
        skill: activePeekItem.skill,
        title: activePeekItem.title,
        description: activePeekItem.description,
        icon: activePeekItem.icon,
        runtime: activePeekItem.runtime,
        hasSave: activePeekItem.hasSave,
        gen: activePeekItem.gen,
        updatedAt: activePeekItem.updatedAt,
        snapshotCount: activePeekItem.snapshotCount,
        snapshots: activePeekItem.snapshots,
      }
    : null

  const onPointerDown = (event: ReactPointerEvent) => {
    const element = listRef.current
    const pillEl = (event.target as HTMLElement).closest<HTMLElement>("[data-rail-pill]")
    const id = pillEl?.dataset.railPill

    if (!element || !id || event.button !== 0 || !event.isPrimary || event.pointerType === "touch") {
      return
    }

    const draggable = [...element.querySelectorAll<HTMLElement>("[data-rail-pill]")]
    const ids = draggable.map((el) => el.dataset.railPill!)
    const from = ids.indexOf(id)

    if (from < 0 || draggable.length < 2) {
      return
    }

    const rects = draggable.map((el) => el.getBoundingClientRect())
    const own = rects[from]!
    const height = own.bottom - own.top
    const gap = rects[from + 1] ? rects[from + 1]!.top - own.bottom : rects[from - 1] ? own.top - rects[from - 1]!.bottom : 4
    const spanTop = rects[0]!.top
    const spanBottom = rects[rects.length - 1]!.bottom
    let live = false
    let cancelled = false
    let to = from

    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId || cancelled) {
        return
      }
      if (!live) {
        if (Math.abs(e.clientY - event.clientY) < 4) {
          return
        }
        live = true
        hidePeekImmediate()
        try {
          element.setPointerCapture(e.pointerId)
        } catch {
          // Ignore capture errors
        }
      }
      const dy = Math.max(spanTop - own.top, Math.min(spanBottom - own.bottom, e.clientY - event.clientY))
      const top = own.top + dy
      const bottom = own.bottom + dy
      to = from
      const shifts: Record<string, number> = {}

      for (let i = 0; i < rects.length; i += 1) {
        const key = ids[i]!

        if (i === from) {
          shifts[key] = dy
        } else if (i > from && bottom > (rects[i]!.top + rects[i]!.bottom) / 2) {
          shifts[key] = -(height + gap)
          to += 1
        } else if (i < from && top < (rects[i]!.top + rects[i]!.bottom) / 2) {
          shifts[key] = height + gap
          to -= 1
        } else {
          shifts[key] = 0
        }
      }
      setDrag({ id, shifts })
    }

    const finish = (drop: boolean) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", lose)
      window.removeEventListener("keydown", onKey)
      gestureRef.current.abort = () => {}
      if (live) {
        gestureRef.current.swallow = true
        setTimeout(() => {
          gestureRef.current.swallow = false
        }, 0)
      }
      setDrag(null)
      if (drop && live && !cancelled && to !== from) {
        onReorder(moved(ids, id, to))
      }
    }

    const up = (e: PointerEvent) => {
      if (e.pointerId === event.pointerId) {
        finish(true)
      }
    }
    const lose = () => finish(false)
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && live) {
        cancelled = true
        finish(false)
      }
    }

    gestureRef.current.abort = lose
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", lose)
    window.addEventListener("keydown", onKey)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : event.key === "Home" ? "first" : event.key === "End" ? "last" : null

    if (!step || items.length === 0) {
      return
    }
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])]
    const current = (event.target as HTMLElement).closest<HTMLElement>("[data-rail-id]")?.dataset.railId ?? activeSkillId
    const idx = items.findIndex((i) => i.id === current)
    const nextIdx = step === "first" ? 0 : step === "last" ? items.length - 1 : (((idx < 0 ? 0 : idx + step) % items.length) + items.length) % items.length
    const next = items[nextIdx]

    if (!next) {
      return
    }
    event.preventDefault()
    if (next.id !== activeSkillId) {
      next.onOpenUI()
    }
    buttons[nextIdx]?.focus()
  }

  const openSaveDialog = (skill: string) => {
    hidePeekImmediate()
    setSaveLabel("")
    setSaveDialogSkill(skill)
  }

  const submitSaveDialog = () => {
    if (!saveDialogSkill) {
      return
    }
    const item = items.find((i) => i.skill === saveDialogSkill)
    const trimmed = saveLabel.trim()
    item?.onSaveSnapshot(trimmed || undefined)
    setSaveDialogSkill(null)
    setSaveLabel("")
  }

  return (
    <>
      <nav
        aria-label="Tabs"
        data-rail={side}
        className={cn(
          "relative z-20 flex w-11 shrink-0 flex-col items-center bg-sidebar",
          side === "right" ? "border-l border-border" : "border-r border-border",
        )}
      >
        {/* Top: Workspace avatar Home button */}
        <div className="flex h-bar w-full shrink-0 items-center justify-center">
          <WorkspaceRailHomeButton active={studioActive} side={side} onSelect={() => onNavigate("/")} />
        </div>

        {/* Middle: Workspace UI skills (singleton per workspace + skill) */}
        <div
          ref={listRef}
          role="tablist"
          aria-label="Skills"
          aria-orientation="vertical"
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onScroll={hidePeekImmediate}
          onClickCapture={(e) => {
            if (!gestureRef.current.swallow) {
              return
            }
            e.stopPropagation()
            e.preventDefault()
          }}
          className={cn(
            drag && "cursor-grabbing select-none",
            "no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto overscroll-y-contain pt-1 pb-2",
          )}
        >
          {items.map((item) => {
            const active = item.id === activeSkillId
            const lifted = drag?.id === item.id
            const shift = drag?.shifts[item.id] ?? 0
            const isLive = item.runtime !== "closed"
            const canMutateState = isLive || item.hasSave
            const snapshots = item.snapshots ?? []

            const pill = (
              <div
                data-rail-pill={item.id}
                className={cn(
                  "relative grid shrink-0 place-items-center",
                  lifted && "z-30 rounded-full bg-sidebar shadow-md ring-1 ring-foreground/10",
                )}
                style={
                  drag
                    ? {
                        transform: `translateY(${shift}px)`,
                        ...(!lifted && !reducedMotion ? { transition: "transform 150ms ease" } : {}),
                      }
                    : undefined
                }
              >
                <button
                  type="button"
                  role="tab"
                  data-rail-id={item.id}
                  data-active={active || undefined}
                  aria-selected={active}
                  aria-label={item.skill}
                  tabIndex={active ? 0 : -1}
                  onMouseEnter={(e) => showPeekFor(item, e.currentTarget)}
                  onMouseLeave={schedulePeekClose}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(":focus-visible")) {
                      showPeekFor(item, e.currentTarget)
                    }
                  }}
                  onBlur={schedulePeekClose}
                  onClick={() => {
                    hidePeekImmediate()
                    item.onOpenUI()
                  }}
                  onMouseDown={(e) => item.onSleep && e.button === 1 && e.preventDefault()}
                  onAuxClick={(e) => {
                    if (item.onSleep && e.button === 1) {
                      e.preventDefault()
                      hidePeekImmediate()
                      item.onSleep()
                    }
                  }}
                  className={cn(
                    "relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 [&_svg:not([class*='size-'])]:size-3.5",
                    active
                      ? "bg-foreground/11 text-foreground"
                      : isLive
                        ? "text-foreground/85 hover:bg-foreground/6 hover:text-foreground"
                        : item.hasSave
                          ? "text-muted-foreground hover:bg-foreground/6 hover:text-foreground"
                          : "text-muted-foreground/45 hover:bg-foreground/4 hover:text-muted-foreground",
                  )}
                >
                  <span className="grid size-full shrink-0 place-items-center rounded-full">{item.icon}</span>
                </button>
                {(item.unread || isLive || item.hasSave) && (
                  <span aria-hidden className="pointer-events-none absolute inset-0 z-20 size-7">
                    <span
                      className={cn(
                        "absolute top-0.5 right-0.5 size-1.5 rounded-full ring-2 ring-sidebar",
                        item.unread
                          ? "bg-primary"
                          : item.runtime === "headless"
                            ? "bg-info"
                            : item.runtime === "browser"
                              ? "bg-primary/80"
                              : "bg-foreground/30",
                      )}
                    />
                  </span>
                )}
              </div>
            )

            return (
              <ContextMenu
                key={item.id}
                onOpenChange={(open) => {
                  if (open) {
                    hidePeekImmediate()
                    item.onLoadSnapshots()
                  }
                }}
              >
                <ContextMenuTrigger asChild>{pill}</ContextMenuTrigger>
                <ContextMenuContent className="min-w-48">
                  <ContextMenuItem onSelect={() => item.onOpenUI()}>
                    <PlayIcon aria-hidden />
                    {active ? "Focus UI" : "Open UI"}
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => item.onOpenPromptware()}>
                    <BookOpenIcon aria-hidden />
                    Open promptware
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem disabled={!canMutateState} onSelect={() => openSaveDialog(item.skill)}>
                    <BookmarkPlusIcon aria-hidden />
                    Save snapshot…
                  </ContextMenuItem>
                  <ContextMenuSub>
                    <ContextMenuSubTrigger>
                      Snapshots
                      {snapshots.length > 0 && (
                        <span className="ml-auto pl-2 font-mono text-badge text-muted-foreground tabular-nums">
                          {snapshots.length}
                        </span>
                      )}
                    </ContextMenuSubTrigger>
                    <ContextMenuSubContent className="max-h-64 min-w-52 overflow-y-auto">
                      {snapshots.length === 0 ? (
                        <ContextMenuItem disabled>No snapshots yet</ContextMenuItem>
                      ) : (
                        snapshots.map((snap) => (
                          <ContextMenuItem
                            key={snap.id}
                            onSelect={() => item.onRestoreSnapshot(snap.id)}
                            className="gap-2"
                          >
                            <span className="min-w-0 flex-1 truncate">
                              {snap.label || snap.title || `gen ${snap.gen}`}
                            </span>
                            {snap.auto && <span className="shrink-0 font-mono text-badge text-subtle-foreground">auto</span>}
                            <span className="shrink-0 font-mono text-badge text-muted-foreground tabular-nums">
                              {formatSnapAge(snap.createdAt)}
                            </span>
                          </ContextMenuItem>
                        ))
                      )}
                    </ContextMenuSubContent>
                  </ContextMenuSub>
                  <ContextMenuItem disabled={!canMutateState} onSelect={() => item.onReset()}>
                    <RotateCcwIcon aria-hidden />
                    Reset (clean)
                  </ContextMenuItem>
                  {(item.onReload || item.popoutUrl || item.onSleep) && <ContextMenuSeparator />}
                  {item.onReload && (
                    <ContextMenuItem onSelect={item.onReload}>
                      <RefreshCwIcon aria-hidden />
                      Reload page
                    </ContextMenuItem>
                  )}
                  {item.popoutUrl && (
                    <ContextMenuItem onSelect={() => window.open(item.popoutUrl, "_blank", "noopener")}>
                      <ExternalLinkIcon aria-hidden />
                      Pop out
                    </ContextMenuItem>
                  )}
                  {item.onSleep && (
                    <ContextMenuItem onSelect={item.onSleep}>
                      <LogOutIcon aria-hidden />
                      Sleep tab
                    </ContextMenuItem>
                  )}
                </ContextMenuContent>
              </ContextMenu>
            )
          })}
        </div>
      </nav>

      <SkillSneakPeek
        data={peekData}
        anchorY={peekY}
        side={side}
        reducedMotion={reducedMotion}
        visible={peekVisible && !drag}
        onMouseEnter={cancelPeekClose}
        onMouseLeave={schedulePeekClose}
        onOpenPromptware={(skill) => {
          hidePeekImmediate()
          onNavigate(`/skills/${encodeURIComponent(skill)}`)
        }}
        onLoadSnapshots={(skill) => {
          items.find((i) => i.skill === skill)?.onLoadSnapshots()
        }}
        onSaveSnapshot={(skill) => openSaveDialog(skill)}
        onRestoreSnapshot={(skill, snapshotId) => {
          hidePeekImmediate()
          items.find((i) => i.skill === skill)?.onRestoreSnapshot(snapshotId)
        }}
        onDeleteSnapshot={(skill, snapshotId) => {
          items.find((i) => i.skill === skill)?.onDeleteSnapshot(snapshotId)
        }}
        onReset={(skill) => {
          hidePeekImmediate()
          items.find((i) => i.skill === skill)?.onReset()
        }}
      />

      <Dialog open={saveDialogSkill !== null} onOpenChange={(open) => !open && setSaveDialogSkill(null)}>
        <DialogContent className="max-w-sm p-4">
          <DialogHeader>
            <DialogTitle className="text-body font-semibold">
              Save snapshot · {saveDialogSkill}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submitSaveDialog()
            }}
            className="flex flex-col gap-3"
          >
            <Input
              autoFocus
              value={saveLabel}
              onChange={(e) => setSaveLabel(e.target.value)}
              placeholder="Optional label (e.g. Before refactor)"
            />
            <DialogFooter>
              <Button type="button" size="sm" variant="ghost" onClick={() => setSaveDialogSkill(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save snapshot
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
