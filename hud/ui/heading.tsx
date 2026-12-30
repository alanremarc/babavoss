// The small title over a part of a screen, with room for one control.
import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { Dot } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"

/** A control at the end leaves the height of the title alone. A tap on the mark says what it means. */
export function Heading({
  title,
  mark,
  action,
  className,
}: {
  title: string
  mark?: DotMark
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex items-center justify-between gap-2", className)}>
      <h2 className="flex min-w-0 items-center gap-1.5 text-xs font-medium tracking-normal text-subtle-foreground">
        {title}
        {mark && (
          <Popover>
            <PopoverTrigger className="-m-2 rounded-full p-2" aria-label={mark.label}>
              <Dot {...mark} />
            </PopoverTrigger>
            <PopoverContent className="w-fit max-w-72 px-3 py-2 text-base whitespace-pre-line" collisionPadding={8}>
              {mark.label}
            </PopoverContent>
          </Popover>
        )}
      </h2>
      {action && <div className="-my-2 -mr-1.5 flex shrink-0 items-center">{action}</div>}
    </div>
  )
}
