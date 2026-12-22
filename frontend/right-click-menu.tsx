// Wraps an element so that a right click, a long press, or the keyboard's menu key opens a menu anchored to it, and a plain click stays free

import { useRef, useState, type ComponentProps, type ReactNode } from "react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "babavoss/ui"

export function RightClickMenu({
  menu,
  side,
  sideOffset = 4,
  disabled = false,
  onOpenChange,
  children,
  ...props
}: Omit<ComponentProps<"div">, "onContextMenu"> & {
  readonly menu: ReactNode
  readonly side: "top" | "bottom"
  readonly sideOffset?: number
  readonly disabled?: boolean
  readonly onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  /** What had focus when the keyboard opened the menu; focus returns there. A pointer leaves nothing focused. */
  const returnTo = useRef<HTMLElement | null>(null)

  const change = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }

  return (
    <DropdownMenu open={open} onOpenChange={change}>
      <div
        {...props}
        data-menu-open={open || undefined}
        onContextMenu={(e) => {
          e.preventDefault()
          if (disabled) {
            return
          }
          const byKeyboard = (e.nativeEvent as PointerEvent).pointerType === ""
          returnTo.current = byKeyboard ? (document.activeElement as HTMLElement | null) : null
          change(true)
        }}
      >
        {children}
        <DropdownMenuTrigger asChild>
          <span aria-hidden className="pointer-events-none absolute inset-0" />
        </DropdownMenuTrigger>
      </div>
      <DropdownMenuContent
        side={side}
        align="start"
        sideOffset={sideOffset}
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          returnTo.current?.focus()
        }}
      >
        {menu}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
