// Borderless recessed segmented control (bg-well track + bg-card active thumb, zero-jump ghost-bold labels)

import type { ReactNode } from "react"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"
import { cn } from "../cn.ts"

export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly icon?: ReactNode
  readonly title?: string
  readonly disabled?: boolean
}

export interface SegmentedProps<T extends string> {
  readonly label: string
  readonly value: T
  readonly options: readonly SegmentedOption<T>[]
  readonly onChange: (next: T) => void
  readonly size?: "sm" | "xs"
  readonly className?: string
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "sm",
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
      className={cn("inline-flex w-fit items-center gap-0.5 rounded-md bg-well p-0.5", className)}
    >
      {options.map((option) => (
        <ToggleGroupPrimitive.Item
          key={option.value}
          data-slot="segmented-item"
          value={option.value}
          title={option.title}
          disabled={option.disabled}
          className={cn(
            "group/seg inline-flex cursor-pointer items-center justify-center rounded-sm whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-2xs [&_svg]:shrink-0",
            size === "xs"
              ? "h-5.5 gap-1 px-2 text-badge [&_svg]:size-2.5"
              : "h-6 gap-1.5 px-2.5 text-meta [&_svg]:size-3",
          )}
        >
          {option.icon}
          <span className="inline-grid">
            <span className="col-start-1 row-start-1 group-data-[state=on]/seg:font-medium">
              {option.label}
            </span>
            <span aria-hidden className="invisible col-start-1 row-start-1 font-medium">
              {option.label}
            </span>
          </span>
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  )
}
