// Keep the work mounted as the library and outline move between rails and dialogs.
import { useLayoutEffect, useRef, useState } from "react"
import type { ComponentType, ReactNode, RefObject } from "react"
import { ListTree, PanelLeft } from "lucide-react"
import { Dialog as Primitive } from "radix-ui"
import { Button } from "./button.tsx"
import { Dialog, DialogContent, DialogTitle } from "./dialog.tsx"
import { cn } from "./cn.ts"

/** Draws a panel. `close` dismisses it on a narrow screen and does nothing beside the document. */
type Panel = (close: () => void) => ReactNode
/** The width of the reader itself, which can stand in a part of the page. */
function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const measure = () => setWidth(ref.current!.clientWidth)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [ref])
  return width
}

function PanelButton({ label, icon: Icon, panel }: { label: string; icon: ComponentType; panel: Panel }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Primitive.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label={label}>
          <Icon />
        </Button>
      </Primitive.Trigger>
      <DialogContent aria-describedby={undefined} className="flex h-[80dvh] flex-col gap-3">
        <DialogTitle>{label}</DialogTitle>
        {panel(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  )
}

const stayOpen = () => {}
/** A document in the middle, a library beside it and an outline. On a narrow screen both move behind buttons. */
export function Reader({
  navigation,
  navigationLabel,
  compact = false,
  outline,
  outlineLabel = "Contents",
  toolbar,
  children,
}: {
  navigation: Panel
  navigationLabel: string
  compact?: boolean
  outline?: Panel
  outlineLabel?: string
  toolbar: ReactNode
  children: ReactNode
}) {
  const root = useRef<HTMLElement>(null)
  const width = useWidth(root)
  const showNav = width >= 800
  const showOutline = width >= 1120
  return (
    <main ref={root} className="mx-auto flex h-full max-w-[1560px]">
      {showNav && (
        <nav
          aria-label={navigationLabel}
          className={cn(
            "avatar-room flex shrink-0 flex-col border-r border-border-subtle px-3",
            compact ? "w-[212px] gap-2" : "w-[268px] gap-3 bg-muted/50"
          )}
        >
          {navigation(stayOpen)}
        </nav>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className={cn(
            "flex shrink-0 items-center gap-1 px-2 sm:gap-2 min-[800px]:px-6",
            compact ? "h-12" : "h-14 border-b border-border-subtle"
          )}
        >
          {!showNav && <PanelButton label={navigationLabel} icon={PanelLeft} panel={navigation} />}
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">{toolbar}</div>
          {outline && !showOutline && <PanelButton label={outlineLabel} icon={ListTree} panel={outline} />}
        </header>
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">{children}</div>
          {outline && showOutline && (
            <aside aria-label={outlineLabel} className="flex w-[216px] shrink-0 flex-col py-9 pr-3 pl-4">
              {outline(stayOpen)}
            </aside>
          )}
        </div>
      </div>
    </main>
  )
}

/** Links to the parts of a document. */
export function JumpList({
  id,
  title,
  items,
  current,
  onSelect,
}: {
  id: string
  title: string
  items: readonly { id: string; title: string; nested?: boolean }[]
  current?: string
  onSelect: (id: string) => void
}) {
  if (!items.length) return null
  return (
    <nav id={id} aria-label={title} className="mb-7">
      <h2 className="mb-2 pl-3 text-sm font-medium">{title}</h2>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-current={item.id === current ? "location" : undefined}
          className={cn(
            "block w-full border-l py-1.5 pr-2 pl-3 text-left text-sm text-muted-foreground [overflow-wrap:anywhere] outline-offset-[-2px] hover:text-foreground aria-[current=location]:border-selection aria-[current=location]:text-selection pointer-coarse:py-3",
            item.nested && "pl-6"
          )}
          onClick={() => onSelect(item.id)}
        >
          {item.title}
        </button>
      ))}
    </nav>
  )
}
