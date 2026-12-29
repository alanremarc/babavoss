// Sheet primitive: details beside the page, which stays in use behind it

import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { XIcon } from "lucide-react"
import { cn } from "./cn.ts"
import { Button } from "./button.tsx"

function Sheet({
  title,
  description,
  onClose,
  className,
  children,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  onClose: () => void
  className?: string
  children: React.ReactNode
}) {
  return (
    <DialogPrimitive.Root open modal={false} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          data-slot="sheet"
          className={cn(
            "fixed inset-y-3 right-3 z-40 flex w-[min(27rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-2xl border bg-popover text-sm text-popover-foreground shadow-popover outline-none max-sm:inset-0 max-sm:w-full max-sm:rounded-none max-sm:border-0",
            className
          )}
          onOpenAutoFocus={(e) => e.preventDefault()}
          // Another row of the page replaces the details in place of closing them.
          onInteractOutside={(e) => {
            if (e.target instanceof Element && e.target.closest("[data-object]")) e.preventDefault()
          }}
          {...(description ? {} : { "aria-describedby": undefined })}
        >
          <header className="flex shrink-0 items-start gap-2 border-b border-border-subtle py-3 pr-2 pl-4">
            <div className="grid min-w-0 flex-1 gap-0.5">
              <DialogPrimitive.Title className="text-lg font-semibold [overflow-wrap:anywhere]">
                {title}
              </DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="text-muted-foreground">
                  {description}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close">
                <XIcon />
              </Button>
            </DialogPrimitive.Close>
          </header>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

export { Sheet }
