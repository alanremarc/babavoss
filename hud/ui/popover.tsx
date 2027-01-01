// Popover primitive beside what opened it

import * as React from "react"
import { Popover as PopoverPrimitive } from "radix-ui"
import { Bias } from "./bias.ts"
import { cn } from "./cn.ts"
import { surface } from "./surface.ts"
import { overlay } from "./layer.ts"

/** A small panel beside its trigger. */
function Popover({ ...props }: { open?: boolean; onOpenChange?: (open: boolean) => void; children?: React.ReactNode }) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({ ...props }: React.ComponentProps<"button"> & { asChild?: boolean }) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<"div"> & {
  side?: "top" | "right" | "bottom" | "left"
  align?: "start" | "center" | "end"
  sideOffset?: number
  collisionPadding?: number
  onOpenAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
  /** A press or the focus went elsewhere. `preventDefault` keeps it open. */
  onInteractOutside?: (event: CustomEvent<{ originalEvent: Event }>) => void
}) {
  return (
    <PopoverPrimitive.Portal container={overlay()}>
      <Bias value={{}}>
        <PopoverPrimitive.Content
          data-slot="popover-content"
          align={align}
          sideOffset={sideOffset}
          className={cn(surface, "z-50 flex w-72 flex-col gap-4 p-2.5 outline-hidden", className)}
          {...props}
        />
      </Bias>
    </PopoverPrimitive.Portal>
  )
}

export { Popover, PopoverContent, PopoverTrigger }
