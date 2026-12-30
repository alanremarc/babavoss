// Segmented control primitive: one choice out of a few, all in view

import { useState } from "react"
import { Popover as PopoverPrimitive, ToggleGroup as ToggleGroupPrimitive } from "radix-ui"
import { cn } from "./cn.ts"
import { Confirm, Refusal, useWork } from "./confirm.tsx"
import type { Question } from "./confirm.tsx"
import { Hint } from "./controls.tsx"
import { dotTones } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"
import type { Icon } from "./menu.tsx"
import { PopoverContent } from "./popover.tsx"

export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly icon?: Icon
  /** A dot that says how things stand there. */
  readonly tone?: DotMark["tone"]
  /** What the dot means, in the tooltip. */
  readonly note?: string
}

export interface SegmentedProps<T extends string> {
  readonly label: string
  readonly value: T
  readonly options: readonly SegmentedOption<T>[]
  /** When it returns the promise of a tool, a refusal is shown beside it. */
  readonly onChange: (next: T) => unknown
  /** Asks before a choice that costs money, cannot be undone or reaches other people. Return nothing for the others. */
  readonly confirm?: (next: T) => Question | undefined
  readonly size?: "sm" | "xs"
  /** Shows only the icons, with the labels in tooltips, for a bar with many parts. */
  readonly icons?: boolean
  readonly className?: string
}

/** One choice out of a few, all in view. It also serves as the tabs of a screen. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  confirm,
  size = "sm",
  icons = false,
  className,
}: SegmentedProps<T>) {
  // The question stays while its dialog leaves.
  const [asked, setAsked] = useState<{ next: T; question: Question }>()
  const [asking, setAsking] = useState(false)
  const work = useWork()
  function choose(next: T) {
    const question = confirm?.(next)
    if (question) {
      setAsked({ next, question })
      setAsking(true)
    } else void work.start(() => onChange(next))
  }
  const choice = (
    <ToggleGroupPrimitive.Root
      type="single"
      aria-label={label}
      data-slot="segmented"
      value={value}
      onValueChange={(next) => {
        if (next && next !== value) {
          choose(next as T)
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
                className={cn("size-1.5 rounded-full", dotTones[tone], icons && "absolute top-0.5 right-1")}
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
  return (
    <PopoverPrimitive.Root open={!!work.refused && !asking} onOpenChange={work.clear}>
      <PopoverPrimitive.Anchor asChild>{choice}</PopoverPrimitive.Anchor>
      <PopoverContent
        className="w-fit max-w-72 px-3 py-2"
        collisionPadding={8}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <Refusal work={work} />
      </PopoverContent>
      {asked && (
        <Confirm
          open={asking}
          onOpen={setAsking}
          question={asked.question}
          go={options.find((o) => o.value === asked.next)?.label}
          work={work}
          run={() => onChange(asked.next)}
        />
      )}
    </PopoverPrimitive.Root>
  )
}
