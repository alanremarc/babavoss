// Keep the work mounted as the library and outline move between rails and dialogs.
import { useMemo, useState, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { ListTree, PanelLeft } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { Dialog as Primitive } from "radix-ui"
import { Button } from "./button.tsx"
import { Dialog, DialogContent, DialogTitle } from "./dialog.tsx"
import { cn } from "./cn.ts"

type Panel = (close: () => void) => ReactNode
function useWide(width: number) {
  const media = useMemo(() => window.matchMedia("(min-width: " + width + "px)"), [width])
  return useSyncExternalStore(
    (notify) => {
      media.addEventListener("change", notify)
      return () => media.removeEventListener("change", notify)
    },
    () => media.matches
  )
}

function PanelButton({ label, icon: Icon, panel }: { label: string; icon: LucideIcon; panel: Panel }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Primitive.Trigger asChild>
        <Button variant="ghost" aria-label={label} className="size-9 p-0">
          <Icon className="size-4" />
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
  const showNav = useWide(800)
  const showOutline = useWide(1120)
  return (
    <main className="mx-auto flex h-dvh max-w-[1560px]">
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
          {toolbar}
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
