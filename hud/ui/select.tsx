// Select primitive: one choice out of several, on shadcn's structure over Radix

import { CheckIcon, ChevronDownIcon } from "lucide-react"
import { Select as SelectPrimitive } from "radix-ui"
import { useBias } from "./bias.ts"
import { cn } from "./cn.ts"

export interface SelectProps<T extends string> {
  label: string
  value: T
  options: readonly {
    readonly value: T
    readonly label: string
    /** Stands before the label, for people and other things known by their look. */
    readonly picture?: string
    /** Any CSS color, as a dot before the label, where the thing has its own color elsewhere. */
    readonly color?: string
  }[]
  onChange: (next: T) => void
  /** Without a surface until hovered, for a choice inside a line of text. */
  quiet?: boolean
  disabled?: boolean
  className?: string
}

/** One choice out of several, shown on demand. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  quiet = false,
  disabled,
  className,
}: SelectProps<T>) {
  const { layout } = useBias()
  return (
    <SelectPrimitive.Root value={value} onValueChange={(next) => onChange(next as T)} disabled={disabled}>
      <SelectPrimitive.Trigger
        data-slot="select-trigger"
        aria-label={label}
        className={cn(
          "inline-flex h-7 w-fit max-w-full min-w-0 items-center gap-1.5 rounded-full border border-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 pointer-coarse:h-10",
          quiet ? "-mx-2.5 text-muted-foreground hover:bg-muted" : "bg-muted hover:bg-accent",
          layout === "Properties" && "-mx-2 rounded-lg bg-transparent px-2 text-sm text-foreground hover:bg-muted",
          className
        )}
      >
        <span className="truncate [&>span]:flex [&>span]:items-center [&>span]:gap-1.5">
          <SelectPrimitive.Value />
        </span>
        <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          data-slot="select-content"
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden rounded-xl border bg-popover p-1 text-popover-foreground shadow-popover"
        >
          <SelectPrimitive.Viewport>
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                data-slot="select-item"
                className="flex h-7.5 cursor-default items-center gap-2 rounded-md px-2.5 text-base outline-none select-none first:rounded-t-lg last:rounded-b-lg data-highlighted:bg-accent pointer-coarse:h-11"
              >
                <SelectPrimitive.ItemText>
                  <span className="flex min-w-0 items-center gap-1.5">
                    {option.picture ? (
                      <img
                        alt=""
                        src={option.picture}
                        className="size-4.5 shrink-0 rounded-full object-cover object-top"
                      />
                    ) : (
                      option.color && (
                        <span
                          aria-hidden
                          className="size-2 shrink-0 rounded-full"
                          style={{ background: option.color }}
                        />
                      )
                    )}
                    <span className="truncate">{option.label}</span>
                  </span>
                </SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="ml-auto pl-3">
                  <CheckIcon className="size-3.5" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
