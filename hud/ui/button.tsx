// Button primitive in compact sizes

import * as React from "react"
import { cva } from "class-variance-authority"
import { ChevronDown } from "lucide-react"
import { Slot } from "radix-ui"
import { useBias } from "./bias.ts"
import { Hint } from "./controls.tsx"
import { cn } from "./cn.ts"
import type { Icon } from "./menu.tsx"

const buttonVariants = cva(
  "group/button inline-flex max-w-full shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-sm/relaxed font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:translate-y-0! aria-disabled:cursor-default aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground not-aria-disabled:hover:bg-primary/80",
        outline:
          "border-border not-aria-disabled:hover:bg-input/50 hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground aria-pressed:border-transparent aria-pressed:bg-accent aria-pressed:text-foreground dark:not-aria-pressed:bg-input/30",
        ghost:
          "not-aria-disabled:hover:bg-muted not-aria-disabled:hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground dark:not-aria-pressed:not-aria-disabled:hover:bg-muted/50",
      },
      size: {
        default:
          "h-7 gap-1 px-2 text-sm/relaxed has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-6 gap-1 px-2 text-sm/relaxed has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        icon: "size-8 text-muted-foreground pointer-coarse:size-10",
        "icon-sm": "size-6 [&_svg:not([class*='size-'])]:size-3",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
)

export interface ButtonProps extends Omit<React.ComponentProps<"button">, "disabled"> {
  /** One `default` per screen at most, for the main action. A bar and a dock make it `ghost`, properties `outline`, unless you say so. As the only thing in a `Field` of properties it looks like the value it changes. */
  variant?: "default" | "outline" | "ghost"
  size?: "default" | "sm" | "icon" | "icon-sm"
  /** Stands before the words. In a bar and a dock, and with an `icon` size, it stands alone, and the words move into the tooltip. */
  icon?: Icon
  /** Gives the look to the child, such as a link. */
  asChild?: boolean
  /** A tooltip. It names a button that shows only an icon. */
  hint?: string
  /** The key that does the same, such as `mod+enter`. The tooltip shows it, and `useActions` or `useKeys` answers it. */
  shortcut?: string
  /** Turns it off. A text says why, in the tooltip, such as "Task needs text". */
  disabled?: boolean | string
  /** Makes it a switch that stays down while it is on. */
  pressed?: boolean
}

/** Does one thing on a click. */
function Button({
  className,
  variant: chosen,
  size: sized,
  icon: Icon,
  asChild = false,
  hint: said,
  shortcut,
  pressed,
  disabled,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button"
  const { layout, field } = useBias()
  const value = layout === "Properties" && !!field && !chosen && !sized && !Icon && !asChild
  const bar = layout === "Bar" || layout === "Strip" || layout === "Transport"
  const alone = !!Icon && (sized ? sized.startsWith("icon") : bar)
  const variant =
    chosen ?? (value || bar || sized?.startsWith("icon") ? "ghost" : layout === "Properties" ? "outline" : "default")
  const size = sized ?? (alone ? "icon" : layout === "Properties" ? "sm" : "default")
  const hint = said ?? (alone && typeof children === "string" ? children : undefined)
  const why = typeof disabled === "string" ? disabled : ""
  // With something to tell it stays within reach of the pointer and the keyboard.
  const told = !!hint || !!why

  const button = (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      // An icon says nothing by itself, so its hint is its name.
      aria-label={size?.startsWith("icon") ? hint : undefined}
      aria-pressed={pressed}
      disabled={!told && !!disabled ? true : undefined}
      aria-disabled={(told && !!disabled) || undefined}
      onClick={disabled ? (e: React.MouseEvent) => e.preventDefault() : onClick}
      className={cn(
        buttonVariants({ variant, size }),
        value && "-mx-2 h-7 w-fit max-w-[calc(100%+1rem)] justify-start gap-1.5 rounded-lg px-2 text-sm/5 font-normal",
        className
      )}
      {...props}
    >
      {/* A child that gets the look has to stay the only one. */}
      {asChild ? (
        children
      ) : (
        <>
          {Icon && <Icon />}
          {/* A name that is wider than its place ends in dots. */}
          {value || (!alone && typeof children === "string") ? (
            <span className="truncate">{children}</span>
          ) : (
            !alone && children
          )}
          {value && !!props["aria-haspopup"] && <ChevronDown aria-hidden className="text-subtle-foreground" />}
        </>
      )}
    </Comp>
  )
  return told ? (
    <Hint label={hint || why} shortcut={hint ? shortcut : undefined} note={hint && why ? why : undefined}>
      {button}
    </Hint>
  ) : (
    button
  )
}

export { Button }
