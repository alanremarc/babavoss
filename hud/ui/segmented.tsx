// Segmented control primitive: one choice out of a few, all in view

import { useLayoutEffect, useRef, useState } from "react"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"
import { questionOf } from "../core/consequence.ts"
import { cn } from "./cn.ts"
import { Confirm, Refused, useWork } from "./confirm.tsx"
import type { Question } from "./confirm.tsx"
import { Hint } from "./controls.tsx"
import { dotTones } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"
import type { Icon } from "./menu.tsx"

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
  const [asked, setAsked] = useState<{ next: T; question: Question & { title: string } }>()
  const [asking, setAsking] = useState(false)
  const work = useWork()
  const root = useRef<HTMLDivElement>(null)
  /** Whether the place is too narrow for all the words. Then only the chosen one keeps them, and the others their icons. */
  const [tight, setTight] = useState(false)
  const said = options.map((option) => option.label).join()
  useLayoutEffect(() => {
    const bar = root.current!
    const measure = () => {
      bar.removeAttribute("data-tight")
      const now = bar.scrollWidth > bar.clientWidth + 1
      bar.toggleAttribute("data-tight", now)
      setTight(now)
    }
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(bar.parentElement!)
    return () => sizes.disconnect()
  }, [said, icons, size])
  function choose(next: T) {
    const question = questionOf(options.find((option) => option.value === next)?.label ?? next, confirm?.(next))
    if (question) {
      setAsked({ next, question })
      setAsking(true)
    } else void work.start(() => onChange(next))
  }
  const choice = (
    <ToggleGroupPrimitive.Root
      ref={root}
      type="single"
      aria-label={label}
      data-slot="segmented"
      // Radix tells "nothing chosen" as an empty string, which may be the value of an option, so it gets positions.
      value={String(options.findIndex((option) => option.value === value))}
      onValueChange={(at) => {
        const next = options[Number(at || -1)]
        if (next && next.value !== value) choose(next.value)
      }}
      className={cn(
        "group/bar inline-flex w-fit max-w-full min-w-0 items-center gap-0.5 rounded-full bg-muted p-0.5",
        className
      )}
    >
      {options.map(({ value, label, icon: Icon, tone, note }, i) => {
        const said = note ? `${label}: ${note}` : label
        const item = (
          <ToggleGroupPrimitive.Item
            key={value}
            data-slot="segmented-item"
            value={String(i)}
            // A `Field` around it would name the first one.
            aria-label={said}
            className={cn(
              "group/seg relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-accent aria-checked:text-foreground group-data-tight/bar:px-2 [&_svg]:shrink-0",
              // Without an icon the words get what room there is.
              !Icon && "group-data-tight/bar:not-aria-checked:min-w-0 group-data-tight/bar:not-aria-checked:shrink",
              size === "xs"
                ? "h-5.5 gap-1 px-2 text-2xs [&_svg]:size-2.5"
                : "h-6 gap-1.5 px-2.5 text-xs [&_svg]:size-3.5"
            )}
          >
            {Icon && <Icon />}
            {(!icons || !Icon) && (
              <span
                className={cn(
                  "inline-grid min-w-0 grid-cols-1",
                  Icon && "group-data-tight/bar:group-not-aria-checked/seg:hidden"
                )}
              >
                <span className="col-start-1 row-start-1 truncate group-aria-checked/seg:font-medium">{label}</span>
                <span aria-hidden className="invisible col-start-1 row-start-1 min-w-0 overflow-hidden font-medium">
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
        return icons || note || tight ? (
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
    <>
      <Refused work={work} quiet={asking}>
        {choice}
      </Refused>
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
    </>
  )
}
