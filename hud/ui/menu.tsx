// Secondary actions: behind a button, or on right click and Shift+F10.
import { useRef, useState } from "react"
import type { ComponentType, KeyboardEvent, MouseEvent, PointerEvent, ReactElement, ReactNode } from "react"
import { Check, ChevronRight, Ellipsis } from "lucide-react"
import { DropdownMenu, Slot } from "radix-ui"
import { Button } from "./button.tsx"
import { presses } from "../core/presses.ts"
import type { Consequence } from "../contracts/tools.ts"
import { cn } from "./cn.ts"
import type { Question } from "./confirm.tsx"
import { RowEnd } from "./row-end.tsx"
import { perform } from "./perform.tsx"
import { chosenMark, firstRow, lastRow, panel, panelRow } from "./surface.ts"
import { overlay } from "./layer.ts"

export type Icon = ComponentType<{ className?: string }>
export interface MenuAction {
  label: string
  icon?: Icon
  /** When it returns the promise of a tool, a refusal is shown in the corner of the work. */
  run?: () => unknown
  /** What its tool leads to, as in `tools.films.send.consequence`. The row says it, and the action asks first. */
  consequence?: Consequence
  /** Asks first, or says in the question what only the baba knows, such as the price of this one. */
  confirm?: Question
  /** Starts a new group. */
  divider?: boolean
  /** Makes it a choice that is on or off. */
  checked?: boolean
  /** Turns it off. A text says why. */
  disabled?: boolean | string
  /** Marks what cannot be taken back. */
  danger?: boolean
  /** The key that does the same, such as `o` or `mod+enter`. It also works while the menu is open, on what the menu is about. */
  shortcut?: string
  /** Opens another menu in place of `run`. */
  items?: readonly MenuAction[]
}

