// Home's project links share the same selection and counts on wide and compact screens.
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { ChevronDown, Folder, FolderOpen, LayoutGrid, Plus, Search, UserRound } from "lucide-react"
import { Button, cn } from "@voss/baba"
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover.tsx"
import { AddProject } from "./add-project.tsx"
import { directory, type Environment } from "./environment.ts"

type Place = ReturnType<typeof directory>[number]

function icon(place: Place, active: boolean) {
  if (!place.filter) return LayoutGrid
  if (place.filter === "personal") return UserRound
  return active ? FolderOpen : Folder
}

function ProjectList({ places, current, dismiss, add }: {
  places: Place[]
  current: Place
  dismiss?: () => void
  add: () => void
}) {
  const [query, setQuery] = useState("")
  const list = useRef<HTMLDivElement>(null)
  const term = query.trim().toLowerCase()
  const folders = places.slice(2)
  const projects = folders.filter((place) => place.name.toLowerCase().includes(term))
  useLayoutEffect(() => {
    const pane = list.current
    if (!pane) return
    const active = pane.querySelector("[aria-current]")
    if (term || !active) {
      pane.scrollTop = 0
      return
    }
    // The compact list gets its available height after the popover has been placed.
    const observer = new ResizeObserver(() => active.scrollIntoView({ block: "nearest" }))
    observer.observe(pane)
    return () => observer.disconnect()
  }, [term, current.filter])

  function link(place: Place) {
    const active = place.filter === current.filter
    const Icon = icon(place, active)
    return (
      <a
        key={place.filter}
        href={place.path}
        aria-current={active ? "page" : undefined}
        aria-label={place.name}
        title={place.name}
        className={cn(
          "flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-base font-medium outline-offset-[-2px] pointer-coarse:h-11",
          active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
        )}
        onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
          if (active) event.preventDefault()
          setQuery("")
          dismiss?.()
        }}
      >
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{place.name}</span>
        <span className="text-sm font-normal text-subtle-foreground tabular-nums">{place.count}</span>
      </a>
    )
  }
  return (
    <nav
      aria-label="Project navigation"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      onKeyDown={(event) => {
        if (event.key === "Escape" && query) {
          event.preventDefault()
          setQuery("")
          return
        }
        const search = event.target instanceof HTMLInputElement
        if (event.key === "Enter" && search && term && !event.nativeEvent.isComposing) {
          event.preventDefault()
          list.current?.querySelector("a")?.click()
          return
        }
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
      <div className="mt-3 flex h-9 shrink-0 items-center justify-between pl-2.5 pr-0.5">
        <h2 className="text-xs font-medium text-subtle-foreground">Projects</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 text-muted-foreground pointer-coarse:size-9"
          aria-label="Add project"
          hint="Add project"
          onClick={() => {
            setQuery("")
            dismiss?.()
            add()
          }}
        >
          <Plus className="size-4" />
        </Button>
      </div>
      {folders.length > 5 && (
        <label className="mb-1 flex h-9 shrink-0 items-center gap-2 rounded-lg bg-muted px-2.5 text-muted-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-input">
          <Search className="size-3.5 shrink-0" />
          <input
            type="search"
            aria-label="Find a project"
            placeholder="Find a project…"
            className="h-full w-full bg-transparent text-base text-foreground outline-none placeholder:text-subtle-foreground pointer-coarse:text-[16px]"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      <div className="min-h-11 overflow-y-auto" ref={list}>
        {projects.map(link)}
        {!folders.length && (
          <Button variant="ghost" className="w-full justify-start text-muted-foreground" onClick={() => {
            dismiss?.()
            add()
          }}>Choose a folder…</Button>
        )}
        {!!folders.length && !projects.length && <p className="p-2.5 text-muted-foreground">No matching projects</p>}
      </div>
    </nav>
  )
}

export function Projects({ env, filter, onAdded }: {
  env: Environment
  filter: string
  onAdded: (name: string) => void
}) {
  const places = useMemo(() => directory(env), [env])
  const current = places.find((p) => p.filter === filter)!
  const Icon = icon(current, true)
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const add = () => setAdding(true)
  return (
    <>
      <aside className="hidden min-h-0 flex-col sm:flex">
        <ProjectList add={add} places={places} current={current} />
      </aside>
      <div className="min-w-0 sm:hidden">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button variant="ghost" className="h-10 max-w-full gap-2 px-2 text-base" aria-label={"Choose project · " + current.name}>
              <Icon />
              <span className="truncate">{current.name}</span>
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
            className="max-h-[min(60dvh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-24px)] p-1.5"
          >
            <ProjectList add={add} places={places} current={current} dismiss={() => setOpen(false)} />
          </PopoverContent>
        </Popover>
      </div>
      {adding && (
        <AddProject
          projects={env.projects}
          close={() => setAdding(false)}
          done={(name) => {
            setAdding(false)
            onAdded(name)
          }}
        />
      )}
    </>
  )
}
