// Button primitive in compact sizes

import * as React from "react"
import { cva } from "class-variance-authority"
import { Slot } from "radix-ui"
import { Hint } from "./controls.tsx"
import { cn } from "./cn.ts"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-sm/relaxed font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border hover:bg-input/50 hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:bg-input/30",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground dark:not-aria-pressed:hover:bg-muted/50",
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

export interface ButtonProps extends React.ComponentProps<"button"> {
  /** One `default` per screen at most, for the main action. */
  variant?: "default" | "outline" | "ghost"
  size?: "default" | "sm" | "icon" | "icon-sm"
  /** Gives the look to the child, such as a link. */
  asChild?: boolean
  /** A tooltip. It names a button that shows only an icon. */
  hint?: string
  shortcut?: string
  /** Makes it a switch that stays down while it is on. */
  pressed?: boolean
}

/** Does one thing on a click. */
function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  hint,
  shortcut,
  pressed,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button"

  const button = (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      // An icon says nothing by itself, so its hint is its name.
      aria-label={size?.startsWith("icon") ? hint : undefined}
      aria-pressed={pressed}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
  return hint ? (
    <Hint label={hint} shortcut={shortcut}>
      {button}
    </Hint>
  ) : (
    button
  )
}

export { Button }