/** The rows of a menu. `led` says that something stands over the first one. */
export function Items({ actions, led }: { actions: readonly MenuAction[]; led?: boolean }) {
  // Names line up when any of them has something before it.
  const lead = actions.some((a) => a.icon)
  return actions.map((action, i) => {
    const { label, icon: Icon, divider, checked, disabled, shortcut, items } = action
    const danger = action.danger || !!action.consequence?.destroys
    const row = cn(
      panelRow,
      i === 0 && !led && firstRow,
      i === actions.length - 1 && lastRow,
      danger && "text-destructive data-disabled:text-destructive/60"
    )
    const text = (
      <>
        {lead && (
          <span className={cn("grid size-3.5 shrink-0 place-items-center", !danger && "text-muted-foreground")}>
            {Icon && <Icon className="size-3.5" />}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <RowEnd action={action} />
        {checked !== undefined && <Check className={cn(chosenMark, !checked && "invisible")} />}
      </>
    )
    const start = () => void perform(action)
    return (
      <div key={label} role="presentation">
        {divider && <DropdownMenu.Separator className="mx-2.5 my-1 h-px bg-border-subtle" />}
        {items ? (
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger disabled={!!disabled} className={row}>
              {text}
              <ChevronRight className="size-3.5 shrink-0 text-subtle-foreground" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal container={overlay()}>
              <DropdownMenu.SubContent collisionPadding={8} className={cn(panel, "z-[80]")}>
                <Items actions={items} />
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>
        ) : checked !== undefined ? (
          <DropdownMenu.CheckboxItem
            checked={checked}
            disabled={!!disabled}
            data-key={shortcut}
            className={row}
            onSelect={start}
          >
            {text}
          </DropdownMenu.CheckboxItem>
        ) : (
          <DropdownMenu.Item disabled={!!disabled} data-key={shortcut} className={row} onSelect={start}>
            {text}
          </DropdownMenu.Item>
        )}
      </div>
    )
  })
}
/** A key that stands in the menu chooses its row. */
function chooseByKey(e: KeyboardEvent<HTMLElement>) {
  const rows = e.currentTarget.querySelectorAll<HTMLElement>("[data-key]:not([data-disabled])")
  const row = [...rows].find((row) => presses(row.dataset.key!, e))
  if (!row) return
  e.preventDefault()
  row.click()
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
    <MenuButton label={label} align={align} button={children}>
      <Items actions={actions} />
    </MenuButton>
  )
}

/** The button of a menu and the surface it opens. The `children` are only drawn while it is open. */
export function MenuButton({
  label,
  align = "end",
  button,
  children,
}: {
  label: string
  align?: "start" | "center" | "end"
  button?: ReactElement
  children: ReactNode
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        {button ?? (
          <Button variant="ghost" size="icon" hint={label}>
            <Ellipsis />
          </Button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={overlay()}>
        <DropdownMenu.Content
          aria-label={label}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          onKeyDown={chooseByKey}
          className={cn(panel, "z-[80] max-h-(--radix-dropdown-menu-content-available-height)")}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** Opens the menu of an element at its lower left, or under another one. */
export function askMenu(on: Element, under?: Element) {
  const box = (under ?? on).getBoundingClientRect()
  on.dispatchEvent(
    new window.MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: box.left + (under ? 0 : 12),
      clientY: box.bottom,
    })
  )
}
export const asksMenu = (e: { key: string; shiftKey: boolean }) =>
  e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)

/** The pointer or an open menu is on this object. The row draws it. */
const over = "data-over"

/** Secondary actions on right click and Shift+F10. `actions` gets the element they were asked on. */
export function ActionMenu({
  children,
  actions,
  onOpen,
}: {
  children: ReactElement
  actions: (target: Element) => readonly MenuAction[]
  /** Called when it opens and closes. */
  onOpen?: (open: boolean) => void
}) {
  const [menu, setMenu] = useState<{ actions: readonly MenuAction[]; x: number; y: number }>()
  const object = useRef<Element | null>(null)
  /** What had the focus gets it back, unless the person went on somewhere else. */
  const before = useRef<Element | null>(null)
  const outside = useRef(false)
  const press = useRef<ReturnType<typeof setTimeout>>(undefined)
  function open(target: Element, x: number, y: number) {
    const next = actions(target)
    if (!next.length) return false
    if (!menu) before.current = document.activeElement
    outside.current = false
    object.current?.removeAttribute(over)
    object.current = target.closest("[data-object]")
    object.current?.setAttribute(over, "")
    setMenu({ actions: next, x, y })
    onOpen?.(true)
    return true
  }
  function close() {
    object.current?.removeAttribute(over)
    object.current = null
    setMenu(undefined)
    onOpen?.(false)
  }
  const rest = () => clearTimeout(press.current)
  return (
    <>
      <Slot.Root
        onContextMenu={(e: MouseEvent) => {
          rest()
          // A field keeps the menu of the browser, for its words.
          if (e.defaultPrevented || (e.target as Element).closest("input, textarea")) return
          if (open(e.target as Element, e.clientX, e.clientY)) e.preventDefault()
        }}
        // Safari on a phone tells of no long press.
        onPointerDown={(e: PointerEvent) => {
          rest()
          if (e.pointerType === "mouse") return
          const { target, clientX, clientY } = e
          press.current = setTimeout(() => open(target as Element, clientX, clientY), 700)
        }}
        onPointerMove={(e: PointerEvent) => e.pointerType !== "mouse" && rest()}
        onPointerUp={rest}
        onPointerCancel={rest}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.defaultPrevented || !asksMenu(e)) return
          e.preventDefault()
          askMenu(e.target instanceof HTMLElement ? e.target : e.currentTarget)
        }}
      >
        {children}
      </Slot.Root>
      {menu && (
        <DropdownMenu.Root key={menu.x + " " + menu.y} open onOpenChange={(open) => !open && close()} modal={false}>
          <DropdownMenu.Trigger asChild>
            <span aria-hidden className="fixed size-0" style={{ left: menu.x, top: menu.y }} />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal container={overlay()}>
            <DropdownMenu.Content
              align="start"
              sideOffset={2}
              collisionPadding={8}
              onKeyDown={chooseByKey}
              onInteractOutside={() => (outside.current = true)}
              onCloseAutoFocus={(e) => {
                e.preventDefault()
                // A dialog that the action opened may have it already.
                const free = !document.activeElement || document.activeElement === document.body
                if (free && !outside.current && before.current instanceof HTMLElement)
                  before.current.focus({ preventScroll: true })
              }}
              className={cn(panel, "z-[80] max-h-(--radix-dropdown-menu-content-available-height)")}
            >
              <Items actions={menu.actions} />
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </>
  )
}

/** The menu of rows, by the `id` of each. Under the pointer a row also shows a button for it, in place of its value. */
export function RowsMenu({
  menu,
  button = true,
  children,
}: {
  menu: (id: string) => readonly MenuAction[]
  button?: boolean
  children: ReactNode
}) {
  const place = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLElement>(null)
  const open = useRef(false)
  /** A press on the button closes an open menu, and the click after it must not open it again. */
  const wasOpen = useRef(false)
  const [at, setAt] = useState<{ left: number; top: number; pictured: boolean }>()
  function leave() {
    if (open.current) return
    row.current?.removeAttribute(over)
    row.current = null
    setAt(undefined)
  }
  function enter(e: PointerEvent) {
    const target = e.target as Element
    if (!button || e.pointerType !== "mouse" || open.current || target.closest("[data-more]")) return
    const next = target.closest<HTMLElement>("[data-object]")
    if (next === row.current) return
    leave()
    if (!next || !menu(next.dataset.object!).length) return
    row.current = next
    next.setAttribute(over, "")
    const [box, own] = [next.getBoundingClientRect(), place.current!.getBoundingClientRect()]
    const pictured = !!next.querySelector("[data-picture]")
    setAt({
      left: box.right - own.left - 26,
      top: box.top - own.top + (pictured ? 4 : (box.height - 22) / 2),
      pictured,
    })
  }
  return (
    <ActionMenu
      actions={(target) => {
        const id = target.closest<HTMLElement>("[data-object]")?.dataset.object
        return id === undefined ? [] : menu(id)
      }}
      onOpen={(now) => {
        open.current = now
        if (now) return
        // The pointer may have moved on meanwhile.
        if (!row.current?.matches(":hover") && !place.current?.querySelector("[data-more]:hover")) leave()
        else row.current?.setAttribute(over, "")
      }}
    >
      <div ref={place} className="relative min-w-0" onPointerMove={enter} onPointerLeave={leave} onClick={leave}>
        {children}
        {at && (
          <button
            type="button"
            // The keyboard has Shift+F10 on the row itself.
            tabIndex={-1}
            aria-label="Actions"
            data-more=""
            onPointerDown={() => (wasOpen.current = open.current)}
            onClick={(e) => {
              e.stopPropagation()
              if (!wasOpen.current && row.current) askMenu(row.current, e.currentTarget)
            }}
            className={cn(
              "absolute grid size-5.5 place-items-center rounded-md text-muted-foreground hover:text-foreground",
              at.pictured ? "border bg-popover" : "hover:bg-accent"
            )}
            style={{ left: at.left, top: at.top }}
          >
            <Ellipsis className="size-3.5" />
          </button>
        )}
      </div>
    </ActionMenu>
  )
}
