// Segmented control primitive: one choice out of a few, all in view

import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"
import { cn } from "./cn.ts"
import { Hint } from "./controls.tsx"
import type { Icon } from "./menu.tsx"

export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly icon?: Icon
  /** A dot that says how things stand there. */
  readonly tone?: "success" | "warning" | "danger" | "muted"
  /** What the dot means, in the tooltip. */
  readonly note?: string
}

export interface SegmentedProps<T extends string> {
  readonly label: string
  readonly value: T
  readonly options: readonly SegmentedOption<T>[]
  readonly onChange: (next: T) => void
  readonly size?: "sm" | "xs"
  /** Shows only the icons, with the labels in tooltips, for a bar with many parts. */
  readonly icons?: boolean
  readonly className?: string
}

const dots = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  muted: "bg-subtle-foreground",
}

/** One choice out of a few, all in view. It also serves as the tabs of a screen. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "sm",
  icons = false,
  className,
}: SegmentedProps<T>) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      aria-label={label}
      data-slot="segmented"
      value={value}
      onValueChange={(next) => {
        if (next && next !== value) {
          onChange(next as T)
        }
      }}
      className={cn("inline-flex w-fit items-center gap-0.5 rounded-full bg-muted p-0.5", className)}
    >
      {options.map(({ value, label, icon: Icon, tone, note }) => {
        const said = note ? `${label}: ${note}` : label
        const item = (
          <ToggleGroupPrimitive.Item
            key={value}
            data-slot="segmented-item"
            value={value}
            aria-label={icons || note ? said : undefined}
            className={cn(
              "group/seg relative inline-flex cursor-pointer items-center justify-center rounded-full whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-accent aria-checked:text-foreground [&_svg]:shrink-0",
              size === "xs"
                ? "h-5.5 gap-1 px-2 text-2xs [&_svg]:size-2.5"
                : "h-6 gap-1.5 px-2.5 text-xs [&_svg]:size-3.5"
            )}
          >
            {Icon && <Icon />}
            {(!icons || !Icon) && (
              <span className="inline-grid">
                <span className="col-start-1 row-start-1 group-aria-checked/seg:font-medium">{label}</span>
                <span aria-hidden className="invisible col-start-1 row-start-1 font-medium">
                  {label}
                </span>
              </span>
            )}
            {tone && (
              <span
                aria-hidden
                className={cn("size-1.5 rounded-full", dots[tone], icons && "absolute top-0.5 right-1")}
              />
            )}
          </ToggleGroupPrimitive.Item>
        )
        return icons || note ? (
          <Hint key={value} label={said}>
            {item}
          </Hint>
        ) : (
          item
        )
      })}
    </ToggleGroupPrimitive.Root>
  )
}
