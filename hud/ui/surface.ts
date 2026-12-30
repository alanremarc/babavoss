// The surface that menus, selects, popovers and notices share, and the rows on it.
import { cn } from "./cn.ts"

export const surface = "rounded-[1.125rem] border bg-popover text-sm text-popover-foreground shadow-popover"
/** What holds rows. The corners of the first and the last follow it. */
export const panel = cn(surface, "min-w-44 max-w-[90vw] overflow-auto p-1")
export const panelRow =
  "flex min-h-7 cursor-default items-center gap-2 rounded-md px-2.5 outline-none select-none data-disabled:text-muted-foreground data-highlighted:bg-accent data-[state=open]:bg-accent pointer-coarse:min-h-10"
export const firstRow = "rounded-t-[0.875rem]"
export const lastRow = "rounded-b-[0.875rem]"
/** The mark of what is chosen stands at the end of its row. */
export const chosenMark = "size-3.5 shrink-0 text-muted-foreground"
/**
 * A name and the fact beside it, in one line of 1.25rem. While the name would keep less than 5rem, the fact goes to a
 * second line, which is out of sight.
 */
export const besideName = "flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-1.5 overflow-hidden"
export const nameFirst = "min-w-0 flex-[1_1_5rem] truncate"
