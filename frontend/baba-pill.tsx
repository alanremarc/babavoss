// One open baba in the baba bar: its avatar and, unfolded, its name. A click shows it, a right click opens its menu

import { type ReactNode, useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../sdk/contracts/index.ts"
import { BabaAvatar } from "./baba-avatar.tsx"
import { BabaMenuItems } from "./baba-menu.tsx"
import { BabaNameField } from "./baba-name-field.tsx"
import { babaLabel, babaName, babaSubject } from "./babas.ts"
import { useStudio } from "./context.tsx"
import { RightClickMenu } from "./right-click-menu.tsx"

/** Animates its content between no width and its own width, both of which stay in the page for the keyboard to reach. */
export function Unfold({ open, children }: { readonly open: boolean; readonly children: ReactNode }) {
  return (
    <span
      className={cn(
        "grid min-w-0 shrink-0 transition-[grid-template-columns,opacity] duration-200 ease-out motion-reduce:transition-none",
        open ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0",
      )}
    >
      <span className="flex min-w-0 overflow-hidden">{children}</span>
    </span>
  )
}

export function BabaPill({
  baba,
  active,
  folded,
  onMenuOpenChange,
  onSelect,
}: {
  readonly baba: ApiBabaSummary
  readonly active: boolean
  /** Shows the avatar alone. */
  readonly folded: boolean
  readonly onMenuOpenChange: (open: boolean) => void
  readonly onSelect: (babaId: string) => void
}) {
  const { closeBaba, closingIds, pendingIds, unreadIds } = useStudio()
  const [renaming, setRenaming] = useState(false)
  const opening = pendingIds.has(baba.babaId)
  const closing = closingIds.has(baba.babaId)
  const busy = opening || closing
  const unread = unreadIds.has(baba.babaId)
  const name = babaName(baba)
  const subject = babaSubject(baba)

  return (
    <RightClickMenu
      menu={<BabaMenuItems baba={baba} onRename={() => setRenaming(true)} />}
      side="top"
      sideOffset={10}
      disabled={busy}
      onOpenChange={onMenuOpenChange}
      data-slot="baba-pill"
      data-baba-id={baba.babaId}
      data-state={closing ? "closing" : opening ? "opening" : active ? "active" : "open"}
      aria-busy={busy || undefined}
      className={cn(
        "relative flex h-6 max-w-56 shrink-0 rounded-full text-meta transition-colors",
        active
          ? cn("text-foreground", !folded && "bg-foreground/[0.1]")
          : "text-foreground/70 hover:bg-foreground/[0.06] hover:text-foreground data-menu-open:bg-foreground/[0.06] data-menu-open:text-foreground",
        busy && "baba-shimmer pointer-events-none text-muted-foreground",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-label={babaLabel(baba)}
        aria-selected={active}
        aria-keyshortcuts="Shift+F10"
        title={`${babaLabel(baba)}\n${baba.skill}`}
        onClick={() => onSelect(baba.babaId)}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault()
            void closeBaba(baba.babaId)
          }
        }}
        className="flex min-w-0 flex-1 cursor-pointer items-center rounded-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="relative shrink-0">
          <BabaAvatar baba={baba} muted={busy} className="h-6" />
          {(unread || baba.runtime === "headless") && (
            <span
              aria-hidden
              className={cn("absolute top-0 right-0 size-1.5 rounded-full ring-2 ring-popover", unread ? "bg-primary" : "bg-info")}
            />
          )}
        </span>
        {!renaming && (
          <Unfold open={!folded}>
            <span className="truncate pr-2.5 pl-1.5">
              <span className="font-medium">{name}</span>
              {subject && <span className="pl-1.5 text-muted-foreground">{subject}</span>}
            </span>
          </Unfold>
        )}
      </button>
      {renaming && (
        <BabaNameField baba={baba} onDone={() => setRenaming(false)} className="mx-1 my-0.5 w-36 px-1" />
      )}
    </RightClickMenu>
  )
}
