// Compact keyboard and pointer affordances shared by the HUD and isolated React roots.
import type { ComponentType, ReactElement, ReactNode } from "react"
import { useState, useRef } from "react"
import { ContextMenu, Tooltip } from "radix-ui"
import { cn } from "./cn.ts"

export function Hints({ children }: { children?: ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={340} skipDelayDuration={180}>
      {children}
    </Tooltip.Provider>
  )
}

/** Says what a control does when the pointer or the focus rests on it. */
export function Hint({ label, shortcut, children }: { label: string; shortcut?: string; children: ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={6}
          collisionPadding={8}
          className="z-[100] flex max-w-[90vw] items-center gap-2 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground shadow-popover"
        >
          <span className="truncate">{label}</span>
          {shortcut && <kbd className="shrink-0 whitespace-nowrap font-sans text-2xs opacity-70">{shortcut}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export interface MenuAction {
  label: string
  icon: ComponentType<{ className?: string }>
  run: () => void
  divider?: boolean
}

/** Secondary actions on right click and Shift+F10. `actions` gets the element they were asked on. */
export function ActionMenu({
  children,
  actions,
}: {
  children: ReactElement
  actions: (target: Element) => MenuAction[]
}) {
  const [menu, setMenu] = useState<MenuAction[]>([])
  const target = useRef<Element | null>(null)
  function remember(e: { target: EventTarget }) {
    target.current = e.target instanceof Element ? e.target : null
  }
  return (
    <ContextMenu.Root
      onOpenChange={(open) => setMenu(open && target.current ? actions(target.current) : [])}
      modal={false}
    >
      <ContextMenu.Trigger
        asChild
        onContextMenuCapture={remember}
        onPointerDownCapture={remember}
        onKeyDown={(event) => {
          if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return
          event.preventDefault()
          const anchor = event.target instanceof HTMLElement ? event.target : event.currentTarget
          const box = anchor.getBoundingClientRect()
          anchor.dispatchEvent(
            new MouseEvent("contextmenu", {
              bubbles: true,
              cancelable: true,
              clientX: box.left + 12,
              clientY: box.bottom,
            })
          )
        }}
      >
        {children}
      </ContextMenu.Trigger>
      {menu.length > 0 && (
        <ContextMenu.Portal>
          <ContextMenu.Content
            collisionPadding={8}
            className="z-[80] min-w-44 max-w-[90vw] overflow-auto rounded-[1.125rem] border bg-popover p-1 text-sm text-popover-foreground shadow-popover max-h-(--radix-context-menu-content-available-height)"
          >
            {menu.map(({ label, icon: Icon, run, divider }, index) => (
              <div key={label} role="presentation">
                {divider && <ContextMenu.Separator className="mx-2.5 my-1 h-px bg-border-subtle" />}
                <ContextMenu.Item
                  className={cn(
                    "flex min-h-7 cursor-default items-center gap-2 rounded-md px-2.5 outline-none select-none data-highlighted:bg-accent pointer-coarse:min-h-10",
                    index === 0 && "rounded-t-[0.875rem]",
                    index === menu.length - 1 && "rounded-b-[0.875rem]"
                  )}
                  onSelect={run}
                >
                  <Icon className="size-3.5 text-muted-foreground" />
                  {label}
                </ContextMenu.Item>
              </div>
            ))}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      )}
    </ContextMenu.Root>
  )
}
