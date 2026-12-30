// One level of a baba: an object, what identifies it, and rows that open the next level.
import { useLayoutEffect, useRef } from "react"
import type { ReactNode } from "react"
import { ChevronLeft } from "lucide-react"
import { Bias } from "./bias.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Refresh } from "./collection.tsx"
import { Safe } from "./layout.tsx"
import { Leave, useReturn } from "./return.ts"
import { moveRows } from "./rows.tsx"

/** What `useResource` returns, as far as a screen shows it. */
export interface Read {
  data?: unknown
  error?: string
  busy: boolean
  waiting: boolean
  refresh: () => void
}

/** Shows one object. `place` tells one screen from another. */
export function Screen({
  place,
  title,
  detail,
  back,
  lead,
  actions,
  toolbar,
  fill = false,
  reads,
  children,
}: {
  place: string
  title: string
  detail?: ReactNode
  /** The level above, by its name. The first screen has none. */
  back?: { label: string; onClick: () => void }
  /** What stands in place of Back when another part already leads up. */
  lead?: ReactNode
  actions?: ReactNode
  /** Controls for the content, in a line that stays above it. */
  toolbar?: ReactNode
  /** Gives the content the whole width and height below the bar, such as for a player, a diff or an editor. */
  fill?: boolean
  /** What the screen reads. It gets the refresh button, the progress and the errors. */
  reads?: Read | readonly Read[]
  children?: ReactNode
}) {
  const pane = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(place)
  useLayoutEffect(() => {
    if (shown.current === place) return
    shown.current = place
    // What was chosen beside this screen keeps the focus, so the arrows go on there.
    if (!document.activeElement?.closest("aside")) heading.current!.focus({ preventScroll: true })
  }, [place])
  const remember = useReturn(pane, place)
  const first = lead ?? (back && <Back {...back} />)
  const notes = <ReadNotes reads={reads} className="px-2.5 pb-3" />
  const end = (
    <div className="ml-auto flex shrink-0 items-center gap-1">
      {actions}
      <ReadAgain reads={reads} />
    </div>
  )
  if (fill)
    return (
      <main ref={pane} className="flex h-full min-h-0 min-w-0 flex-col px-1" onKeyDown={moveRows}>
        <div className="flex h-11 shrink-0 items-center gap-1">
          {first}
          <h1
            ref={heading}
            tabIndex={-1}
            title={title}
            className="min-w-0 shrink truncate px-1.5 text-base font-semibold outline-none"
          >
            {title}
          </h1>
          {detail && (
            <div className="min-w-0 flex-1 shrink-[9999] truncate text-sm text-muted-foreground tabular-nums">
              {detail}
            </div>
          )}
          {end}
        </div>
        {toolbar}
        {notes}
        <Leave value={remember}>
          <div className="flex min-h-0 flex-1 flex-col">
            <Safe key={place}>{children}</Safe>
          </div>
        </Leave>
      </main>
    )
  /** The first screen has nothing above it, so its title takes the place of Back. */
  const name = (
    <h1
      ref={heading}
      tabIndex={-1}
      title={first ? undefined : title}
      className={cn(
        "text-lg font-semibold tracking-normal outline-none",
        first ? "[overflow-wrap:anywhere]" : "min-w-0 truncate pl-2.5"
      )}
    >
      {title}
    </h1>
  )
  return (
    <main ref={pane} className="pane h-full [scrollbar-gutter:stable_both-edges]" onKeyDown={moveRows}>
      <div className="avatar-room mx-auto max-w-xl px-1">
        <div className="sticky top-0 z-10 bg-background">
          <div className="flex h-11 items-center gap-1">
            {first ?? name}
            {end}
          </div>
          {toolbar}
        </div>
        {(first || detail) && (
          <header className="px-2.5 pt-1 pb-3">
            {first && name}
            {detail && <div className="text-base text-muted-foreground tabular-nums">{detail}</div>}
          </header>
        )}
        {notes}
        <Leave value={remember}>
          <div className="grid gap-4">
            <Safe key={place}>{children}</Safe>
          </div>
        </Leave>
      </div>
    </main>
  )
}

const listed = (reads?: Read | readonly Read[]) => (reads ? ([reads].flat() as readonly Read[]) : [])
/** Says what the reads of a screen are at, when there is something to say. */
export function ReadNotes({
  reads,
  shown = false,
  className,
}: {
  reads?: Read | readonly Read[]
  /** Whether something is there already. Then only a failure is said, and nothing moves. */
  shown?: boolean
  className?: string
}) {
  const all = listed(reads)
  // Two reads that fail for one reason say it once.
  const errors = [...new Set(all.map((r) => r.error).filter(Boolean))]
  return (
    <>
      {errors.map((error) => (
        <p key={error} role="alert" className={cn("text-base text-destructive", className)}>
          {error}
        </p>
      ))}
      {!shown && all.some((r) => r.waiting) && all.every((r) => r.data === undefined) && (
        <p role="status" className={cn("text-base text-muted-foreground", className)}>
          Reading…
        </p>
      )}
    </>
  )
}
/** The button that reads everything on a screen again. */
export function ReadAgain({ reads }: { reads?: Read | readonly Read[] }) {
  const all = listed(reads)
  if (!all.length) return null
  return <Refresh busy={all.some((r) => r.busy)} onClick={() => all.forEach((r) => !r.busy && r.refresh())} />
}

function Back({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      className="-ml-0.5 h-8 min-w-0 shrink pr-3 pl-1.5 text-muted-foreground pointer-coarse:h-10"
      aria-label={"Back to " + label}
      onClick={onClick}
    >
      <ChevronLeft />
      <span className="truncate">{label}</span>
    </Button>
  )
}

/** Stands beside a screen and leads to what it shows. */
export function Side({
  title,
  back,
  onTitle,
  top,
  children,
}: {
  title: string
  back?: { label: string; onClick: () => void }
  /** Leads to the object that the side belongs to. */
  onTitle?: () => void
  top?: ReactNode
  children?: ReactNode
}) {
  const name = (
    <button
      type="button"
      aria-current={onTitle ? undefined : "page"}
      onClick={onTitle}
      title={title}
      className={cn(
        "flex h-7.5 items-center rounded-full px-2.5 text-left text-base font-semibold outline-offset-[-2px] enabled:hover:bg-muted",
        back ? "mb-1 shrink-0" : "min-w-0"
      )}
    >
      <span className="truncate">{title}</span>
    </button>
  )
  return (
    <aside aria-label={title} className="flex h-full min-h-0 min-w-0 flex-col px-1" onKeyDown={moveRows}>
      <div className="flex h-11 shrink-0 items-center gap-1">
        {/* The button that hides it stands here. */}
        <span aria-hidden className="size-8 shrink-0" />
        {back ? <Back {...back} /> : name}
      </div>
      {back && name}
      {top && <div className="shrink-0 pb-2">{top}</div>}
      <div className="pane avatar-room flex-1">
        <Bias value={{ dense: true }}>
          <div className="grid gap-3">
            <Safe>{children}</Safe>
          </div>
        </Bias>
      </div>
    </aside>
  )
}
