// The menu of one object: opened beside its face by a right click, a long press, the menu key or its dots, and what every such menu is made of

import { type ComponentProps, createContext, type KeyboardEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react"
import { EllipsisIcon } from "lucide-react"
import { cn, Popover, PopoverAnchor, PopoverContent } from "babavoss/ui"
import { isStepKey, stepOption } from "../list-row.ts"
import { RING } from "../skills/parts.tsx"
import { MARK, SHEET_ROW, SHEET_ROW_HOVER, TwiceButton } from "./parts.tsx"

/** How wide a menu is, in pixels: 17rem. */
const MENU_WIDTH = 272

const MenuContext = createContext<((open: boolean) => void) | null>(null)

/** Opens the menu of the object this is drawn in. Null outside any. */
export function useMenu(): (() => void) | null {
  const set = useContext(MenuContext)

  return set && (() => set(true))
}

/** What is inside a menu. `close` shuts it after an action that leaves nothing more to do here. */
export type MenuOf = (close: () => void) => ReactNode

function Body({ render, close }: { readonly render: MenuOf; readonly close: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (!isStepKey(e.key) || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) {
      return
    }
    const items = [...(ref.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])]
    const spots = items.map((el) => {
      const { left, top } = el.getBoundingClientRect()

      return { x: left, y: top }
    })
    const next = items[stepOption(spots, items.indexOf(document.activeElement as HTMLElement), e.key)]
    if (next) {
      e.preventDefault()
      next.focus()
    }
  }

  return (
    <div ref={ref} onKeyDown={onKeyDown} className="flex min-h-0 flex-col overflow-y-auto">
      {render(close)}
    </div>
  )
}

/**
 * One face of an object, with the object's menu. The menu is the same wherever the object shows: who it is, how it is
 * addressed, and everything that can be done to it.
 */
export function Menu({
  menu,
  side = "right",
  open: asked,
  onOpenChange,
  children,
  ...props
}: Omit<ComponentProps<"div">, "onContextMenu"> & {
  readonly menu: MenuOf
  readonly side?: "top" | "right" | "bottom"
  /** Given, whoever draws the face decides when the menu is open. */
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
}) {
  const [own, setOwn] = useState(false)
  const open = asked ?? own
  const [placed, setPlaced] = useState(side)
  const face = useRef<HTMLDivElement | null>(null)
  /** What had the focus before the menu took it. */
  const returnTo = useRef<HTMLElement | null>(null)

  const change = (next: boolean) => {
    if (next && !open) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      // Beside the face where there is room, as on a wide screen; else above it or below.
      const room = window.innerWidth - (face.current?.getBoundingClientRect().right ?? 0)
      setPlaced(side === "right" && room < MENU_WIDTH + 14 ? "top" : side)
    }
    setOwn(next)
    onOpenChange?.(next)
  }

  return (
    <MenuContext.Provider value={change}>
      <Popover open={open} onOpenChange={change}>
        <PopoverAnchor asChild>
          <div
            {...props}
            ref={face}
            data-menu-open={open || undefined}
            onContextMenu={(e) => {
              e.preventDefault()
              e.stopPropagation()
              change(true)
            }}
          >
            {children}
          </div>
        </PopoverAnchor>
        <PopoverContent
          side={placed}
          align="start"
          sideOffset={6}
          collisionPadding={8}
          data-slot="object-menu"
          // What happens in the menu is not something that happened to the face it belongs to.
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (returnTo.current?.isConnected) {
              returnTo.current.focus({ preventScroll: true })
            }
          }}
          className="max-h-(--radix-popover-content-available-height) w-[17rem] max-w-[calc(100vw-1rem)] gap-0 overflow-hidden rounded-[11px] p-0"
        >
          <Body render={menu} close={() => change(false)} />
        </PopoverContent>
      </Popover>
    </MenuContext.Provider>
  )
}

/** The visible way into the menu, for touch and for whoever does not right click. */
export function MenuDots({ label, className }: { readonly label: string; readonly className?: string }) {
  const openMenu = useMenu()

  return (
    <button
      type="button"
      tabIndex={-1}
      data-actions=""
      aria-label={label}
      aria-haspopup="dialog"
      title="Its menu"
      onClick={(e) => {
        e.stopPropagation()
        openMenu?.()
      }}
      className={cn("grid size-8 shrink-0 cursor-pointer place-items-center rounded-[7px] text-muted-foreground hover:text-foreground", RING, className)}
    >
      <EllipsisIcon className="size-3.5" aria-hidden />
    </button>
  )
}

/** Who the menu is about: the object's face, as large as anywhere. */
export function MenuHead({ mark, children }: { readonly mark: ReactNode; readonly children: ReactNode }) {
  return (
    <div data-slot="menu-head" className="flex h-10 shrink-0 items-center gap-2.5 pr-3 pl-2.5">
      <span className={MARK}>{mark}</span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2">{children}</span>
    </div>
  )
}

/** A quiet line of what is true of the object now. */
export function MenuNote({ className, children }: { readonly className?: string; readonly children: ReactNode }) {
  return <p className={cn("flex min-w-0 items-baseline gap-3 px-3 pb-2 text-meta text-muted-foreground", className)}>{children}</p>
}

function Address({ text }: { readonly text: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) {
      return
    }
    const timer = setTimeout(() => setCopied(false), 1_500)

    return () => clearTimeout(timer)
  }, [copied])

  return (
    <button
      type="button"
      data-address={text}
      title={`Copy ${text}`}
      onClick={() => {
        void navigator.clipboard?.writeText(text)
        setCopied(true)
      }}
      className={cn(SHEET_ROW, SHEET_ROW_HOVER, RING, "group/address h-7 flex-none focus-visible:ring-inset")}
    >
      <span className="min-w-0 flex-1 truncate font-mono text-meta text-foreground/85">{text}</span>
      <span className={cn("shrink-0 text-meta text-subtle-foreground", !copied && "opacity-0 group-hover/address:opacity-100 group-focus-visible/address:opacity-100")}>
        {copied ? "copied" : "copy"}
      </span>
    </button>
  )
}

/**
 * How an agent names the object, shortest first: every row is the row before with what holds it in front. A click
 * copies one.
 */
export function MenuAddresses({ address }: { readonly address: string }) {
  const parts = address.split("/")

  return (
    <div role="group" aria-label="Address" data-slot="menu-addresses" className="flex flex-col border-t border-border-subtle px-1.5 py-1.5">
      {parts.map((_, i) => (
        <Address key={i} text={parts.slice(parts.length - 1 - i).join("/")} />
      ))}
    </div>
  )
}

const ACTION = cn(SHEET_ROW, SHEET_ROW_HOVER, RING, "focus-visible:ring-inset")

export function MenuActions({ children }: { readonly children: ReactNode }) {
  return (
    <div role="group" aria-label="What you can do" data-slot="menu-actions" className="grid grid-cols-2 border-t border-border-subtle px-1.5 py-1.5">
      {children}
    </div>
  )
}

export function MenuAction({ action, onRun, children }: { readonly action: string; readonly onRun: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" data-action={action} onClick={onRun} className={ACTION}>
      {children}
    </button>
  )
}

/** An action that cannot be taken back: it asks once more before it runs. */
export function MenuActionTwice({
  action,
  sure,
  onRun,
  children,
}: {
  readonly action: string
  readonly sure: string
  readonly onRun: () => void
  readonly children: ReactNode
}) {
  return (
    <TwiceButton action={action} sure={sure} onRun={onRun} className={ACTION}>
      {children}
    </TwiceButton>
  )
}
