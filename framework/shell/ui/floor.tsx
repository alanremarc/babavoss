// The Eyes floor control & turn-history popover, plus the inline Take-Control confirm banner.
// Keeps floor status ("Your turn" / "Agent editing" / "You took control"), 1-click Take control, and atomic turn-level
// Undo / Redo / Reset + version jumps tucked behind the leading Eyes button without adding chrome to the page.
import { useEffect, useState } from "react"
import { HandIcon, Redo2Icon, RotateCcwIcon, SettingsIcon, Undo2Icon } from "lucide-react"
import type { OwnerSnapshot, PastSummary } from "../../core/index.ts"
import { cn } from "../../kit/cn.ts"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../../kit/components/alert"
import { Button } from "../../kit/components/button"
import { Popover, PopoverContent, PopoverTrigger } from "../../kit/components/popover"
import type { Rail as Placed } from "../settings/src/settings.ts"
import { Logo } from "./mark.tsx"
import type { Standing } from "./turn.ts"

const undoLabel = (past: PastSummary | undefined): string => {
  if (!past) return "Undo"
  if (past.open) {
    const edits = `${past.open.ops} ${past.open.ops === 1 ? "edit" : "edits"}`

    return past.open.by === "agent" ? `Undo agent turn (${edits})` : `Undo your edits (${edits})`
  }
  const head = past.list.find((v) => v.n === past.head)

  if (!head || head.n === 0) return "Undo"

  return head.by === "agent" ? `Undo agent turn (${head.ops})` : `Undo your edits (${head.ops})`
}

const canUndo = (past: PastSummary | undefined): boolean => {
  if (!past) return false
  if (past.open) return true

  return past.head !== undefined && past.list.some((v) => v.n < past.head!)
}

const canRedo = (past: PastSummary | undefined): boolean => {
  if (!past || past.open || past.head === undefined) return false

  return past.list.some((v) => v.n > past.head!)
}

const canReset = (past: PastSummary | undefined): boolean => {
  if (!past) return false

  return Boolean(past.open) || (past.head !== undefined && past.head > 0)
}

