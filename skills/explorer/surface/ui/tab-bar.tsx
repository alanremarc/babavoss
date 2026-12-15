// Compact file tab strip with VS Code preview (italic) vs pinned semantics.

/** An open file's tab, as the overview lists it. */
export type TabView = { at: string; path: string; pinned: boolean; active: boolean }
import { useRef } from "react"
import { XIcon } from "lucide-react"
import { cn } from "babavoss/kit"
import { fileIconFor } from "./helpers.tsx"

export function FileTabBar({
  tabs,
  activePath,
  onSelect,
  onPin,
  onClose,
}: {
  tabs: TabView[]
  activePath: string | null
  onSelect: (path: string) => void
  onPin: (path: string) => void
  onClose: (path: string) => void
}) {
  const stripRef = useRef<HTMLDivElement>(null)

  if (tabs.length === 0) return null

  return (
    <div
      ref={stripRef}
      role="tablist"
      aria-label="Open files"
      className="flex h-7 shrink-0 items-stretch overflow-x-auto border-b bg-muted/25 select-none"
    >
      {tabs.map((tab) => {
        const active = tab.path === activePath
        const name = tab.path.split("/").pop() ?? tab.path

        return (
          <div
            key={tab.path}
            role="tab"
            aria-selected={active}
            title={tab.pinned ? tab.path : `${tab.path} (preview — double-click to pin)`}
            onMouseDown={(event) => {
              if (event.button === 1) {
                event.preventDefault()
                onClose(tab.path)
              }
            }}
            className={cn(
              "group relative flex max-w-48 shrink-0 items-center gap-1 border-r border-border/60 pr-1 pl-2 text-meta transition-colors",
              active ? "bg-background font-medium text-foreground" : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
            )}
          >
            {active && <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-primary" />}
            <button
              type="button"
              onClick={(event) => {
                if (event.detail >= 2) {
                  if (!tab.pinned) onPin(tab.path)
                } else if (!active) {
                  onSelect(tab.path)
                }
              }}
              className={cn("flex min-w-0 flex-1 items-center gap-1.5 py-1 text-start outline-none", !tab.pinned && "italic")}
            >
              {fileIconFor(name)}
              <span className="truncate">{name}</span>
            </button>
            <button
              type="button"
              aria-label={`Close ${name}`}
              onClick={(event) => {
                event.stopPropagation()
                onClose(tab.path)
              }}
              className={cn(
                "inline-flex size-4 shrink-0 items-center justify-center rounded-xs text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
                active ? "opacity-75 hover:opacity-100" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
              )}
            >
              <XIcon aria-hidden className="size-2.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
