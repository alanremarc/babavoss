// What the sheets of the HUD are made of: where the HUD stands, the sheet, its head, the edge of the sheet above, and rows

import type { ReactNode } from "react"
import { cn } from "babavoss/ui"
import { RING } from "../parts/ring.ts"

/** One row of a sheet: an icon column, then text. */
export const SHEET_ROW = "flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[7px] px-2 text-left text-body outline-none"
export const SHEET_ROW_HOVER = "hover:bg-foreground/[0.08]"
/** The row the arrow keys and the pointer are on. */
export const HIGHLIGHT = "bg-foreground/[0.07]"
/** Where a row or a head shows its mark. */
export const MARK = "grid h-5 min-w-5 shrink-0 place-items-center"

const HUD_COLUMN = "pointer-events-none absolute flex w-[27rem] max-w-[calc(100%-1.5rem)] flex-col gap-2 *:pointer-events-auto"
/** Where the HUD stands when nothing lies under it: in the middle, near the top. */
export const HUD_ALONE = `${HUD_COLUMN} inset-x-0 top-[46px] mx-auto max-h-[calc(100%-46px-0.75rem)]`
/** Where the HUD stands over a baba or a page: in the bottom left corner, growing upwards. */
export const HUD_OVER = `${HUD_COLUMN} bottom-3 left-3 max-h-[calc(100%-1.5rem)] justify-end`

/** The voss or the home in view, stacked: the sheet of a home lies inside the one of the voss that holds it. */
export function Sheet({ children, ...rest }: { readonly children: ReactNode } & Record<`data-${string}`, string>) {
  return (
    <div
      {...rest}
      className="flex min-h-0 flex-col overflow-hidden rounded-[13px] border border-border bg-popover text-body text-popover-foreground shadow-popover"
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
