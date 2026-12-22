// Wraps an element so that a right click, a long press, or the keyboard's menu key opens a menu anchored to it, and a plain click stays free

import { useRef, useState, type ComponentProps, type ReactNode } from "react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "babavoss/ui"

export function RightClickMenu({
  menu,
  side,
  sideOffset = 4,
  disabled = false,
  atPointer = false,
  onOpenChange,
  children,
  ...props
}: Omit<ComponentProps<"div">, "onContextMenu"> & {
  readonly menu: ReactNode
  readonly side: "top" | "bottom"
  readonly sideOffset?: number
  readonly disabled?: boolean
  /** Opens where the pointer is instead of at the element's left edge: for wide elements. */
  readonly atPointer?: boolean
  readonly onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [x, setX] = useState(0)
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
          setX(atPointer && !byKeyboard ? e.clientX - e.currentTarget.getBoundingClientRect().left : 0)
          returnTo.current = byKeyboard ? (document.activeElement as HTMLElement | null) : null
          change(true)
        }}
      >
        {children}
        <DropdownMenuTrigger asChild>
          <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0" style={{ left: x }} />
        </DropdownMenuTrigger>
      </div>
      <DropdownMenuContent
        side={side}
        align="start"
        sideOffset={sideOffset}
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          // An item that opened a field has moved the focus there on purpose.
          if (!(document.activeElement instanceof HTMLInputElement)) {
            returnTo.current?.focus()
          }
        }}
      >
        {menu}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
