// Secondary actions: behind a button, or on right click and Shift+F10.
import { useRef, useState } from "react"
import type { ComponentType, ReactElement } from "react"
import { Check, ChevronRight, Ellipsis } from "lucide-react"
import { ContextMenu, DropdownMenu } from "radix-ui"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"

export type Icon = ComponentType<{ className?: string }>
export interface MenuAction {
  label: string
  icon?: Icon
  run?: () => void
  /** Starts a new group. */
  divider?: boolean
  /** Makes it a choice that is on or off. */
  checked?: boolean
  disabled?: boolean
  /** Marks what cannot be taken back. */
  danger?: boolean
  shortcut?: string
  /** Opens another menu in place of `run`. */
  items?: readonly MenuAction[]
}

const panel =
  "z-[80] min-w-44 max-w-[90vw] overflow-auto rounded-[1.125rem] border bg-popover p-1 text-sm text-popover-foreground shadow-popover"

/** Both menus have the same parts, so one of them stands for the kind. */
function Items({ kit: Kit, actions }: { kit: typeof DropdownMenu; actions: readonly MenuAction[] }) {
  // Names line up when any of them has something before it.
  const lead = actions.some((a) => a.icon || a.checked !== undefined)
  return actions.map(({ label, icon: Icon, run, divider, checked, disabled, danger, shortcut, items }, i) => {
    const row = cn(
      "flex min-h-7 cursor-default items-center gap-2 rounded-md px-2.5 outline-none select-none data-disabled:opacity-50 data-highlighted:bg-accent data-[state=open]:bg-accent pointer-coarse:min-h-10",
      i === 0 && "rounded-t-[0.875rem]",
      i === actions.length - 1 && "rounded-b-[0.875rem]",
      danger && "text-destructive"
    )
    const text = (
      <>
        {lead && (
          <span className={cn("grid size-3.5 shrink-0 place-items-center", !danger && "text-muted-foreground")}>
            {checked !== undefined ? checked && <Check className="size-3.5" /> : Icon && <Icon className="size-3.5" />}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {shortcut && <kbd className="shrink-0 pl-4 font-sans text-xs text-subtle-foreground">{shortcut}</kbd>}
      </>
    )
    return (
      <div key={label} role="presentation">
        {divider && <Kit.Separator className="mx-2.5 my-1 h-px bg-border-subtle" />}
        {items ? (
          <Kit.Sub>
            <Kit.SubTrigger disabled={disabled} className={row}>
              {text}
              <ChevronRight className="size-3.5 shrink-0 text-subtle-foreground" />
            </Kit.SubTrigger>
            <Kit.Portal>
              <Kit.SubContent collisionPadding={8} className={panel}>
                <Items kit={Kit} actions={items} />
              </Kit.SubContent>
            </Kit.Portal>
          </Kit.Sub>
        ) : checked !== undefined ? (
          <Kit.CheckboxItem checked={checked} disabled={disabled} className={row} onSelect={run}>
            {text}
          </Kit.CheckboxItem>
        ) : (
          <Kit.Item disabled={disabled} className={row} onSelect={run}>
            {text}
          </Kit.Item>
        )}
      </div>
    )
  })
}

/** Secondary actions behind a button. It shows three dots unless `children` is another one. */
export function Menu({
  label,
  actions,
  align = "end",
  children,
}: {
  label: string
  actions: readonly MenuAction[]
  align?: "start" | "center" | "end"
  children?: ReactElement
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        {children ?? (
          <Button variant="ghost" size="icon" hint={label}>
            <Ellipsis />
          </Button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          aria-label={label}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          className={cn(panel, "max-h-(--radix-dropdown-menu-content-available-height)")}
        >
          <Items kit={DropdownMenu} actions={actions} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** Opens the menu of an element from the keyboard, at its lower left. */
export function askMenu(on: Element) {
  const box = on.getBoundingClientRect()
  on.dispatchEvent(
    new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 12, clientY: box.bottom })
  )
}
export const asksMenu = (e: { key: string; shiftKey: boolean }) =>
  e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)

/** Secondary actions on right click and Shift+F10. `actions` gets the element they were asked on. */
export function ActionMenu({
  children,
  actions,
}: {
  children: ReactElement
  actions: (target: Element) => readonly MenuAction[]
}) {
  const [menu, setMenu] = useState<readonly MenuAction[]>([])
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
        onKeyDown={(e) => {
          if (e.defaultPrevented || !asksMenu(e)) return
          e.preventDefault()
          askMenu(e.target instanceof HTMLElement ? e.target : e.currentTarget)
        }}
      >
        {children}
      </ContextMenu.Trigger>
      {menu.length > 0 && (
        <ContextMenu.Portal>
          <ContextMenu.Content
            collisionPadding={8}
            className={cn(panel, "max-h-(--radix-context-menu-content-available-height)")}
          >
            <Items kit={ContextMenu as unknown as typeof DropdownMenu} actions={menu} />
          </ContextMenu.Content>
        </ContextMenu.Portal>
      )}
    </ContextMenu.Root>
  )
}
