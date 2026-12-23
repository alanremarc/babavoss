// Shows the rest of a list that was cut, or fewer of it

import { cn } from "babavoss/ui"
import { RING } from "../../parts/ring.ts"

export function MoreButton({
  whole,
  more,
  className,
  onChange,
}: {
  readonly whole: boolean
  /** What the button says while the list is cut. */
  readonly more: string
  readonly className?: string
  readonly onChange: (whole: boolean) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!whole)}
      className={cn(
        "flex h-7 cursor-pointer items-center rounded-[5px] px-2 text-left text-body text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground",
        RING,
        className,
      )}
    >
      {whole ? "Show fewer" : more}
    </button>
  )
}
