// Compact file tab strip with VS Code preview (italic) vs pinned semantics; each tab and its close button are tied to
// the action they offer with `act`.
import { useRef } from "react"
import { XIcon } from "lucide-react"
import { cn } from "babavoss/kit"
import { useTab } from "babavoss/ui"
import type { FilesTabView } from "../src/surface.ts"
import { fileIconFor } from "./helpers.tsx"

export function FileTabBar({ tabs, activePath }: { tabs: FilesTabView[]; activePath: string | null }) {
  const { act } = useTab()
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
        const open = act("/", "open", { path: tab.path })
        const pin = act("/", "pin", { path: tab.path })
        const close = act("/", "closeTab", { path: tab.path })

        return (
          <div
            key={tab.path}
            role="tab"
            aria-selected={active}
            title={tab.pinned ? tab.relPath : `${tab.relPath} (preview — double-click to pin)`}
            onMouseDown={(event) => {
              if (event.button === 1) {
                event.preventDefault()
                void close.onClick()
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
              {...open}
              onClick={(event) => {
                if (event.detail >= 2) {
                  if (!tab.pinned) void pin.onClick()
                } else if (!active) {
                  void open.onClick()
                }
              }}
              className={cn("flex min-w-0 flex-1 items-center gap-1.5 py-1 text-start outline-none", !tab.pinned && "italic")}
            >
              {fileIconFor(tab.name)}
              <span className="truncate">{tab.name}</span>
            </button>
            <button
              type="button"
              aria-label={`Close ${tab.name}`}
              {...close}
              onClick={(event) => {
                event.stopPropagation()
                void close.onClick()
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
