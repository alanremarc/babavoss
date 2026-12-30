// Dialog primitive over the whole page

import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { XIcon } from "lucide-react"
import { Bias } from "./bias.ts"
import { cn } from "./cn.ts"
import { Button } from "./button.tsx"
import { overlay } from "./layer.ts"

/** A question or a small form over the page. */
function Dialog({ ...props }: { open?: boolean; onOpenChange?: (open: boolean) => void; children?: React.ReactNode }) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

const FADE = "duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
const ZOOM = "data-open:zoom-in-95 data-closed:zoom-out-95"

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn("fixed inset-0 isolate z-50", className)}
      {...props}
    />
  )
}

/** Holds a `DialogTitle`, and a `DialogDescription` when the title is not enough. */
function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
  onOpenAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
}) {
  return (
    <DialogPrimitive.Portal container={overlay()}>
      <DialogOverlay className={cn(FADE, "bg-black/40 dark:bg-black/60")} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-3xl bg-popover p-4 text-sm/relaxed text-popover-foreground ring-1 ring-foreground/10 outline-none sm:max-w-sm",
          FADE,
          ZOOM,
          className
        )}
        {...props}
      >
        <Bias value={{}}>{children}</Bias>
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            <Button variant="ghost" className="absolute top-2 right-2" size="icon-sm">
              <XIcon />
              <span className="sr-only">Close</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-header" className={cn("flex flex-col gap-1", className)} {...props} />
}

function DialogTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <DialogPrimitive.Title data-slot="dialog-title" className={cn("text-base font-medium", className)} {...props} />
  )
}

function DialogDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm/relaxed text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle }
