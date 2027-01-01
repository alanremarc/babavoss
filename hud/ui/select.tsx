// Select primitive: one choice out of several, on shadcn's structure over Radix

import { CheckIcon, ChevronDownIcon } from "lucide-react"
import { Select as SelectPrimitive } from "radix-ui"
import { useBias } from "./bias.ts"
import { cn } from "./cn.ts"
import { chosenMark, firstRow, lastRow, panel, panelRow } from "./surface.ts"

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
  const at = options.findIndex((option) => option.value === value)
  return (
    <SelectPrimitive.Root
      // Radix keeps the empty string for itself, so it gets positions.
      value={at < 0 ? "" : String(at)}
      onValueChange={(next) => {
        const option = options[Number(next || -1)]
        if (option) onChange(option.value)
      }}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        data-slot="select-trigger"
        aria-label={label}
        className={cn(
          "inline-flex h-7 w-fit max-w-full min-w-0 items-center gap-1.5 rounded-full border border-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 pointer-coarse:h-10",
          quiet ? "-mx-2.5 text-muted-foreground hover:bg-muted" : "bg-muted hover:bg-accent",
          layout === "Head" && "rounded-lg bg-transparent px-1.5 font-semibold hover:bg-muted",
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
          className={cn(
            panel,
            "z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden"
          )}
        >
          <SelectPrimitive.Viewport className="scroll-fade">
            {options.map((option, i) => (
              <SelectPrimitive.Item
                key={option.value}
                value={String(i)}
                data-slot="select-item"
                className={cn(panelRow, i === 0 && firstRow, i === options.length - 1 && lastRow)}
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
                  <CheckIcon className={chosenMark} />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
