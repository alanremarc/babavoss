// One baba as a tab: a pill in the baba bar or a row in the skills list. A click selects it, a right click opens its menu

import type { ReactNode } from "react"
import {
  CopyIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react"
import {
  cn,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "babavoss/ui"
import type { ApiBabaSummary } from "../sdk/contracts/index.ts"
import { useStudio } from "./context.tsx"
import { RightClickMenu } from "./right-click-menu.tsx"
import { BabaAvatar } from "./baba-avatar.tsx"

export function cleanTabTitle(tab: ApiBabaSummary): string {
  const raw = tab.title?.trim()
  if (!raw) {
    return tab.babaId
  }
  const escaped = tab.skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const stripped = raw.replace(new RegExp(`^${escaped}\\s*[:·—-]\\s*`, "i"), "").trim()

  return stripped || raw
}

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

export function TabPill({
  tab,
  active = false,
  variant,
  label: labelOverride,
  meta,
  menuItems,
  folded = false,
  onMenuOpenChange,
  onSelect,
}: {
  readonly tab: ApiBabaSummary
  readonly active?: boolean
  /** `bar`: baba-bar pill. `row`: full-width flat row. */
  readonly variant: "bar" | "row"
  /** Replaces the baba title, e.g. with the skill name in the baba bar. */
  readonly label?: string
  /** Optional muted right-side metadata shown on `row` tabs (e.g. gen or age). */
  readonly meta?: string
  /** Extra `DropdownMenuItem`s shown above the per-tab ones. */
  readonly menuItems?: ReactNode
  /** Shows a `bar` tab as its avatar alone. */
  readonly folded?: boolean
  readonly onMenuOpenChange?: (open: boolean) => void
  readonly onSelect: (babaId: string) => void
}) {
  const {
    unreadBabas,
    pendingTabIds,
    closingTabIds,
    resetBaba,
    undoReset,
    reloadBaba,
    closeBaba,
    deleteBaba,
    notify,
  } = useStudio()

  const isClosed = tab.runtime === "closed" && !tab.open
  const isPending = pendingTabIds.has(tab.babaId)
  const isClosing = closingTabIds.has(tab.babaId)
  const isBusy = isPending || isClosing
  const isUnread = unreadBabas.has(tab.babaId)
  const babaTitle = cleanTabTitle(tab)
  const label = labelOverride ?? babaTitle
  const bar = variant === "bar"

  const handleDismiss = () => {
    if (isClosed) {
      void deleteBaba(tab.babaId)
    } else {
      void closeBaba(tab.babaId)
    }
  }

  const dot =
    isUnread || tab.runtime === "headless" ? (
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          isUnread ? "bg-primary" : "bg-info",
          bar && "absolute top-0 right-0 ring-2 ring-popover",
        )}
      />
    ) : null

  const menu = (
    <>
      {menuItems}
      {menuItems && <DropdownMenuSeparator />}
      <DropdownMenuItem onSelect={() => void resetBaba(tab.babaId)}>
        <RotateCcwIcon aria-hidden />
        Reset (clean)
      </DropdownMenuItem>
      {tab.canUndo && (
        <DropdownMenuItem onSelect={() => void undoReset(tab.babaId)}>
          <Undo2Icon aria-hidden />
          Undo reset
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      {!isClosed && (
        <DropdownMenuItem onSelect={() => void reloadBaba(tab.babaId)}>
          <RefreshCwIcon aria-hidden />
          Reload tab
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => window.open(tab.url, "_blank", "noopener")}>
        <ExternalLinkIcon aria-hidden />
        Pop out
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          void navigator.clipboard?.writeText(tab.babaId)
          notify(`Copied ${tab.babaId}`)
        }}
      >
        <CopyIcon aria-hidden />
        Copy babaId
      </DropdownMenuItem>
      {!isClosed && (
        <DropdownMenuItem onSelect={() => void closeBaba(tab.babaId)}>
          <XIcon aria-hidden />
          Close tab
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        onSelect={() => void deleteBaba(tab.babaId)}
      >
        <Trash2Icon aria-hidden />
        Delete saved state
      </DropdownMenuItem>
    </>
  )

  return (
    <RightClickMenu
      menu={menu}
      side={bar ? "top" : "bottom"}
      sideOffset={bar ? 10 : 2}
      disabled={isBusy}
      onOpenChange={onMenuOpenChange}
      data-slot="tab-pill"
      data-baba-id={tab.babaId}
      data-state={isClosing ? "closing" : isPending ? "opening" : isClosed ? "saved" : active ? "active" : "open"}
      aria-busy={isBusy || undefined}
      className={cn(
        "relative flex shrink-0 transition-colors",
        bar ? "h-6 max-w-48 rounded-full text-meta" : "h-7 w-full rounded-md text-meta",
        active
          ? cn("text-foreground", !folded && "bg-foreground/[0.1]")
          : cn(
              isClosed ? "text-muted-foreground" : "text-foreground/70",
              "hover:bg-foreground/[0.06] hover:text-foreground data-menu-open:bg-foreground/[0.06] data-menu-open:text-foreground",
            ),
        isBusy && "baba-shimmer pointer-events-none text-muted-foreground",
      )}
    >
      <button
        type="button"
        role={bar ? "tab" : undefined}
        aria-label={label}
        aria-selected={bar ? active : undefined}
        aria-keyshortcuts="Shift+F10"
        title={labelOverride && babaTitle !== tab.babaId ? `${label} · ${babaTitle} (${tab.babaId})` : `${label} (${tab.babaId})`}
        onClick={() => onSelect(tab.babaId)}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault()
            handleDismiss()
          }
        }}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          bar ? "rounded-full" : "gap-1.5 rounded-md pr-2 pl-1.5",
        )}
      >
        <span className="relative shrink-0">
          <BabaAvatar babaId={tab.babaId} muted={isClosed || isBusy} className={bar ? "size-6" : "size-4"} />
          {bar && dot}
        </span>
        {bar ? (
          <Unfold open={!folded}>
            <span className="truncate pr-2.5 pl-1.5">{label}</span>
          </Unfold>
        ) : (
          <>
            {dot}
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {meta && <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">{meta}</span>}
          </>
        )}
      </button>
    </RightClickMenu>
  )
}
