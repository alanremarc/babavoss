// The pieces every sheet of the HUD is made of: the sheet itself, a head, the edge of the sheet above, rows, and the faces of the voss and of a home

import { type ReactNode, useEffect, useState } from "react"
import { GitBranchIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import { type Place, placeParts } from "../homes.ts"
import { BranchName, HomeAvatar } from "../icons.tsx"
import { RING } from "../skills/parts.tsx"

/** One row of a sheet: an icon column, then text. */
export const SHEET_ROW = "flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[7px] px-2 text-left text-body outline-none"
export const SHEET_ROW_HOVER = "hover:bg-foreground/[0.08]"
/** Where a row or a head shows its mark. */
export const MARK = "grid h-5 min-w-5 shrink-0 place-items-center"

const HUD_COLUMN = "pointer-events-none absolute flex w-[27rem] max-w-[calc(100%-1.5rem)] flex-col gap-2 *:pointer-events-auto"
/** Where the HUD stands when nothing lies under it: in the middle, near the top. */
export const HUD_ALONE = `${HUD_COLUMN} inset-x-0 top-[46px] mx-auto max-h-[calc(100%-46px-0.75rem)]`
/** Where the HUD stands over a baba or a page: in the bottom left corner, growing upwards. */
export const HUD_OVER = `${HUD_COLUMN} bottom-3 left-3 max-h-[calc(100%-1.5rem)] justify-end`

/** The voss or the home in view, stacked: the sheet of a home lies inside the one of the voss that holds it. */
export function Sheet({ className, children, ...rest }: { readonly className?: string; readonly children: ReactNode } & Record<`data-${string}`, string>) {
  return (
    <div
      {...rest}
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-[13px] border border-border bg-popover text-body text-popover-foreground shadow-popover",
        className,
      )}
    >
      {children}
    </div>
  )
}

/** The sheet of what is inside: a step lighter, under the edge of the sheet it lies in. */
export function Inner({ children }: { readonly children: ReactNode }) {
  return <div className="flex min-h-0 flex-col rounded-t-[13px] border-t border-border bg-foreground/[0.045]">{children}</div>
}

/** The first line of the sheet in view: the face of what it lists, and the way into its menu. */
export function Head({ mark, tools, children }: { readonly mark: ReactNode; readonly tools?: ReactNode; readonly children: ReactNode }) {
  return (
    <div data-slot="sheet-head" className="flex h-10 shrink-0 items-center gap-2.5 pr-3 pl-2.5">
      <span className={MARK}>{mark}</span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2">{children}</span>
      {tools && <span className="flex shrink-0 items-center gap-3">{tools}</span>}
    </div>
  )
}

/** The sheet above, of which only this line shows. A click opens it. */
export function Edge({
  level,
  mark,
  onOpen,
  children,
}: {
  readonly level: string
  readonly mark: ReactNode
  readonly onOpen: () => void
  readonly children: ReactNode
}) {
  return (
    <button
      type="button"
      data-slot="sheet-edge"
      data-level={level}
      onClick={onOpen}
      className={cn(
        "flex h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 pr-3 pl-2.5 text-left text-muted-foreground transition-colors hover:text-foreground",
        RING,
        "focus-visible:ring-inset",
      )}
    >
      <span className={MARK}>{mark}</span>
      <span className="flex min-w-0 items-baseline gap-2 font-medium">{children}</span>
    </button>
  )
}

export function Label({ children }: { readonly children: ReactNode }) {
  return <div className="px-2 pt-2.5 pb-1 text-meta text-muted-foreground">{children}</div>
}

/** Asks once more before it runs: the first click only changes what the button says. */
export function TwiceButton({
  action,
  sure,
  className,
  onRun,
  children,
}: {
  readonly action: string
  /** What the button says when it waits for the second click. */
  readonly sure: string
  readonly className?: string
  readonly onRun: () => void
  readonly children: ReactNode
}) {
  const [asked, setAsked] = useState(false)

  useEffect(() => {
    if (!asked) {
      return
    }
    const timer = setTimeout(() => setAsked(false), 4_000)

    return () => clearTimeout(timer)
  }, [asked])

  return (
    <button
      type="button"
      data-action={action}
      data-state={asked ? "asked" : "idle"}
      onClick={() => (asked ? onRun() : setAsked(true))}
      onBlur={() => setAsked(false)}
      className={cn(className, asked && "text-destructive")}
    >
      {asked ? sure : children}
    </button>
  )
}

/** The mark of the voss: babas held in one ring. */
export function VossMark({ className }: { readonly className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 22 22" className={cn("size-5 shrink-0", className)}>
      <circle cx="11" cy="11" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="11" cy="7.4" r="2" fill="currentColor" />
      <circle cx="7.8" cy="13" r="2" fill="currentColor" />
      <circle cx="14.2" cy="13" r="2" fill="currentColor" />
    </svg>
  )
}

/** A hue that follows from a text alone, so the same branch wears the same colour everywhere. */
function hueOf(text: string): number {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  }

  return (hash >>> 0) % 360
}

/**
 * The avatar of a home: the letters of its name. A git worktree wears its repository's letters and a badge in a colour
 * of its branch, so two worktrees of one repository are told apart at a glance.
 */
export function HomeMark({ place, round = false, className }: { readonly place: Place; readonly round?: boolean; readonly className?: string }) {
  const { name, branch } = placeParts(place)

  return (
    <span aria-hidden data-slot="home-mark" className="relative grid size-5 shrink-0">
      <HomeAvatar name={name} className={cn("size-5 text-[8.5px]", round ? "rounded-full" : "rounded-[5px]", className)} />
      {branch && (
        <span
          data-slot="branch-badge"
          className="absolute -right-[3px] -bottom-[3px] grid size-[10px] place-items-center rounded-full text-black/75 ring-[1.5px] ring-popover"
          style={{ background: `hsl(${hueOf(branch)} 58% 62%)` }}
        >
          <GitBranchIcon strokeWidth={3} style={{ width: 7, height: 7 }} />
        </span>
      )}
    </span>
  )
}

/** A home's name, and for a git worktree its branch beside it. */
export function HomeName({ place }: { readonly place: Place }) {
  const { name, branch } = placeParts(place)

  return (
    <>
      <span className="truncate">{name}</span>
      {branch && <BranchName branch={branch} icon={false} className="truncate" />}
    </>
  )
}
