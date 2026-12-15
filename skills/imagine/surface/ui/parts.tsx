// The two small parts the home draws that the kit does not hold: one quiet head for a named group, one disclosure chevron.
import type { ReactNode } from "react"
import { ChevronRight } from "lucide-react"
import { cn } from "babavoss/kit"

/** A group's name: small and quiet, never a banner; what it counts beside it, fainter. */
export const Head = ({ count, className, children }: { count?: ReactNode; className?: string; children: ReactNode }) => (
  <h2 className={cn("flex items-center gap-2 text-meta font-medium text-muted-foreground", className)}>
    {children}
    {count !== undefined && <span className="font-normal text-muted-foreground/60 tabular-nums">{count}</span>}
  </h2>
)

/** The disclosure mark: a chevron that turns down while what it folds is open. */
export const Chevron = ({ open, className }: { open: boolean; className?: string }) => (
  <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90", className)} />
)
