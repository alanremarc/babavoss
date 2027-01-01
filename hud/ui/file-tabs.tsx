// The files that are open, in one line over the one that is shown.
import { useLayoutEffect, useRef } from "react"
import type { KeyboardEvent } from "react"
import { X } from "lucide-react"
import { cn } from "./cn.ts"
import { Dot } from "./dot.tsx"
import type { DotMark } from "./dot.tsx"
import { fileIcon } from "./file-icon.tsx"
import { ActionMenu } from "./menu.tsx"
import type { Icon, MenuAction } from "./menu.tsx"

export interface FileTab {
  id: string
  title: string
  /** Tells two files of the same name apart, such as by their folder. */
  detail?: string
  /** By default the one that fits the name. */
  icon?: Icon
  mark?: DotMark
  /** Whether it stays open. Another file takes the place of one that does not, which is written in italics. */
  kept?: boolean
}

/** Tabs of open files. A double click keeps one, a middle click closes it, and a right click offers both. */
export function FileTabs({
  tabs,
  selected,
  onSelect,
  onKeep,
  onClose,
  menu,
}: {
  tabs: readonly FileTab[]
  selected?: string
  onSelect: (id: string) => void
  onKeep?: (id: string) => void
  /** Gets several when the person closes the others. */
  onClose: (ids: readonly string[]) => void
  /** More actions on a file, after those that every tab has. */
  menu?: (id: string) => readonly MenuAction[]
}) {
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    list.current
      ?.querySelector("[aria-selected=true]")
      ?.parentElement!.scrollIntoView({ inline: "nearest", block: "nearest" })
  }, [selected, tabs.length])
  function move(e: KeyboardEvent<HTMLDivElement>) {
    const all = [...list.current!.querySelectorAll<HTMLElement>("[role=tab]")]
    const at = all.indexOf(e.target as HTMLElement)
    if (at < 0) return
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[e.key]
    if (next !== undefined) all[next]?.focus()
    else if (e.key === "Delete") onClose([tabs[at]!.id])
    else return
    e.preventDefault()
  }
  function actions(target: Element): readonly MenuAction[] {
    const id = target.closest<HTMLElement>("[data-tab]")?.dataset.tab
    const tab = tabs.find((t) => t.id === id)
    if (!tab) return []
    const others = tabs.filter((t) => t !== tab).map((t) => t.id)
    const own = menu?.(tab.id) ?? []
    return [
      ...(onKeep && !tab.kept ? [{ label: "Keep open", run: () => onKeep(tab.id) }] : []),
      { label: "Close", run: () => onClose([tab.id]) },
      { label: "Close others", disabled: !others.length, run: () => onClose(others) },
      ...own.map((action, i) => (i ? action : { ...action, divider: true })),
    ]
  }
  return (
    <ActionMenu actions={actions}>
      <div
        ref={list}
        role="tablist"
        aria-label="Open files"
        onKeyDown={move}
        className="scroll-fade flex h-8 min-w-0 shrink-0 [scrollbar-width:none] items-center gap-0.5 overflow-x-auto pointer-coarse:h-10"
      >
        {tabs.map(({ id, title, detail, icon, mark, kept }) => {
          const Icon = icon ?? fileIcon(title)
          const open = id === selected
          return (
            <div
              key={id}
              data-tab={id}
              className={cn(
                "group/tab flex h-7 max-w-56 shrink-0 items-center rounded-lg pointer-coarse:h-9",
                open ? "bg-accent" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
              // The middle button would start to scroll.
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onAuxClick={(e) => e.button === 1 && onClose([id])}
              onDoubleClick={() => onKeep?.(id)}
            >
              <button
                type="button"
                role="tab"
                aria-selected={open}
                tabIndex={open || (selected === undefined && id === tabs[0]!.id) ? 0 : -1}
                title={detail ? `${detail}/${title}` : title}
                onClick={() => onSelect(id)}
                className="flex h-full min-w-0 items-center gap-1.5 rounded-lg pl-2 text-sm outline-offset-[-2px]"
              >
                <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className={cn("truncate", !kept && onKeep && "pr-0.5 italic")}>{title}</span>
                {detail && <span className="truncate text-xs text-subtle-foreground">{detail}</span>}
                {mark && <Dot {...mark} />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label={"Close " + title}
                onClick={() => onClose([id])}
                className={cn(
                  "mx-1 grid size-5 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 group-hover/tab:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-100",
                  open && "opacity-100"
                )}
              >
                <X className="size-3" />
              </button>
            </div>
          )
        })}
      </div>
    </ActionMenu>
  )
}
