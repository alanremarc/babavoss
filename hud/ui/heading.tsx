// The small title over a part of a screen, with room for one control.
import type { ReactNode } from "react"
import { cn } from "./cn.ts"

/** A control at the end leaves the height of the title alone. */
export function Heading({ title, action, className }: { title: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-2", className)}>
      <h2 className="text-xs font-medium tracking-normal text-subtle-foreground">{title}</h2>
      {action && <div className="-my-2 -mr-1.5 flex shrink-0 items-center">{action}</div>}
    </div>
  )
}
