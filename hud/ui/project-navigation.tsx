// The projects and worktrees as rows, in the side of Home or in a chooser where there is no room for one.
import { Fragment, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react"
import type { ComponentProps, KeyboardEvent, ReactNode } from "react"
import { ChevronDown, Folder, FolderOpen, FolderGit2, LayoutGrid, Plus, Settings, UserRound } from "lucide-react"
import type { Place } from "../core/directory.ts"
import { rank } from "../core/library.ts"
import { Button } from "./button.tsx"
import { cn } from "./cn.ts"
import { Heading } from "./heading.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx"
import { moveRows } from "./rows.tsx"
import { bring } from "./scroll-fade.ts"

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

/** One place as a link. `onChoose` is not called when a modifier opens it elsewhere. */
function PlaceRow({
  label,
  active,
  icon,
  nested,
  value,
  onChoose,
  className,
  ...props
}: Omit<ComponentProps<"a">, "children"> & {
  href: string
  label: string
  active: boolean
  icon: ReactNode
  nested?: boolean
  value?: ReactNode
  onChoose: () => void
}) {
  return (
    <a
      data-object={props.href}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      className={cn(
        "flex min-h-7 items-center gap-2 rounded-lg px-2.5 text-base outline-offset-[-2px] pointer-coarse:min-h-11 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
        nested && "pl-7",
        active ? "bg-accent font-medium" : "hover:bg-muted",
        className
      )}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
        if (active) event.preventDefault()
        onChoose()
      }}
      {...props}
    >
      {icon}
      {/* What has no room beside the whole name goes to a second line, which is out of sight. */}
      <span className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-2 overflow-hidden">
        <span className="max-w-full truncate">{label}</span>
        {value !== undefined && (
          <span
            className={cn(
              "h-5 min-w-0 grow truncate text-right text-xs leading-5 font-normal text-muted-foreground tabular-nums",
              typeof value === "string" && "basis-14"
            )}
          >
            {value}
          </span>
        )}
      </span>
    </a>
  )
}
const placeTitle = (place: Place) =>
  [place.project, place.tree?.name, place.tree?.branch].filter(Boolean).join(" / ") || place.name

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
  function choose() {
    clear()
    dismiss?.()
  }
  function link(place: Place) {
    const active = !selected && place.filter === filter
    const Icon = placeIcon(place, active)
    return (
      <PlaceRow
        key={place.path}
        href={place.path}
        label={place.name}
        title={placeTitle(place)}
        active={active}
        icon={<Icon />}
        nested={!!place.tree?.key}
        value={place.tree?.key ? undefined : place.tree?.branch || place.count}
        onChoose={choose}
      />
    )
  }
  return (
    <nav ref={list} aria-label="Project navigation" className="grid grid-cols-1 gap-3">
      <div>
        {places.slice(0, 2).map(link)}
        <PlaceRow href={settings} label="Settings" active={selected} icon={<Settings />} onChoose={choose} />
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

/** A field over the rows. What is typed turns them into a list of matches, and the focus stays in the field. */
function FindProject({ dismiss, ...props }: ProjectsProps & { dismiss: () => void }) {
  const { places, filter, add, settings, selected, clear } = props
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const part = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  /** The keyboard brings the marked row into view. Under the pointer nothing moves. */
  const follow = useRef(true)
  const searching = !!query.trim()
  const found = [
    ...places.map((place) => {
      const active = !selected && place.filter === filter
      const Icon = placeIcon(place, active)
      return {
        href: place.path,
        label: place.tree?.key ? place.project + " / " + place.name : place.name,
        title: placeTitle(place),
        active,
        icon: <Icon />,
        value: place.tree?.branch || (place.tree?.key ? undefined : place.count),
        score: rank(query, place.name, place.project, place.tree?.branch),
      }
    }),
    {
      href: settings,
      label: "Settings",
      title: undefined,
      active: selected,
      icon: <Settings />,
      value: undefined,
      score: rank(query, "Settings"),
    },
  ]
    .filter((row) => searching && row.score !== undefined)
    .sort((a, b) => a.score! - b.score!)
  const none = searching && !found.length
  const marked = () => part.current!.querySelector<HTMLElement>("[data-highlighted]")
  useLayoutEffect(() => {
    const row = follow.current && marked()?.getBoundingClientRect()
    if (row) bring(part.current!, row.top, row.bottom)
  }, [at, query])
  function choose() {
    clear()
    dismiss()
  }
  function press(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    follow.current = true
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step && !searching) part.current!.querySelector<HTMLElement>("[aria-current]")?.focus()
    else if (step && found.length) setAt((at + step + found.length) % found.length)
    else if (e.key === "Enter") {
      const { ctrlKey, metaKey, shiftKey } = e
      const click = { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey }
      marked()?.dispatchEvent(new MouseEvent("click", click))
    } else return
    e.preventDefault()
  }
  return (
    <>
      <input
        ref={field}
        role="combobox"
        aria-label="Find a project"
        aria-autocomplete="list"
        aria-expanded={!!found.length}
        aria-controls={found.length ? id : undefined}
        aria-activedescendant={found[at] && id + at}
        autoComplete="off"
        spellCheck={false}
        placeholder="Find a project"
        value={query}
        onChange={(e) => {
          follow.current = true
          setQuery(e.target.value)
          setAt(0)
        }}
        onKeyDown={press}
        className="h-8 shrink-0 bg-transparent px-2.5 text-base outline-none placeholder:text-muted-foreground pointer-coarse:h-11 pointer-coarse:text-[16px]"
      />
      <div ref={part} className="pane">
        {!searching ? (
          <div
            onKeyDown={(e) => {
              moveRows(e)
              // The letter itself lands in the field.
              if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) field.current!.focus()
            }}
          >
            <ProjectList {...props} dismiss={dismiss} />
          </div>
        ) : (
          !none && (
            <div
              id={id}
              role="listbox"
              aria-label="Matching projects"
              // A press keeps the focus in the field.
              onMouseDown={(e) => e.preventDefault()}
            >
              {found.map(({ score: _, ...row }, i) => (
                <PlaceRow
                  key={row.href}
                  {...row}
                  id={id + i}
                  role="option"
                  aria-selected={row.active}
                  data-highlighted={i === at ? "" : undefined}
                  tabIndex={-1}
                  className="bg-transparent hover:bg-transparent data-highlighted:bg-accent!"
                  onPointerMove={() => {
                    follow.current = false
                    if (i !== at) setAt(i)
                  }}
                  onChoose={choose}
                />
              ))}
            </div>
          )
        )}
        <p role="status" className="px-2.5 py-1.5 text-base text-muted-foreground empty:hidden">
          {none && "No matching project"}
        </p>
        {none && (
          <Button
            variant="ghost"
            className="h-7 w-full justify-start gap-2 rounded-lg px-2.5 text-base pointer-coarse:h-11"
            onClick={() => {
              choose()
              add()
            }}
          >
            <Plus />
            Add project
          </Button>
        )}
      </div>
    </>
  )
}

/** The same rows behind a button. */
export function ProjectChooser(props: ProjectsProps) {
  const current = props.places.find((p) => p.filter === props.filter)!
  const Icon = placeIcon(current, true)
  const [open, setOpen] = useState(false)
  const composing = useRef(false)
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        // Escape first ends what an input method composes.
        if (!next && composing.current) return
        composing.current = false
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="h-8 shrink-0 gap-2 px-2.5 text-base data-[state=open]:border-ring! data-[state=open]:bg-accent! pointer-coarse:h-10"
          aria-label={"Choose project · " + current.name}
        >
          <Icon />
          <ChevronDown className={cn("text-muted-foreground", open && "rotate-180 text-foreground")} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Choose project"
        collisionPadding={12}
        onOpenAutoFocus={(event) => {
          if (matchMedia("(pointer:coarse)").matches) event.preventDefault()
        }}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => (composing.current = false)}
        className="max-h-[min(60dvh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-24px)] gap-1 p-1"
      >
        <FindProject {...props} dismiss={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}
