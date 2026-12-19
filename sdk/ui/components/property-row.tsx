// Aligned inspector and sheet PropertyRow primitive with single-purpose 2px provenance/binding gutter

import type { ReactNode } from "react"
import { RotateCcwIcon } from "lucide-react"
import { cn } from "../cn.ts"

export type PropertyState = "default" | "inherited" | "overridden" | "mixed" | "bound" | "invalid"

export interface PropertyRowProps {
  readonly label: ReactNode
  readonly note?: ReactNode
  readonly badge?: ReactNode
  readonly state?: PropertyState
  readonly layout?: "inspector" | "sheet"
  readonly dimmed?: boolean
  readonly onReset?: () => void
  readonly resetLabel?: string
  readonly below?: ReactNode
  readonly className?: string
  readonly children: ReactNode
}

const GUTTER_BY_STATE: Readonly<Record<PropertyState, string>> = {
  default: "",
  inherited: "",
  mixed: "",
  overridden: "border-l-2 border-primary",
  bound: "border-l-2 border-info",
  invalid: "border-l-2 border-destructive",
}

export function PropertyRow({
  label,
  note,
  badge,
  state = "default",
  layout = "inspector",
  dimmed = false,
  onReset,
  resetLabel = "Reset property",
  below,
  className,
  children,
}: PropertyRowProps) {
  const gutter = GUTTER_BY_STATE[state]
  const hasGutter = gutter !== ""

  if (layout === "sheet") {
    return (
      <div
        data-slot="property-row"
        data-layout="sheet"
        data-state={state}
        className={cn(
          "flex flex-col gap-3 py-3 transition-colors",
          hasGutter && "-ml-3.5 pl-3",
          gutter,
          className,
        )}
      >
        <div className="flex flex-col gap-2 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-6">
          <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-h-5 min-w-0 items-center gap-1.5">
            <span className="shrink-0 text-body font-medium text-foreground">{label}</span>
            {badge}
            {onReset && (
              <button
                type="button"
                aria-label={resetLabel}
                title={resetLabel}
                onClick={onReset}
                className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RotateCcwIcon className="size-3" aria-hidden />
              </button>
            )}
          </div>
            {note && <span className="text-meta text-muted-foreground">{note}</span>}
          </div>
          <div className={cn("min-w-0 shrink-0", dimmed && "opacity-75 transition-opacity hover:opacity-100")}>
            {children}
          </div>
        </div>
        {below}
      </div>
    )
  }

  return (
    <div
      data-slot="property-row"
      data-layout="inspector"
      data-state={state}
      className={cn(
        "flex flex-col gap-1.5 py-1 transition-colors",
        hasGutter && "-ml-2 pl-1.5",
        gutter,
        className,
      )}
    >
      <div className="grid min-h-6.5 grid-cols-[minmax(4.5rem,38%)_1fr] items-center gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <span className="truncate text-meta text-muted-foreground">{label}</span>
          {badge}
          {onReset && (
            <button
              type="button"
              aria-label={resetLabel}
              title={resetLabel}
              onClick={onReset}
              className="ml-auto inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcwIcon className="size-2.5" aria-hidden />
            </button>
          )}
        </div>
        <div className={cn("min-w-0", dimmed && "opacity-75 transition-opacity hover:opacity-100")}>{children}</div>
      </div>
      {below}
    </div>
  )
}