/** Leading Eyes button with a compact popover showing floor ownership, 1-click Undo/Redo/Reset, and version jumps. */
export function FloorMenu({
  placed,
  standing,
  animate,
  lost,
  health,
  active,
  activeLabel,
  owners,
  past,
  onOpen,
  onTake,
  onUndo,
  onRedo,
  onReset,
  onGoto,
  onJump,
  onSettings,
}: {
  placed: Placed
  standing: Standing
  animate: boolean
  lost?: string
  health?: string
  active?: string
  activeLabel?: string
  owners: OwnerSnapshot
  past?: PastSummary
  onOpen: () => void
  onTake: (slot: string) => void
  onUndo: () => void
  onRedo: () => void
  onReset: () => void
  onGoto: (n: number) => void
  onJump: (slot: string) => void
  onSettings: () => void
}) {
  const [open, setOpen] = useState(false)
  const activeOwner = active ? owners[active] : undefined
  const otherAgentSlots = Object.entries(owners).filter(([slot, entry]) => slot !== active && entry.owner === "agent")
  const hasPast = Boolean(active && past && (past.list.length > 0 || past.open))

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) onOpen()
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={lost ?? standing.said}
          title={lost ?? standing.said}
          data-floor-trigger
          className={cn(
            "relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none [--mark-diameter:--spacing(7)] hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60",
            open && "bg-foreground/11 text-foreground",
            !open && standing.state === "working" && !lost && "bg-foreground/4 text-foreground"
          )}
        >
          <Logo standing={standing} animate={animate} lost={!!lost} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={placed.side === "top" ? "bottom" : "top"}
        align="start"
        sideOffset={8}
        className="flex w-72 flex-col gap-3 p-3 text-body"
      >
        {(lost || health) && (
          <div className="rounded-md bg-muted/60 px-2.5 py-1.5 text-meta text-muted-foreground">
            {lost ?? health}
          </div>
        )}

        {/* Active tab floor status */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-meta font-medium text-muted-foreground">{activeLabel ?? "Session"}</span>
            {activeOwner?.owner === "agent" ? (
              <span className="rounded-full bg-primary/14 px-2 py-0.5 text-[11px] font-medium text-primary">
                Agent editing · {activeOwner.edits} {activeOwner.edits === 1 ? "edit" : "edits"}
              </span>
            ) : activeOwner?.owner === "person" && activeOwner.reclaimed ? (
              <span className="rounded-full bg-foreground/8 px-2 py-0.5 text-[11px] font-medium text-foreground">You took control</span>
            ) : (
              <span className="text-meta text-muted-foreground">Your turn</span>
            )}
          </div>

          {active && activeOwner?.owner === "agent" && (
            <Button size="sm" className="w-full" onClick={() => onTake(active)}>
              <HandIcon className="size-3.5" aria-hidden />
              Take control
            </Button>
          )}
          {active && activeOwner?.owner === "person" && activeOwner.reclaimed && (
            <p className="text-meta text-muted-foreground">The agent is paused on this tab until you tell it to continue.</p>
          )}
        </div>

        {/* Other tabs currently held by agent */}
        {otherAgentSlots.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5">
            <span className="text-meta text-muted-foreground">Agent active elsewhere</span>
            {otherAgentSlots.map(([slot, entry]) => (
              <div key={slot} className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    onJump(slot)
                  }}
                  className="truncate text-left text-meta font-medium text-foreground hover:underline"
                >
                  {slot} ({entry.owner === "agent" ? entry.edits : 0})
                </button>
                <Button size="sm" variant="outline" className="h-6 px-2 text-meta" onClick={() => onTake(slot)}>
                  Take
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Turn-level Undo / Redo / Reset and version list */}
        {hasPast && past && (
          <div className="flex flex-col gap-2 border-t border-border/60 pt-2.5">
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" className="flex-1 justify-start truncate" disabled={!canUndo(past)} onClick={onUndo}>
                <Undo2Icon className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{undoLabel(past)}</span>
              </Button>
              <Button size="icon" variant="outline" className="size-7 shrink-0" title="Redo" aria-label="Redo" disabled={!canRedo(past)} onClick={onRedo}>
                <Redo2Icon className="size-3.5" aria-hidden />
              </Button>
              <Button size="icon" variant="outline" className="size-7 shrink-0" title="Reset to v0" aria-label="Reset to v0" disabled={!canReset(past)} onClick={onReset}>
                <RotateCcwIcon className="size-3.5" aria-hidden />
              </Button>
            </div>
            {past.list.length > 0 && (
              <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
                {[...past.list].reverse().map((v) => {
                  const current = !past.open && past.head === v.n

                  return (
                    <li key={v.n}>
                      <button
                        type="button"
                        onClick={() => onGoto(v.n)}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-meta transition-colors hover:bg-foreground/6",
                          current ? "bg-foreground/8 font-medium text-foreground" : "text-muted-foreground"
                        )}
                      >
                        <span className="truncate">
                          v{v.n} · {v.n === 0 ? "Start" : v.by === "agent" ? "Agent" : v.by === "person" ? "You" : "World"}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {v.ops > 0 ? `${v.ops} ${v.ops === 1 ? "edit" : "edits"}` : "initial"}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}

        <div className="flex items-center justify-between border-t border-border/60 pt-2">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-meta text-muted-foreground hover:text-foreground"
            onClick={() => {
              setOpen(false)
              onSettings()
            }}
          >
            <SettingsIcon className="size-3.5" aria-hidden />
            Settings
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Inline Take-Control confirm banner shown over the content when the person acts on an agent-owned tab. */
export function TakeControlPrompt({
  label,
  edits,
  onConfirm,
  onCancel,
}: {
  label: string
  edits: number
  onConfirm: () => void
  onCancel: () => void
}) {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        onCancel()
      }
    }

    window.addEventListener("keydown", press)

    return () => window.removeEventListener("keydown", press)
  }, [onCancel])

  return (
    <Alert className="flex w-auto items-center gap-2 shadow-md">
      <HandIcon className="size-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <AlertTitle>Agent is editing {label}</AlertTitle>
        <AlertDescription>
          {edits > 0 ? `${edits} ${edits === 1 ? "edit" : "edits"} in this turn. ` : ""}Take control to apply your change?
        </AlertDescription>
      </div>
      <AlertAction className="static flex shrink-0 gap-1.5">
        <Button size="sm" autoFocus onClick={onConfirm}>
          Take control
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Keep watching
        </Button>
      </AlertAction>
    </Alert>
  )
}
