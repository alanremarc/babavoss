// The same project and worktree rail collapses to a chooser on small screens.
import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { ChevronDown, Folder, FolderOpen, FolderGit2, LayoutGrid, Plus, Settings, UserRound } from "lucide-react"
import type { Place } from "../core/directory.ts"
import { useScrollFade } from "./scroll-fade.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"

export function placeIcon(place: Place, active: boolean) {
  if (place.tree?.key) return FolderGit2
  if (!place.filter) return LayoutGrid
  if (place.filter === "personal") return UserRound
  return active ? FolderOpen : Folder
}

// Render the local directory only in the HUD. A change of selection remounts this line.
export function ProjectPath({ path, readFolder }: { path: string; readFolder: (path: string) => Promise<string> }) {
  const [folder, setFolder] = useState("")
  const read = useEffectEvent(readFolder)
  useEffect(() => {
    let current = true
    read(path).then(
      (value) => {
        if (current) setFolder(value)
      },
      () => {
        if (current) setFolder("")
      }
    )
    return () => {
      current = false
    }
  }, [path])
  return (
    <div className="flex h-9 min-w-0 items-center px-2.5 text-xs text-subtle-foreground">
      {folder && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="block max-w-full truncate rounded-sm text-left font-mono hover:text-foreground"
              dir="rtl"
              title={folder}
            >
              <bdi dir="ltr">{folder}</bdi>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            collisionPadding={12}
            aria-label="Directory path"
            className="w-fit max-w-[min(30rem,90vw)] px-2.5 py-2"
          >
            <code className="whitespace-pre-wrap select-all [overflow-wrap:anywhere]">
              {folder.split(/(?<=\/)/).map((part, index) => (
                <Fragment key={index}>
                  {index > 0 && <wbr />}
                  {part}
                </Fragment>
              ))}
            </code>
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}

function ProjectList({
  places,
  current,
  dismiss,
  add,
  settings,
  selected,
  clear,
}: {
  places: Place[]
  current: Place
  dismiss?: () => void
  add?: () => void
  settings: string
  selected: boolean
  clear: () => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useScrollFade(list)
  const projects = places.slice(2)
  useLayoutEffect(() => {
    const pane = list.current
    if (!pane) return
    const active = pane.querySelector("[aria-current]")
    if (!active) {
      pane.scrollTop = 0
      return
    }
    // The compact list gets its available height after the popover has been placed.
    const observer = new ResizeObserver(() => active.scrollIntoView({ block: "nearest" }))
    observer.observe(pane)
    return () => observer.disconnect()
  }, [selected, current.filter])

  function link(place: Place) {
    const active = !selected && place.filter === current.filter
    const Icon = placeIcon(place, active)
    return (
      <a
        key={place.filter}
        href={place.path}
        aria-current={active ? "page" : undefined}
        aria-label={place.name}
        title={[place.project, place.tree?.name, place.tree?.branch].filter(Boolean).join(" / ") || place.name}
        className={cn(
          "hud-row shrink-0",
          place.tree?.key && "ml-4 text-sm font-normal",
          active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
        )}
        onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
          if (active) event.preventDefault()
          clear()
          dismiss?.()
        }}
      >
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{place.name}</span>
        {!place.tree?.key && (
          <span className="max-w-[40%] truncate text-xs font-normal text-subtle-foreground tabular-nums">
            {place.tree?.branch || place.count}
          </span>
        )}
      </a>
    )
  }
  return (
    <nav
      aria-label="Project navigation"
      className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto"
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
        const rows = Array.from(event.currentTarget.querySelectorAll("a, input"))
        const index = rows.indexOf(event.target as Element)
        const next = rows[index + (event.key === "ArrowDown" ? 1 : -1)]
        if (next instanceof HTMLElement) {
          event.preventDefault()
          next.focus()
        }
      }}
    >
      {places.slice(0, 2).map(link)}
      <div className="mt-1 flex h-6 shrink-0 items-center justify-between pl-2.5 pr-1 pointer-coarse:h-9">
        <h2 className="text-xs font-medium text-subtle-foreground">Projects</h2>
        {add && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6 text-muted-foreground pointer-coarse:size-9"
            aria-label="Add project"
            hint="Add project"
            onClick={() => {
              clear()
              dismiss?.()
              add()
            }}
          >
            <Plus className="size-4" />
          </Button>
        )}
      </div>
      <div className="scroll-fade min-h-11 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]" ref={list}>
        <div className="space-y-px">
          {projects.map(link)}
          {!projects.length && add && (
            <Button
              variant="ghost"
              className="w-full justify-start text-muted-foreground"
              onClick={() => {
                dismiss?.()
                add()
              }}
            >
              Choose a folder…
            </Button>
          )}
        </div>
      </div>
      <a
        href={settings}
        onClick={() => {
          clear()
          dismiss?.()
        }}
        aria-current={selected ? "page" : undefined}
        className={cn("hud-row mt-auto shrink-0", selected ? "bg-accent" : "text-muted-foreground hover:bg-muted")}
      >
        <Settings className="size-4" /> Settings
      </a>
    </nav>
  )
}

export function ProjectNavigation({
  places,
  filter,
  add,
  settings,
  selected,
  clear,
}: {
  places: Place[]
  filter: string
  add?: () => void
  settings: string
  selected: boolean
  clear: () => void
}) {
  const current = places.find((p) => p.filter === filter)!
  const Icon = placeIcon(current, true)
  const [open, setOpen] = useState(false)
  return (
    <>
      <aside className="hidden min-h-0 min-w-0 flex-1 flex-col sm:flex">
        <ProjectList
          settings={settings}
          selected={selected}
          clear={clear}
          add={add}
          places={places}
          current={current}
        />
      </aside>
      <div className="shrink-0 sm:hidden">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              className="h-8 max-w-full gap-2 px-2.5 text-base pointer-coarse:h-10"
              aria-label={"Choose project · " + current.name}
            >
              <Icon />
              <ChevronDown className="text-muted-foreground" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            aria-label="Choose project"
            collisionPadding={12}
            onOpenAutoFocus={(event) => {
              if (matchMedia("(pointer:coarse)").matches) event.preventDefault()
            }}
            className="max-h-[min(60dvh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-24px)] p-1"
          >
            <ProjectList
              settings={settings}
              selected={selected}
              clear={clear}
              add={add}
              places={places}
              current={current}
              dismiss={() => setOpen(false)}
            />
          </PopoverContent>
        </Popover>
      </div>
    </>
  )
}
