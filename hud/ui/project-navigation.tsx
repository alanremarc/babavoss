// The projects and worktrees as rows, in the side of Home or in a chooser where there is no room for one.
import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { ChevronDown, Folder, FolderOpen, FolderGit2, LayoutGrid, Plus, Settings, UserRound } from "lucide-react"
import type { Place } from "../core/directory.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Heading } from "./heading.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"
import { moveRows } from "./rows.tsx"

export function placeIcon(place: Place, active: boolean) {
  if (place.tree?.key) return FolderGit2
  if (!place.filter) return LayoutGrid
  if (place.filter === "personal") return UserRound
  return active ? FolderOpen : Folder
}

/** The local directory of a project. It is shown to the person and never part of an address. */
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
  if (!folder) return null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="block min-w-0 truncate rounded-sm font-mono text-xs outline-offset-[-2px] hover:text-foreground"
          // A long path keeps its end, which tells it from the others.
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
  )
}

export interface ProjectsProps {
  places: Place[]
  filter: string
  add: () => void
  settings: string
  /** Whether the settings are open and not a place. */
  selected: boolean
  clear: () => void
}
export function ProjectList({
  places,
  filter,
  dismiss,
  add,
  settings,
  selected,
  clear,
}: ProjectsProps & { dismiss?: () => void }) {
  const list = useRef<HTMLElement>(null)
  const projects = places.slice(2)
  useLayoutEffect(() => {
    const active = list.current!.querySelector("[aria-current]")
    if (!active) return
    // The chooser gets its height after it has been placed.
    const observer = new ResizeObserver(() => active.scrollIntoView({ block: "nearest" }))
    observer.observe(list.current!.parentElement!)
    return () => observer.disconnect()
  }, [selected, filter])
  function row(props: {
    href: string
    label: string
    title?: string
    active: boolean
    icon: ReactNode
    nested?: boolean
    value?: ReactNode
  }) {
    return (
      <a
        key={props.href}
        data-object={props.href}
        href={props.href}
        aria-current={props.active ? "page" : undefined}
        aria-label={props.label}
        title={props.title}
        className={cn(
          "flex min-h-7 items-center gap-2 rounded-lg px-2.5 text-base outline-offset-[-2px] pointer-coarse:min-h-11 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
          props.nested && "pl-7",
          props.active ? "bg-accent font-medium" : "hover:bg-muted"
        )}
        onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
          if (props.active) event.preventDefault()
          clear()
          dismiss?.()
        }}
      >
        {props.icon}
        {/* What has no room beside the whole name goes to a second line, which is out of sight. */}
        <span className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-2 overflow-hidden">
          <span className="max-w-full truncate">{props.label}</span>
          {props.value !== undefined && (
            <span
              className={cn(
                "h-5 min-w-0 grow truncate text-right text-xs leading-5 font-normal text-muted-foreground tabular-nums",
                typeof props.value === "string" && "basis-14"
              )}
            >
              {props.value}
            </span>
          )}
        </span>
      </a>
    )
  }
  function link(place: Place) {
    const active = !selected && place.filter === filter
    const Icon = placeIcon(place, active)
    return row({
      href: place.path,
      label: place.name,
      title: [place.project, place.tree?.name, place.tree?.branch].filter(Boolean).join(" / ") || place.name,
      active,
      icon: <Icon />,
      nested: !!place.tree?.key,
      value: place.tree?.key ? undefined : place.tree?.branch || place.count,
    })
  }
  return (
    <nav ref={list} aria-label="Project navigation" className="grid grid-cols-1 gap-3">
      <div>
        {places.slice(0, 2).map(link)}
        {row({ href: settings, label: "Settings", active: selected, icon: <Settings /> })}
      </div>
      <section aria-label="Projects">
        <Heading
          title="Projects"
          className="px-2.5 pb-1"
          action={
            <Button
              variant="ghost"
              size="icon-sm"
              hint="Add project"
              onClick={() => {
                clear()
                dismiss?.()
                add()
              }}
            >
              <Plus />
            </Button>
          }
        />
        {projects.map(link)}
        {!projects.length && (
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
      </section>
    </nav>
  )
}

/** The same rows behind a button. */
export function ProjectChooser(props: ProjectsProps) {
  const current = props.places.find((p) => p.filter === props.filter)!
  const Icon = placeIcon(current, true)
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="h-8 shrink-0 gap-2 px-2.5 text-base pointer-coarse:h-10"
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
        onKeyDown={moveRows}
        className="max-h-[min(60dvh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-24px)] p-1"
      >
        <div className="pane">
          <ProjectList {...props} dismiss={() => setOpen(false)} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
